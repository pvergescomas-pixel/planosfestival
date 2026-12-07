import { describe, expect, it } from 'vitest';
import type { PlanElement } from '../storage/db';
import { buildLegend } from './legend';
import { BAR_LENGTHS, SCALES, PAPERS, barMeters, computeLayout, elementsBounds, niceScale, padRegion, type Orient, type PaperId } from './layout';
import { jpegInfo, makePdf, pdfText } from './pdf';
import { fileName } from './files';

const TINY_JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDo6KKK/HD9GP/Z'), (c) => c.charCodeAt(0));

const rect = (o: Partial<PlanElement> & { item: string }): PlanElement => ({ id: Math.random().toString(36), kind: 'rect', x: 50, y: 50, w: 3, h: 3, rot: 0, label: o.item, ...o });

describe('llegenda', () => {
  const els = [
    rect({ item: 'carpa' }),
    rect({ item: 'carpa', x: 60 }),
    rect({ item: 'escenari', w: 10, h: 8 }),
    { id: 'v', item: 'vall', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'Vall', points: [0, 0, 30, 0, 30, 40] } as PlanElement,
    rect({ item: 'custom', label: 'Pantalla LED', color: '#123456' }),
    rect({ item: 'custom', label: 'Pantalla LED' }),
  ];
  const rows = buildLegend(els, 'ca');
  it('agrupa per tipus i compta', () => {
    expect(rows.find((r) => r.key === 'carpa')?.count).toBe(2);
    expect(rows.find((r) => r.key === 'custom:Pantalla LED')?.count).toBe(2);
    expect(rows).toHaveLength(4);
  });
  it('suma metres de línia i va per l\'ordre del catàleg', () => {
    expect(rows.find((r) => r.kind === 'line')?.length).toBeCloseTo(70);
    expect(rows[0].key).toBe('escenari');
    expect(rows.at(-1)?.key.startsWith('custom:')).toBe(true);
  });
  it('tradueix el nom del catàleg', () => {
    expect(buildLegend([rect({ item: 'escenari' })], 'es')[0].name).toBe('Escenario');
    expect(buildLegend([rect({ item: 'escenari' })], 'ca')[0].name).toBe('Escenari');
  });
});

describe('zona i escala', () => {
  it('niceScale dona la menor escala rodona que hi cap', () => {
    expect(niceScale(437)).toBe(500);
    expect(niceScale(500)).toBe(500);
    expect(niceScale(501)).toBe(600);
    expect(niceScale(1e9)).toBe(SCALES.at(-1));
  });
  it('elementsBounds té en compte girs, cercles i línies', () => {
    expect(elementsBounds([])).toBeNull();
    const b = elementsBounds([rect({ item: 'a', x: 10, y: 10, w: 4, h: 2, rot: 90 })])!;
    expect(b.w).toBeCloseTo(2);
    expect(b.h).toBeCloseTo(4);
    const c = elementsBounds([rect({ item: 'a', kind: 'circle', x: 5, y: 5, w: 2, h: 2 })])!;
    expect(c).toEqual({ x: 4, y: 4, w: 2, h: 2 });
    const l = elementsBounds([{ id: 'l', item: 'v', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: '', points: [1, 2, 11, 22] }])!;
    expect(l).toEqual({ x: 1, y: 2, w: 10, h: 20 });
  });
  it('elementsBounds ignora coordenades no finites', () => {
    const b = elementsBounds([rect({ item: 'a', x: NaN, y: 5 }), rect({ item: 'b', x: 10, y: 10, w: 2, h: 2 })])!;
    expect(Number.isFinite(b.x + b.y + b.w + b.h)).toBe(true);
  });
  it('padRegion afegeix marge sense sortir de la imatge', () => {
    const r = padRegion({ x: 2, y: 2, w: 20, h: 10 }, 100, 80);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.w).toBeGreaterThan(20);
    const edge = padRegion({ x: 90, y: 70, w: 10, h: 10 }, 100, 80);
    expect(edge.x + edge.w).toBeLessThanOrEqual(100);
    expect(edge.y + edge.h).toBeLessThanOrEqual(80);
  });
  it('barMeters tria una longitud rodona que no passa del màxim', () => {
    for (const mmPerM of [0.2, 1, 3.3, 10]) {
      const m = barMeters(mmPerM, 80);
      expect(BAR_LENGTHS).toContain(m);
      expect(m * mmPerM <= 80 || m === BAR_LENGTHS[0]).toBe(true);
    }
  });
});

