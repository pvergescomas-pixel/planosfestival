import { describe, expect, it } from 'vitest';
import { CSP, CSP_HOSTS } from './csp';
import { parseHits } from './geo/search';

// Tot el codi font de l'app (sense proves) com a text.
const modules = import.meta.glob<string>('/src/**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true });
const sources = Object.entries(modules).filter(([f]) => !f.endsWith('.test.ts') && !f.endsWith('/csp.ts'));

describe('CSP', () => {
  const origins = new Set<string>();
  for (const [, code] of sources) for (const m of code.matchAll(/https?:\/\/[^/'"`\s)]+/g)) origins.add(m[0]);

  it('cada servidor extern que anomena el codi està permès per la CSP (i no n\'hi ha cap més)', () => {
    const allowed = new Set([...CSP_HOSTS.images, ...CSP_HOSTS.connect]);
    for (const o of origins) expect(allowed.has(o), `${o} no és a la CSP`).toBe(true);
    for (const a of allowed) expect(origins.has(a), `${a} és a la CSP però el codi no l'usa`).toBe(true);
  });
  it('no permet scripts en línia, eval, objectes ni formularis', () => {
    expect(CSP).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    expect(CSP).toContain("default-src 'none'");
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("object-src 'none'");
    expect(CSP).toContain("base-uri 'none'");
    expect(CSP).toContain("form-action 'none'");
  });
  it('el codi no fa servir API perilloses', () => {
    const bad = /\binnerHTML\b|\bouterHTML\b|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/;
    expect(sources.length).toBeGreaterThan(10);
    for (const [f, code] of sources) expect(code, f).not.toMatch(bad);
  });
});

describe('parseHits (resposta de Nominatim no fiable)', () => {
  const ok = { name: 'Parc', display_name: 'Parc, Barcelona', lat: '41.38', lon: '2.18', boundingbox: ['41.37', '41.39', '2.17', '2.19'] };
  it('accepta una resposta normal', () => {
    expect(parseHits([ok])).toEqual([{ name: 'Parc', label: 'Parc, Barcelona', lat: 41.38, lon: 2.18, bbox: [41.37, 41.39, 2.17, 2.19] }]);
  });
  it('no és un array → buit', () => {
    for (const v of [null, undefined, {}, 'x', 3, { length: 2 }]) expect(parseHits(v)).toEqual([]);
  });
  it('descarta coordenades no numèriques o fora de rang', () => {
    expect(parseHits([{ ...ok, lat: 'abc' }, { ...ok, lon: null }, { ...ok, lat: '95' }, { ...ok, lon: '999' }, { ...ok, lat: undefined }])).toEqual([]);
  });
  it('descarta una caixa incoherent però manté el resultat', () => {
    const [h] = parseHits([{ ...ok, boundingbox: ['41.39', '41.37', '2.17', '2.19'] }]);
    expect(h.bbox).toBeUndefined();
    expect(parseHits([{ ...ok, boundingbox: ['a', 'b', 'c', 'd'] }])[0].bbox).toBeUndefined();
    expect(parseHits([{ ...ok, boundingbox: ['1', '2', '3'] }])[0].bbox).toBeUndefined();
  });
  it('talla textos llargs i treu caràcters de control; HTML queda com a text', () => {
    const [h] = parseHits([{ ...ok, name: undefined, display_name: '<img src=x onerror=alert(1)>\u0000' + 'a'.repeat(500) }]);
    expect(h.label.length).toBeLessThanOrEqual(200);
    expect(h.label).not.toContain('\u0000');
    expect(h.name.startsWith('<img')).toBe(true); // es mostrarà escapat, mai com a HTML
  });
  it('no més de 6 resultats i ignora elements que no són objectes', () => {
    expect(parseHits(Array.from({ length: 20 }, () => ok))).toHaveLength(6);
    expect(parseHits([null, 4, 'x', ok])).toHaveLength(1);
  });
});
