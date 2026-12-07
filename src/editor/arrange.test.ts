import { describe, expect, it } from 'vitest';
import type { PlanElement } from '../storage/db';
import { alignDeltas, bboxOf, distributeDeltas, groupMates, intersectsBox, segmentTouchesBox, unitsOf } from './arrange';
import { isPlanElement } from '../storage/draft';

let n = 0;
const rect = (x: number, y: number, w = 2, h = 2, o: Partial<PlanElement> = {}): PlanElement => ({ id: `e${n++}`, item: 'carpa', kind: 'rect', x, y, w, h, rot: 0, label: 'c', ...o });
const line = (pts: number[], o: Partial<PlanElement> = {}): PlanElement => ({ id: `l${n++}`, item: 'vall', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'v', points: pts, ...o });
const area = (pts: number[]): PlanElement => ({ ...line(pts), id: `a${n++}`, kind: 'area' });
const apply = (els: PlanElement[], m: Map<string, { dx: number; dy: number }>) =>
  els.map((e) => ({ ...e, x: e.x + (m.get(e.id)?.dx ?? 0), y: e.y + (m.get(e.id)?.dy ?? 0) }));

describe('bboxOf', () => {
  it('rectangle sense girar i girat 90°', () => {
    expect(bboxOf(rect(10, 10, 4, 2))).toEqual({ x0: 8, y0: 9, x1: 12, y1: 11 });
    const b = bboxOf(rect(10, 10, 4, 2, { rot: 90 }));
    expect(b.x1 - b.x0).toBeCloseTo(2);
    expect(b.y1 - b.y0).toBeCloseTo(4);
  });
  it('rectangle a 45° és més gran que sense girar', () => {
    const b = bboxOf(rect(0, 0, 2, 2, { rot: 45 }));
    expect(b.x1 - b.x0).toBeCloseTo(2 * Math.SQRT2);
  });
  it('cercle (el·lipse) i línies', () => {
    const c = bboxOf(rect(5, 5, 4, 4, { kind: 'circle' }));
    expect(c).toEqual({ x0: 3, y0: 3, x1: 7, y1: 7 });
    expect(bboxOf(line([1, 2, 11, 22]))).toEqual({ x0: 1, y0: 2, x1: 11, y1: 22 });
  });
});

describe('recuadre de selecció', () => {
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it('objectes: n\'hi ha prou que la caixa el toqui', () => {
    expect(intersectsBox(rect(5, 5), box)).toBe(true);
    expect(intersectsBox(rect(10.5, 5), box)).toBe(true); // la vora, 0,5 m a dins
    expect(intersectsBox(rect(13, 5), box)).toBe(false);
  });
  it('una vall llarga no es selecciona si el recuadre no la travessa', () => {
    const vall = line([-50, 20, 50, 20, 50, -50]); // envolta el recuadre però no el toca
    expect(intersectsBox(vall, box)).toBe(false);
    expect(intersectsBox(line([-50, 5, 50, 5]), box)).toBe(true); // el travessa sense cap vèrtex a dins
    expect(intersectsBox(line([5, 5, 80, 80]), box)).toBe(true); // un vèrtex a dins
  });
  it('una zona també es selecciona si el recuadre cau tot dins', () => {
    const zona = area([-100, -100, 100, -100, 100, 100, -100, 100]);
    expect(intersectsBox(zona, { x0: 1, y0: 1, x1: 3, y1: 3 })).toBe(true);
    expect(intersectsBox(zona, { x0: 200, y0: 200, x1: 210, y1: 210 })).toBe(false);
  });
  it('segmentTouchesBox: casos límit', () => {
    expect(segmentTouchesBox(-5, -5, 15, 15, box)).toBe(true); // diagonal
    expect(segmentTouchesBox(-5, 11, 15, 11, box)).toBe(false); // paral·lel just a fora
    expect(segmentTouchesBox(3, 3, 3, 3, box)).toBe(true); // un punt a dins
    expect(segmentTouchesBox(20, 20, 20, 20, box)).toBe(false);
  });
});

