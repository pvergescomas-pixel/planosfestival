import { describe, expect, it } from 'vitest';
import { CATALOG, CATALOG_BY_ID, makeElements, norm, parseInput, searchCatalog } from '../catalog';
import {
  distToPolyline,
  hitElement,
  normDeg,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  polylineLength,
  snapStep,
  snapTo,
  toLocal,
} from './geometry';
import type { PlanElement } from '../storage/db';

describe('parseInput (el que escrius)', () => {
  it('carpa 3x3', () => {
    expect(parseInput('carpa 3x3')).toMatchObject({ qty: 1, text: 'carpa', w: 3, h: 3 });
  });
  it('escenari 10 per 8', () => {
    expect(parseInput('escenari 10 per 8')).toMatchObject({ text: 'escenari', w: 10, h: 8 });
  });
  it('decimals amb coma i punt', () => {
    expect(parseInput('taula 1,8x0.8')).toMatchObject({ text: 'taula', w: 1.8, h: 0.8 });
  });
  it('quantitat: "4 cadires"', () => {
    expect(parseInput('4 cadires')).toMatchObject({ qty: 4, text: 'cadires' });
    expect(parseInput('6 carpes 3x3')).toMatchObject({ qty: 6, text: 'carpes', w: 3, h: 3 });
    expect(parseInput('4 x carpes')).toMatchObject({ qty: 4, text: 'carpes' });
  });
  it('un sol nombre = costat o diàmetre', () => {
    expect(parseInput('bidó 0,8')).toMatchObject({ text: 'bidó', single: 0.8 });
    expect(parseInput('carpa 4m')).toMatchObject({ text: 'carpa', single: 4 });
    expect(parseInput('bidó d0.9')).toMatchObject({ text: 'bidó', single: 0.9 });
  });
  it('"3x3" sol no és una quantitat', () => {
    expect(parseInput('3x3')).toMatchObject({ qty: 1, text: '', w: 3, h: 3 });
  });
  it('ignora mides absurdes', () => {
    expect(parseInput('carpa 0x0').w).toBeUndefined();
    expect(parseInput('carpa 9999x2').w).toBeUndefined();
  });
});

describe('searchCatalog', () => {
  const first = (q: string) => searchCatalog(q)[0]?.id;
  it('troba pel nom en català i castellà', () => {
    expect(first('escenari')).toBe('escenari');
    expect(first('escenario')).toBe('escenari');
    expect(first('carpa')).toBe('carpa');
    expect(first('carpes')).toBe('carpa');
    expect(first('carpas')).toBe('carpa');
  });
  it('ignora accents i majúscules', () => {
    expect(first('BIDO')).toBe('bido');
    expect(first('bidón')).toBe('bido');
    expect(first('Quadre electric')).toBe('quadre');
  });
  it('sinònims del dia a dia', () => {
    expect(first('bany')).toBe('wc');
    expect(first('baño')).toBe('wc');
    expect(first('market')).toBe('mercat');
    expect(first('markets')).toBe('mercat');
    expect(first('valla')).toBe('vall');
    expect(first('tanca')).toBe('vall');
    expect(first('cable')).toBe('cable');
    expect(first('mesa alta')).toBe('taula-alta');
    expect(first('taula')).toBe('taula');
    expect(first('altavoz')).toBe('altaveu');
    expect(first('llums')).toBe('llum');
    expect(first('silla')).toBe('cadira');
    expect(first('foodtruck')).toBe('food-truck');
    expect(first('generadors')).toBe('generador');
  });
  it('notes de camp', () => {
    expect(first('arbre')).toBe('arbre');
    expect(first('árbol')).toBe('arbre');
    expect(first('perill')).toBe('obstacle');
    expect(first('peligro')).toBe('obstacle');
    expect(first('nota')).toBe('nota');
    expect(first('referencia')).toBe('referencia');
    expect(first('desnivell')).toBe('obstacle');
  });
  it('prefixos mentre escrius', () => {
    expect(first('esc')).toBe('escenari');
    expect(first('gen')).toBe('generador');
  });
  it('consultes de diverses paraules, amb o sense "de/d\'"', () => {
    expect(first('punt aigua')).toBe('aigua');
    expect(first("punt d'aigua")).toBe('aigua');
    expect(first('punto de agua')).toBe('aigua');
    expect(first('punt info')).toBe('info');
    expect(first('zona vip')).toBe('zona-vip');
    expect(first('primers auxilis')).toBe('primers-auxilis');
    expect(first('taula alta')).toBe('taula-alta');
    expect(first('food truck')).toBe('food-truck');
  });
  it('les paraules buides soles no troben res', () => {
    expect(searchCatalog('de la')).toEqual([]);
  });
  it('res no coincideix → buit', () => {
    expect(searchCatalog('xyzqq')).toEqual([]);
    expect(searchCatalog('')).toEqual([]);
  });
  it('tots els elements que ha demanat l\'usuari existeixen al catàleg', () => {
    for (const q of ['escenari', 'carpa', 'bany', 'barra', 'food truck', 'generador', 'vall', 'accés', 'market', 'cadira', 'taula', 'bidó', 'taula alta', 'cablejat', 'altaveu', 'llum']) {
      expect(searchCatalog(q).length, q).toBeGreaterThan(0);
    }
  });
  it('catàleg consistent: ids únics, mides vàlides, línies amb estil', () => {
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(CATALOG.length);
    for (const c of CATALOG) {
      if (c.kind === 'rect' || c.kind === 'circle') expect(c.w, c.id).toBeGreaterThan(0);
      if (c.kind === 'circle') expect(c.h).toBe(c.w);
      if (c.kind === 'line') expect(c.line, c.id).toBeDefined();
    }
  });
  it('norm', () => {
    expect(norm('  Càrrega  I Descàrrega ')).toBe('carrega i descarrega');
  });
});

