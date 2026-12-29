import { describe, expect, it } from 'vitest';
import type { PlanElement } from '../storage/db';
import { isPlanElement } from '../storage/draft';
import { MAX_NEW_ELEMENTS, buildRow, clampInt, extentAlong, rowCopyCount, rowOffsets, rowOk, rowSteps, type RowOpts } from './row';

let n = 0;
const rect = (x: number, y: number, w = 2, h = 2, o: Partial<PlanElement> = {}): PlanElement => ({ id: `e${n++}`, item: 'cadira', kind: 'rect', x, y, w, h, rot: 0, label: 'c', ...o });
const line = (pts: number[], o: Partial<PlanElement> = {}): PlanElement => ({ id: `l${n++}`, item: 'vall', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'v', points: pts, ...o });
const opts = (o: Partial<RowOpts> = {}): RowOpts => ({ perRow: 3, rows: 1, gap: 0, rowGap: 0, angle: 0, ...o });
const ids = () => {
  let i = 0;
  return () => `n${i++}`;
};

describe('llargada que ocupa un element en una direcció', () => {
  it('rectangle sense girar: ample en horitzontal, fons en vertical', () => {
    const c = rect(5, 5, 0.45, 0.5);
    expect(extentAlong([c], 0)).toBeCloseTo(0.45);
    expect(extentAlong([c], 90)).toBeCloseTo(0.5);
    expect(extentAlong([c], 180)).toBeCloseTo(0.45); // el sentit no hi fa res
  });
  it('rectangle girat 90° canvia l\'ample pel fons; a 45° un quadrat fa √2', () => {
    expect(extentAlong([rect(0, 0, 4, 1, { rot: 90 })], 0)).toBeCloseTo(1);
    expect(extentAlong([rect(0, 0, 1, 1, { rot: 45 })], 0)).toBeCloseTo(Math.SQRT2);
  });
  it('en la direcció del propi gir, un rectangle girat ocupa tot el seu ample', () => {
    expect(extentAlong([rect(0, 0, 4, 1, { rot: 30 })], 30)).toBeCloseTo(4);
    expect(extentAlong([rect(0, 0, 4, 1, { rot: 30 })], 120)).toBeCloseTo(1);
  });
  it('cercle: el diàmetre en qualsevol direcció; el·lipse girada, el seu semieix', () => {
    const c = rect(0, 0, 3, 3, { kind: 'circle' });
    for (const a of [0, 33, 90, 200]) expect(extentAlong([c], a)).toBeCloseTo(3);
    const e = rect(0, 0, 4, 2, { kind: 'circle', rot: 90 }); // el·lipse tombada
    expect(extentAlong([e], 0)).toBeCloseTo(2);
    expect(extentAlong([e], 90)).toBeCloseTo(4);
  });
  it('una vall: la seva llargada en el sentit del tram, gairebé res de través', () => {
    const v = line([0, 0, 10, 0]);
    expect(extentAlong([v], 0)).toBeCloseTo(10);
    expect(extentAlong([v], 90)).toBeCloseTo(0);
  });
  it('un conjunt compta de punta a punta (no la suma de cadascun)', () => {
    const a = rect(0, 0, 2, 2);
    const b = rect(5, 0, 2, 2);
    expect(extentAlong([a, b], 0)).toBeCloseTo(7); // de -1 a 6
    expect(extentAlong([], 0)).toBe(0);
  });
});

describe('separació', () => {
  it('el pas és la mida + l\'espai lliure; entre files, el de través', () => {
    const s = rowSteps([rect(0, 0, 0.45, 0.5)], opts({ gap: 0.1, rowGap: 0.3 }));
    expect(s.along).toBeCloseTo(0.55);
    expect(s.across).toBeCloseTo(0.8);
  });
  it('l\'espai negatiu no encavalca (es tracta com 0)', () => {
    expect(rowSteps([rect(0, 0, 2, 2)], opts({ gap: -5 })).along).toBeCloseTo(2);
  });
  it('en diagonal el pas segueix la projecció', () => {
    const s = rowSteps([rect(0, 0, 1, 1)], opts({ angle: 45 }));
    expect(s.along).toBeCloseTo(Math.SQRT2);
  });
});