describe('alinear', () => {
  const a = rect(0, 0, 2, 2);
  const b = rect(10, 5, 4, 2);
  const c = rect(4, -6, 2, 6);
  const els = [a, b, c];
  it('esquerra / dreta / dalt / baix usen la vora de cada caixa', () => {
    const left = apply(els, alignDeltas(els, 'left')).map((e) => bboxOf(e).x0);
    expect(new Set(left.map((v) => Math.round(v * 1e6))).size).toBe(1);
    const right = apply(els, alignDeltas(els, 'right')).map((e) => bboxOf(e).x1);
    expect(new Set(right.map((v) => Math.round(v * 1e6))).size).toBe(1);
    const top = apply(els, alignDeltas(els, 'top')).map((e) => bboxOf(e).y0);
    expect(new Set(top.map((v) => Math.round(v * 1e6))).size).toBe(1);
    const bottom = apply(els, alignDeltas(els, 'bottom')).map((e) => bboxOf(e).y1);
    expect(new Set(bottom.map((v) => Math.round(v * 1e6))).size).toBe(1);
  });
  it('alinear a l\'esquerra porta tot al punt més a l\'esquerra del conjunt', () => {
    const m = alignDeltas(els, 'left');
    expect(m.get(b.id)).toEqual({ dx: -9, dy: 0 }); // b: x0=8 → -1
    expect(Math.min(...apply(els, m).map((e) => bboxOf(e).x0))).toBeCloseTo(-1);
  });
  it('centrar horitzontal / vertical coincideix amb els centres', () => {
    const h = apply(els, alignDeltas(els, 'hcenter'));
    const cx = h.map((e) => (bboxOf(e).x0 + bboxOf(e).x1) / 2);
    expect(Math.max(...cx) - Math.min(...cx)).toBeLessThan(1e-6);
    const v = apply(els, alignDeltas(els, 'vmiddle'));
    const cy = v.map((e) => (bboxOf(e).y0 + bboxOf(e).y1) / 2);
    expect(Math.max(...cy) - Math.min(...cy)).toBeLessThan(1e-6);
  });
  it('amb menys de 2 peces no fa res', () => {
    expect(alignDeltas([a], 'left').size).toBe(0);
    expect(alignDeltas([], 'left').size).toBe(0);
  });
  it('un grup es mou sencer: no es desfà la seva disposició', () => {
    const g1 = rect(0, 0, 2, 2, { group: 'G' });
    const g2 = rect(5, 3, 2, 2, { group: 'G' });
    const solo = rect(20, 10, 2, 2);
    const m = alignDeltas([g1, g2, solo], 'left');
    expect(m.get(g1.id)).toEqual(m.get(g2.id)); // mateix desplaçament
    const moved = apply([g1, g2, solo], m);
    expect(moved[1].x - moved[0].x).toBe(5);
    expect(moved[1].y - moved[0].y).toBe(3);
  });
  it('tot un sol grup: no hi ha res a alinear', () => {
    expect(alignDeltas([rect(0, 0, 2, 2, { group: 'G' }), rect(5, 5, 2, 2, { group: 'G' })], 'top').size).toBe(0);
  });
});

describe('repartir', () => {
  it('buits iguals entre vores i els extrems no es mouen', () => {
    const els = [rect(0, 0, 2, 2), rect(3, 0, 4, 2), rect(20, 0, 2, 2)]; // vores: [-1,1] [1,5] [19,21]
    const m = distributeDeltas(els, 'h');
    const out = apply(els, m).map(bboxOf).sort((a, b) => a.x0 - b.x0);
    const gap1 = out[1].x0 - out[0].x1;
    const gap2 = out[2].x0 - out[1].x1;
    expect(gap1).toBeCloseTo(gap2);
    expect(m.get(els[0].id)).toEqual({ dx: 0, dy: 0 });
    expect(m.get(els[2].id)).toEqual({ dx: 0, dy: 0 });
  });
  it('en vertical, sense importar l\'ordre d\'entrada', () => {
    const els = [rect(0, 30, 2, 2), rect(0, 0, 2, 2), rect(0, 4, 2, 2)];
    const out = apply(els, distributeDeltas(els, 'v')).map(bboxOf).sort((a, b) => a.y0 - b.y0);
    expect(out[1].y0 - out[0].y1).toBeCloseTo(out[2].y0 - out[1].y1);
  });
  it('cal tenir ≥ 3 peces', () => {
    expect(distributeDeltas([rect(0, 0), rect(5, 5)], 'h').size).toBe(0);
    // 2 grups + 0 solts són 2 peces
    expect(distributeDeltas([rect(0, 0, 2, 2, { group: 'A' }), rect(3, 0, 2, 2, { group: 'A' }), rect(9, 0, 2, 2, { group: 'B' })], 'h').size).toBe(0);
  });
});

describe('grups', () => {
  const els = [rect(0, 0, 2, 2, { group: 'G' }), rect(5, 5, 2, 2, { group: 'G' }), rect(9, 9), rect(1, 1, 2, 2, { group: 'H' })];
  it('unitsOf junta els membres d\'un grup i deixa els solts', () => {
    const u = unitsOf(els);
    expect(u).toHaveLength(3);
    expect(u.find((x) => x.ids.length === 2)?.box).toEqual({ x0: -1, y0: -1, x1: 6, y1: 6 });
  });
  it('groupMates', () => {
    expect(groupMates(els, els[0].id).sort()).toEqual([els[0].id, els[1].id].sort());
    expect(groupMates(els, els[2].id)).toEqual([els[2].id]);
    expect(groupMates(els, 'nope')).toEqual([]);
  });
});

describe('validació del camp «group» en llegir de disc', () => {
  const ok = { id: 'a', item: 'carpa', kind: 'rect', x: 0, y: 0, w: 1, h: 1, rot: 0, label: '' };
  it('accepta sense grup o amb un text curt, i rebutja la resta', () => {
    expect(isPlanElement(ok)).toBe(true);
    expect(isPlanElement({ ...ok, group: 'g-1' })).toBe(true);
    expect(isPlanElement({ ...ok, group: '' })).toBe(false);
    expect(isPlanElement({ ...ok, group: 'x'.repeat(65) })).toBe(false);
    expect(isPlanElement({ ...ok, group: { evil: true } })).toBe(false);
    expect(isPlanElement({ ...ok, group: 7 })).toBe(false);
  });
});