describe('makeElements', () => {
  let n = 0;
  const id = () => `id${++n}`;
  const at = { x: 10, y: 20 };

  it('carpa per defecte: 3×3 centrada al punt', () => {
    const [e] = makeElements(CATALOG_BY_ID.carpa, parseInput('carpa'), at, id, 'ca');
    expect(e).toMatchObject({ item: 'carpa', kind: 'rect', x: 10, y: 20, w: 3, h: 3, rot: 0, label: 'Carpa' });
  });
  it('mida escrita guanya la del catàleg', () => {
    const [e] = makeElements(CATALOG_BY_ID.escenari, parseInput('escenari 12x9'), at, id, 'ca');
    expect(e).toMatchObject({ w: 12, h: 9 });
  });
  it('cercle: un número és el diàmetre i w = h', () => {
    const [e] = makeElements(CATALOG_BY_ID.bido, parseInput('bidó 0,8'), at, id, 'ca');
    expect(e).toMatchObject({ kind: 'circle', w: 0.8, h: 0.8 });
  });
  it('quantitat: en fila amb 0,3 m de separació', () => {
    const els = makeElements(CATALOG_BY_ID.cadira, parseInput('4 cadires'), at, id, 'es');
    expect(els).toHaveLength(4);
    expect(els.map((e) => e.x)).toEqual([10, 10.8, 11.6, 12.4]);
    expect(new Set(els.map((e) => e.id)).size).toBe(4);
    expect(els[0].label).toBe('Silla');
  });
  it('línia: un sol element amb el primer punt', () => {
    const els = makeElements(CATALOG_BY_ID.vall, parseInput('vall'), at, id, 'ca');
    expect(els).toHaveLength(1);
    expect(els[0]).toMatchObject({ kind: 'line', points: [10, 20] });
  });
  it('personalitzat: rectangle gris amb el text com a etiqueta', () => {
    const [e] = makeElements(null, parseInput('zona jocs 5x4'), at, id, 'ca');
    expect(e).toMatchObject({ item: 'custom', kind: 'rect', w: 5, h: 4, label: 'Zona jocs', color: '#868e96' });
    const [d] = makeElements(null, parseInput('caseta'), at, id, 'ca');
    expect(d).toMatchObject({ w: 2, h: 2 });
  });
});