describe('desplaçaments de la fila', () => {
  it('una fila cap a l\'est: n-1 còpies, cada pas més a la dreta', () => {
    const o = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 4, gap: 1 }));
    expect(o).toEqual([
      { dx: 2, dy: 0 },
      { dx: 4, dy: 0 },
      { dx: 6, dy: 0 },
    ]);
  });
  it('cap al sud (90°) i cap a l\'oest (180°)', () => {
    const s = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 3, angle: 90 }));
    expect(s.map((p) => [Math.round(p.dx), Math.round(p.dy)])).toEqual([
      [0, 1],
      [0, 2],
    ]);
    const w = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 2, angle: 180 }));
    expect(w[0].dx).toBeCloseTo(-1);
    expect(Math.abs(w[0].dy)).toBeLessThan(1e-6);
  });
  it('graella: les files noves surten a la dreta del sentit de la fila (cap al sud amb la fila cap a l\'est)', () => {
    const o = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 2, rows: 2, gap: 1, rowGap: 2 }));
    expect(o).toEqual([
      { dx: 2, dy: 0 },
      { dx: 0, dy: 3 },
      { dx: 2, dy: 3 },
    ]);
  });
  it('graella amb la fila cap al sud: les files noves van cap a l\'oest', () => {
    const o = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 1, rows: 2, angle: 90, rowGap: 1 }));
    expect(o).toHaveLength(1);
    expect(o[0].dx).toBeCloseTo(-2);
    expect(Math.abs(o[0].dy)).toBeLessThan(1e-6);
  });
  it('en diagonal', () => {
    const o = rowOffsets([rect(0, 0, 1, 1)], opts({ perRow: 2, angle: 45 }));
    expect(o[0].dx).toBeCloseTo(1);
    expect(o[0].dy).toBeCloseTo(1);
  });
});

describe('quantitat i límit', () => {
  it('compta còpies i no l\'original; amb diversos elements, cadascun es repeteix', () => {
    expect(rowCopyCount(1, opts({ perRow: 5 }))).toBe(4);
    expect(rowCopyCount(3, opts({ perRow: 5, rows: 2 }))).toBe(27);
    expect(rowCopyCount(1, opts({ perRow: 1, rows: 1 }))).toBe(0);
  });
  it('rowOk: cal alguna còpia i no passar-se del tope', () => {
    expect(rowOk(1, opts({ perRow: 1 }))).toBe(false);
    expect(rowOk(1, opts({ perRow: 2 }))).toBe(true);
    expect(rowOk(1, opts({ perRow: MAX_NEW_ELEMENTS + 1 }))).toBe(true); // exactament el tope de còpies
    expect(rowOk(1, opts({ perRow: MAX_NEW_ELEMENTS + 2 }))).toBe(false);
    expect(rowOk(10, opts({ perRow: 50 }))).toBe(false); // 490 noves
  });
  it('clampInt', () => {
    expect(clampInt(3.6, 1, 10)).toBe(4);
    expect(clampInt(-4, 1, 10)).toBe(1);
    expect(clampInt(99, 1, 10)).toBe(10);
    expect(clampInt(NaN, 1, 10)).toBe(1);
  });
});

