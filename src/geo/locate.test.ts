import { describe, expect, it, vi } from 'vitest';
import { lonLatToUtm } from './crs';
import { MAX_CALIBRATION_M, applyOffset, calibrate, outsideBy, planToLonLat, qualityOf, toPlan, trackPosition, validFix } from './locate';
import { loadRecents, pushRecent } from '../recents';

// Un plànol de 400 × 300 m amb la cantonada superior esquerra a (431800, 4582300) UTM
const base = { bbox: { minE: 431800, maxE: 432200, minN: 4582000, maxN: 4582300 } };

describe('toPlan / planToLonLat', () => {
  it('un punt a 100 m a l\'est i 50 m al sud de la cantonada superior esquerra → (100, 50)', () => {
    // lon/lat d'aquest punt UTM
    const [lon, lat] = planToLonLat(base, { x: 100, y: 50 });
    const p = toPlan(base, lon, lat);
    expect(p.x).toBeCloseTo(100, 1);
    expect(p.y).toBeCloseTo(50, 1);
  });
  it('anada i tornada (a ≤ 1 cm)', () => {
    for (const q of [{ x: 0, y: 0 }, { x: 400, y: 300 }, { x: 123.45, y: 67.89 }]) {
      const [lon, lat] = planToLonLat(base, q);
      const r = toPlan(base, lon, lat);
      expect(Math.abs(r.x - q.x)).toBeLessThan(0.02);
      expect(Math.abs(r.y - q.y)).toBeLessThan(0.02);
    }
  });
  it('a l\'est x creix, al nord y decreix', () => {
    const [lon, lat] = planToLonLat(base, { x: 100, y: 100 });
    const [e, n] = lonLatToUtm(lon, lat);
    expect(e).toBeCloseTo(431900, 1);
    expect(n).toBeCloseTo(4582200, 1);
    const north = toPlan(base, ...planToLonLat(base, { x: 100, y: 90 }));
    expect(north.y).toBeLessThan(100);
  });
});

describe('outsideBy', () => {
  it('0 a dins i a la vora', () => {
    expect(outsideBy({ x: 10, y: 10 }, 400, 300)).toBe(0);
    expect(outsideBy({ x: 400, y: 300 }, 400, 300)).toBe(0);
  });
  it('distància fins al rectangle', () => {
    expect(outsideBy({ x: -30, y: 10 }, 400, 300)).toBe(30);
    expect(outsideBy({ x: 430, y: 340 }, 400, 300)).toBe(50); // 30 i 40 → 50
  });
});

describe('correcció manual', () => {
  it('la diferència entre on toques i on diu el GPS', () => {
    const off = calibrate({ x: 100, y: 100 }, { x: 94, y: 103 })!;
    expect(off).toEqual({ x: -6, y: 3 });
    expect(applyOffset({ x: 200, y: 50 }, off)).toEqual({ x: 194, y: 53 });
  });
  it('sense correcció la posició no canvia', () => {
    const p = { x: 1, y: 2 };
    expect(applyOffset(p, null)).toBe(p);
  });
  it('rebutja corregir més de 200 m (probablement s\'ha tocat el lloc equivocat)', () => {
    expect(calibrate({ x: 0, y: 0 }, { x: MAX_CALIBRATION_M + 1, y: 0 })).toBeNull();
    expect(calibrate({ x: 0, y: 0 }, { x: MAX_CALIBRATION_M, y: 0 })).not.toBeNull();
  });
});

describe('qualitat i validació de lectures', () => {
  it('qualitat segons la precisió', () => {
    expect(qualityOf(3)).toBe('good');
    expect(qualityOf(8)).toBe('good');
    expect(qualityOf(15)).toBe('fair');
    expect(qualityOf(60)).toBe('poor');
  });
  it('descarta lectures impossibles', () => {
    expect(validFix(2, 41, 5)).toBe(true);
    const bad: [number, number, number][] = [[NaN, 41, 5], [2, Infinity, 5], [2, 91, 5], [181, 41, 5], [2, 41, -1], [2, 41, NaN], [2, 41, 5000]];
    for (const [lon, lat, acc] of bad) expect(validFix(lon, lat, acc), `${lon},${lat},${acc}`).toBe(false);
  });
});

