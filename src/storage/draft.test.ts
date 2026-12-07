import { describe, expect, it } from 'vitest';
import type { PlanElement } from './db';
import { clearDraft, isPlanElement, readDraft, writeDraft } from './draft';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const el = (id: string, extra: Partial<PlanElement> = {}): PlanElement => ({ id, item: 'carpa', kind: 'rect', x: 1, y: 2, w: 3, h: 3, rot: 0, label: 'Carpa', ...extra });

describe('diari de canvis', () => {
  it('recupera un diari més nou que el desat', () => {
    const s = mem();
    writeDraft('p1', [el('a')], 2000, s);
    expect(readDraft('p1', 1000, s)).toEqual([el('a')]);
  });
  it('ignora un diari més antic o igual que el desat', () => {
    const s = mem();
    writeDraft('p1', [el('a')], 1000, s);
    expect(readDraft('p1', 1000, s)).toBeNull();
    expect(readDraft('p1', 5000, s)).toBeNull();
  });
  it('un diari és per a un sol plànol', () => {
    const s = mem();
    writeDraft('p1', [el('a')], 2000, s);
    expect(readDraft('p2', 0, s)).toBeNull();
  });
  it('esborrar després de desar no tomba un canvi més nou', () => {
    const s = mem();
    writeDraft('p1', [el('a')], 1000, s);
    clearDraft('p1', 1500, s); // s'ha desat tot fins a 1500 → fora
    expect(s.m.has('draft:p1')).toBe(false);
    writeDraft('p1', [el('b')], 3000, s); // un canvi nou mentre el desat anterior encara es confirmava
    clearDraft('p1', 2000, s);
    expect(readDraft('p1', 2000, s)).toEqual([el('b')]);
  });
  it('un diari espatllat o amb dades estranyes es descarta, no peta', () => {
    const s = mem();
    s.setItem('draft:p1', '{no json');
    expect(readDraft('p1', 0, s)).toBeNull();
    s.setItem('draft:p1', JSON.stringify({ t: 9, elements: [el('a'), { id: 'x' }] }));
    expect(readDraft('p1', 0, s)).toBeNull(); // un sol element dolent invalida tot el diari
    s.setItem('draft:p1', JSON.stringify({ t: 9, elements: 'no' }));
    expect(readDraft('p1', 0, s)).toBeNull();
    s.setItem('draft:p1', JSON.stringify({ t: 'ara', elements: [] }));
    expect(readDraft('p1', 0, s)).toBeNull();
    clearDraft('p1', 0, s);
    expect(s.m.has('draft:p1')).toBe(false);
  });
  it('sense emmagatzematge no peta', () => {
    expect(() => writeDraft('p1', [el('a')], 1, null)).not.toThrow();
    expect(readDraft('p1', 0, null)).toBeNull();
    const boom = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(() => writeDraft('p1', [el('a')], 1, boom)).not.toThrow();
    expect(readDraft('p1', 0, boom)).toBeNull();
    expect(() => clearDraft('p1', 1, boom)).not.toThrow();
  });
});

describe('isPlanElement', () => {
  it('accepta elements vàlids, també línies amb punts', () => {
    expect(isPlanElement(el('a'))).toBe(true);
    expect(isPlanElement(el('l', { kind: 'line', points: [0, 0, 5, 5] }))).toBe(true);
  });
  it('rebutja tot el que no encaixa', () => {
    const bad: unknown[] = [null, 3, 'x', [], {}, el('a', { kind: 'blob' as never }), el('a', { x: NaN }), el('a', { w: Infinity }), el('a', { label: 3 as never }), el('a', { points: [1, 'a'] as never }), el('a', { color: 5 as never }), { ...el('a'), id: 5 }];
    for (const b of bad) expect(isPlanElement(b), JSON.stringify(b)).toBe(false);
  });
});