describe('còpies', () => {
  it('cadires en fila: noves posicions, ids únics, la resta d\'atributs igual i vàlides', () => {
    const c = rect(10, 20, 0.45, 0.5, { label: 'Cadira', color: '#123456' });
    const { copies, groupId } = buildRow([c], opts({ perRow: 4, gap: 0.05 }), ids());
    expect(groupId).toBeUndefined();
    expect(copies).toHaveLength(3);
    [10.5, 11, 11.5].forEach((v, i) => expect(copies[i].x).toBeCloseTo(v, 3));
    for (const e of copies) {
      expect(e.y).toBe(20);
      expect([e.w, e.h, e.rot, e.label, e.color, e.item]).toEqual([0.45, 0.5, 0, 'Cadira', '#123456', 'cadira']);
      expect(isPlanElement(e)).toBe(true);
    }
    expect(new Set([c.id, ...copies.map((e) => e.id)]).size).toBe(4);
  });
  it('una cadira girada ocupa més a la fila: el pas en té en compte el gir i les còpies conserven el gir', () => {
    const c = rect(0, 0, 0.45, 0.5, { rot: 15 });
    const { copies } = buildRow([c], opts({ perRow: 2, gap: 0.05 }), ids());
    const ext = 0.45 * Math.cos((15 * Math.PI) / 180) + 0.5 * Math.sin((15 * Math.PI) / 180);
    expect(copies[0].x).toBeCloseTo(ext + 0.05, 3);
    expect(copies[0].rot).toBe(15);
  });
  it('no toca l\'element original', () => {
    const c = rect(1, 1);
    const before = JSON.stringify(c);
    buildRow([c], opts(), ids());
    expect(JSON.stringify(c)).toBe(before);
  });
  it('una vall (línia): es desplacen tots els punts', () => {
    const v = line([0, 0, 10, 0, 10, 5]);
    const { copies } = buildRow([v], opts({ perRow: 2, angle: 90, gap: 4 }), ids());
    expect(copies).toHaveLength(1);
    const want = [0, 9, 10, 9, 10, 14]; // la fila cap al sud: 5 m de vall + 4 m d'espai = pas de 9 m
    copies[0].points!.forEach((v2, i) => expect(v2).toBeCloseTo(want[i], 2));
    expect(isPlanElement(copies[0])).toBe(true);
  });
  it('diversos elements: es repeteixen alhora i mantenen la seva posició relativa', () => {
    const a = rect(0, 0, 2, 2);
    const b = rect(3, 0, 2, 2); // el conjunt va de -1 a 4: 5 m
    const { copies } = buildRow([a, b], opts({ perRow: 2, gap: 1 }), ids());
    expect(copies).toHaveLength(2);
    expect(copies[0].x).toBeCloseTo(6);
    expect(copies[1].x).toBeCloseTo(9);
    expect(copies[1].x - copies[0].x).toBeCloseTo(b.x - a.x);
  });
  it('graella de cadires: files × columnes', () => {
    const { copies } = buildRow([rect(0, 0, 1, 1)], opts({ perRow: 5, rows: 4 }), ids());
    expect(copies).toHaveLength(19);
    const spots = new Set(copies.map((e) => `${Math.round(e.x)},${Math.round(e.y)}`));
    expect(spots.size).toBe(19); // cap no queda damunt d'un altre
    expect(spots.has('0,0')).toBe(false);
  });

  describe('grups', () => {
    it('amb «agrupa» i sense cap grup: originals i còpies formen un grup nou', () => {
      const c = rect(0, 0);
      const { copies, groupId } = buildRow([c], opts({ perRow: 3 }), ids(), { groupAll: true });
      expect(groupId).toBeTruthy();
      expect(copies.every((e) => e.group === groupId)).toBe(true);
    });
    it('sense «agrupa», no es crea cap grup', () => {
      const { copies, groupId } = buildRow([rect(0, 0)], opts({ perRow: 3 }), ids(), { groupAll: false });
      expect(groupId).toBeUndefined();
      expect(copies.every((e) => e.group === undefined)).toBe(true);
    });
    it('un grup sencer es copia com un grup nou per a cada còpia', () => {
      const a = rect(0, 0, 2, 2, { group: 'G' });
      const b = rect(3, 0, 2, 2, { group: 'G' });
      const { copies, groupId } = buildRow([a, b], opts({ perRow: 3, gap: 1 }), ids(), { groupAll: true, isWholeGroup: () => true });
      expect(groupId).toBeUndefined(); // no s'aniuen grups
      expect(copies).toHaveLength(4);
      const g1 = new Set(copies.slice(0, 2).map((e) => e.group));
      const g2 = new Set(copies.slice(2).map((e) => e.group));
      expect(g1.size).toBe(1);
      expect(g2.size).toBe(1);
      expect([...g1][0]).not.toBe('G');
      expect([...g1][0]).not.toBe([...g2][0]);
    });
    it('un element aïllat d\'un grup: les còpies s\'hi afegeixen', () => {
      const a = rect(0, 0, 2, 2, { group: 'G' });
      const { copies } = buildRow([a], opts({ perRow: 3 }), ids(), { isWholeGroup: () => false });
      expect(copies.every((e) => e.group === 'G')).toBe(true);
    });
  });
});