describe('trackPosition', () => {
  function fakeGeo() {
    let ok: PositionCallback = () => {};
    let ko: PositionErrorCallback = () => {};
    return {
      geo: {
        watchPosition: vi.fn((s: PositionCallback, e?: PositionErrorCallback | null, _o?: PositionOptions) => {
          ok = s;
          ko = e ?? (() => {});
          return 7;
        }),
        clearWatch: vi.fn(),
      },
      send: (lon: number, lat: number, acc: number) => ok({ coords: { longitude: lon, latitude: lat, accuracy: acc }, timestamp: 1234 } as GeolocationPosition),
      fail: (code: number) => ko({ code } as GeolocationPositionError),
    };
  }
  it('envia posicions al plànol i para el seguiment', () => {
    const f = fakeGeo();
    const fixes: unknown[] = [];
    const stop = trackPosition(base, { fix: (x) => fixes.push(x), error: () => {} }, f.geo);
    const [lon, lat] = planToLonLat(base, { x: 50, y: 60 });
    f.send(lon, lat, 6.04);
    f.send(NaN, lat, 5); // lectura inútil: s'ignora
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ acc: 6, t: 1234 });
    expect((fixes[0] as { p: { x: number } }).p.x).toBeCloseTo(50, 1);
    expect(f.geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true });
    stop();
    expect(f.geo.clearWatch).toHaveBeenCalledWith(7);
  });
  it('tradueix els errors', () => {
    const f = fakeGeo();
    const errs: string[] = [];
    trackPosition(base, { fix: () => {}, error: (e) => errs.push(e) }, f.geo);
    f.fail(1);
    f.fail(2);
    f.fail(3);
    expect(errs).toEqual(['denied', 'unavailable', 'timeout']);
  });
  it('sense geolocalització → no disponible', () => {
    const errs: string[] = [];
    const stop = trackPosition(base, { fix: () => {}, error: (e) => errs.push(e) }, undefined);
    // en entorn Node `navigator.geolocation` no existeix: el paràmetre per defecte és undefined
    expect(errs).toEqual(['unavailable']);
    expect(() => stop()).not.toThrow();
  });
});

describe('recents', () => {
  const valid = (id: string) => ['carpa', 'barra', 'wc', 'cadira'].includes(id);
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('el darrer, primer; sense duplicats', () => {
    const s = mem();
    pushRecent('carpa', valid, s);
    pushRecent('barra', valid, s);
    expect(pushRecent('carpa', valid, s)).toEqual(['carpa', 'barra']);
    expect(loadRecents(valid, s)).toEqual(['carpa', 'barra']);
  });
  it('màxim 8', () => {
    const s = mem();
    const all = (id: string) => id.startsWith('x');
    for (let i = 0; i < 12; i++) pushRecent('x' + i, all, s);
    expect(loadRecents(all, s)).toHaveLength(8);
    expect(loadRecents(all, s)[0]).toBe('x11');
  });
  it('no es fia del que hi ha al disc', () => {
    const s = mem();
    s.setItem('recents', JSON.stringify(['carpa', 'hack', 3, null, { a: 1 }, 'barra', 'carpa']));
    expect(loadRecents(valid, s)).toEqual(['carpa', 'barra']);
    s.setItem('recents', '{no json');
    expect(loadRecents(valid, s)).toEqual([]);
    s.setItem('recents', '"text"');
    expect(loadRecents(valid, s)).toEqual([]);
  });
  it('sense emmagatzematge (o que falla) no peta', () => {
    expect(loadRecents(valid, null)).toEqual([]);
    expect(pushRecent('wc', valid, null)).toEqual(['wc']);
    const boom = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(pushRecent('wc', valid, boom)).toEqual(['wc']);
  });
});