describe('geometria', () => {
  it('snapTo / snapStep', () => {
    expect(snapTo(1.26, 0.5)).toBe(1.5);
    expect(snapTo(-0.1, 0.5)).toBe(0);
    expect(snapTo(3.14159, 0.1)).toBe(3.1);
    expect(snapStep(2)).toBe(0.5);
    expect(snapStep(8)).toBe(0.25);
    expect(snapStep(20)).toBe(0.1);
  });
  it('longitud d\'una polilínia i d\'un polígon tancat', () => {
    expect(polylineLength([0, 0, 3, 4])).toBe(5);
    expect(polylineLength([0, 0, 3, 0, 3, 4])).toBe(7);
    expect(polylineLength([0, 0, 3, 0, 3, 4], true)).toBe(12);
  });
  it('àrea i centroide', () => {
    expect(polygonArea([0, 0, 10, 0, 10, 5, 0, 5])).toBe(50);
    const c = polygonCentroid([0, 0, 10, 0, 10, 5, 0, 5]);
    expect(c.x).toBeCloseTo(5);
    expect(c.y).toBeCloseTo(2.5);
    // centroide d'una recta degenerada no peta
    expect(polygonCentroid([0, 0, 4, 0, 8, 0]).x).toBeCloseTo(4);
  });
  it('distància a una polilínia', () => {
    expect(distToPolyline({ x: 5, y: 3 }, [0, 0, 10, 0])).toBe(3);
    expect(distToPolyline({ x: -4, y: 3 }, [0, 0, 10, 0])).toBe(5);
  });
  it('punt dins d\'un polígon', () => {
    const sq = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, sq)).toBe(false);
  });
  it('toLocal gira en sentit horari (y cap avall)', () => {
    // un element girat 90° horari: el seu eix local +x apunta cap avall (+y del món)
    const l = toLocal({ x: 0, y: 5 }, 0, 0, 90);
    expect(l.x).toBeCloseTo(5);
    expect(l.y).toBeCloseTo(0);
  });
  it('hitElement: rectangle girat, tolerància, cercle, línia, àrea', () => {
    const base: PlanElement = { id: 'a', item: 'x', kind: 'rect', x: 10, y: 10, w: 6, h: 2, rot: 0, label: '' };
    expect(hitElement(base, { x: 12.9, y: 10.9 }, 0)).toBe(true);
    expect(hitElement(base, { x: 13.5, y: 10 }, 0)).toBe(false);
    expect(hitElement(base, { x: 13.5, y: 10 }, 1)).toBe(true); // amb tolerància de dit
    const rot = { ...base, rot: 90 }; // ara és alt i estret
    expect(hitElement(rot, { x: 10, y: 12.9 }, 0)).toBe(true);
    expect(hitElement(rot, { x: 12.9, y: 10 }, 0)).toBe(false);
    const c: PlanElement = { ...base, kind: 'circle', w: 1, h: 1 };
    expect(hitElement(c, { x: 10.4, y: 10 }, 0)).toBe(true);
    expect(hitElement(c, { x: 11, y: 10 }, 0)).toBe(false);
    const l: PlanElement = { ...base, kind: 'line', points: [0, 0, 10, 0] };
    expect(hitElement(l, { x: 5, y: 0.5 }, 0.6)).toBe(true);
    expect(hitElement(l, { x: 5, y: 2 }, 0.6)).toBe(false);
    const a: PlanElement = { ...base, kind: 'area', points: [0, 0, 10, 0, 10, 10, 0, 10] };
    expect(hitElement(a, { x: 5, y: 5 }, 0)).toBe(true);
    expect(hitElement(a, { x: 20, y: 5 }, 0.5)).toBe(false);
  });
  it('normDeg', () => {
    expect(normDeg(-90)).toBe(270);
    expect(normDeg(361.26)).toBe(1.3);
    expect(normDeg(0)).toBe(0);
  });
});