describe('maquetació del full', () => {
  const sizes: [number, number][] = [
    [150, 100],
    [100, 150],
    [60, 60],
    [2000, 300],
    [30, 400],
    [800, 800],
  ];
  for (const paper of ['A4', 'A3'] as PaperId[]) {
    for (const orient of ['auto', 'landscape', 'portrait'] as Orient[]) {
      for (const rows of [0, 5, 14, 40]) {
        it(`${paper} ${orient} ${rows} files: tot cap dins del full i l'escala és rodona`, () => {
          for (const [w, h] of sizes) {
            const L = computeLayout({ paper, orient, region: { x: 0, y: 0, w, h }, legendRows: rows });
            const inside = (r: { x: number; y: number; w: number; h: number }) =>
              r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= L.pageW + 1e-6 && r.y + r.h <= L.pageH + 1e-6;
            expect(SCALES).toContain(L.scale);
            expect(inside(L.plan) && inside(L.mapArea) && inside(L.header) && inside(L.footer)).toBe(true);
            if (L.legend) expect(inside(L.legend)).toBe(true);
            // el plànol cap al seu espai (excepte si l'escala màxima de la taula no arriba)
            if (L.scale < SCALES.at(-1)!) {
              expect(L.plan.w).toBeLessThanOrEqual(L.mapArea.w + 1e-6);
              expect(L.plan.h).toBeLessThanOrEqual(L.mapArea.h + 1e-6);
            }
            // l'escala dibuixada és la declarada: 1 m reals = 1000/N mm de paper
            expect(L.plan.w).toBeCloseTo((w * 1000) / L.scale, 6);
            // la llegenda no es menja el plànol ni el solapa
            if (L.legend) {
              const overlap = L.plan.x < L.legend.x + L.legend.w && L.legend.x < L.plan.x + L.plan.w && L.plan.y < L.legend.y + L.legend.h && L.legend.y < L.plan.y + L.plan.h;
              expect(overlap).toBe(false);
            }
          }
        });
      }
    }
  }
  it('orientació automàtica: un plànol apaïsat va apaïsat i un d\'alt va vertical', () => {
    expect(computeLayout({ paper: 'A3', orient: 'auto', region: { x: 0, y: 0, w: 200, h: 80 }, legendRows: 8 }).landscape).toBe(true);
    expect(computeLayout({ paper: 'A3', orient: 'auto', region: { x: 0, y: 0, w: 60, h: 200 }, legendRows: 8 }).landscape).toBe(false);
  });
  it('mides de paper correctes (ISO 216)', () => {
    expect(PAPERS.A4).toEqual({ w: 297, h: 210 });
    expect(PAPERS.A3).toEqual({ w: 420, h: 297 });
  });
  it('sense elements no es reserva espai per a la llegenda', () => {
    const L = computeLayout({ paper: 'A4', orient: 'landscape', region: { x: 0, y: 0, w: 100, h: 60 }, legendRows: 0 });
    expect(L.legend).toBeNull();
  });
});

describe('PDF', () => {
  const dec = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
  it('llegeix la mida del JPEG', () => {
    expect(jpegInfo(TINY_JPEG)).toEqual({ w: 16, h: 8, comps: 3 });
    expect(jpegInfo(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
  });
  it('escriu un PDF d\'una pàgina amb la mida i la taula xref correctes', () => {
    const pdf = makePdf({ jpeg: TINY_JPEG, imgW: 16, imgH: 8, pageWmm: 420, pageHmm: 297, title: 'Plànol «Festa» ✓' });
    const s = dec(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toContain('/MediaBox [0 0 1190.55 841.89]');
    expect(s).toContain('/Filter /DCTDecode');
    expect(s).toContain('/Width 16 /Height 8');
    // cada entrada de xref apunta exactament a «N 0 obj»
    const start = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(start, start + 4)).toBe('xref');
    const entries = [...s.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(entries).toHaveLength(6);
    entries.forEach((off, i) => expect(s.slice(off, off + 8)).toBe(`${i + 1} 0 obj\n`));
    // els bytes del JPEG hi són sencers
    const at = s.indexOf('stream\n', s.indexOf('/DCTDecode')) + 7;
    expect(Array.from(pdf.slice(at, at + TINY_JPEG.length))).toEqual(Array.from(TINY_JPEG));
  });
  it('el títol va en UTF-16 hexadecimal: cap caràcter pot trencar el PDF', () => {
    const t = pdfText(') >> /JS (alert(1)) <<');
    expect(t).toMatch(/^<FEFF[0-9A-F]+>$/);
    expect(pdfText('à')).toBe('<FEFF00E0>');
    const pdf = dec(makePdf({ jpeg: TINY_JPEG, imgW: 16, imgH: 8, pageWmm: 297, pageHmm: 210, title: ') >> /JS (alert(1)) <<' }));
    expect(pdf).not.toContain('/JS');
  });
  it('refusa una imatge que no és JPEG', () => {
    expect(() => makePdf({ jpeg: new Uint8Array([0, 1, 2, 3]), imgW: 1, imgH: 1, pageWmm: 1, pageHmm: 1, title: '' })).toThrow();
  });
});

describe('nom de fitxer', () => {
  it('és segur: sense accents, barres ni punts estranys', () => {
    expect(fileName('Festa Major · Gràcia 2026!', 'A3', 'pdf')).toBe('festa-major-gracia-2026-A3.pdf');
    expect(fileName('../../etc/passwd', 'A4', 'png')).toBe('etc-passwd-A4.png');
    expect(fileName('   ', 'A4', 'pdf')).toBe('plano-A4.pdf');
    expect(fileName('x'.repeat(200), 'A3', 'pdf').length).toBeLessThan(60);
  });
});
