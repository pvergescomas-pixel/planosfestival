// Posició GPS sobre el plànol: conversió, correcció manual i seguiment.
import { lonLatToUtm, utmToLonLat, type BBox, type LonLat } from './crs';

export type Pt = { x: number; y: number };

/** Posició sobre el plànol (m des de la cantonada superior esquerra) amb la seva precisió i hora. */
export interface Fix {
  p: Pt;
  /** precisió (radi, m) que informa el dispositiu */
  acc: number;
  t: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** lon/lat (GPS) → metres del plànol. El plànol és UTM 31N: x = est − minE, y = maxN − nord. */
export function toPlan(base: { bbox: BBox }, lon: number, lat: number): Pt {
  const [e, n] = lonLatToUtm(lon, lat);
  return { x: r2(e - base.bbox.minE), y: r2(base.bbox.maxN - n) };
}

export function planToLonLat(base: { bbox: BBox }, p: Pt): LonLat {
  return utmToLonLat(base.bbox.minE + p.x, base.bbox.maxN - p.y);
}

/** Quant (m) cau fora del rectangle w × h del plànol; 0 si és a dins. */
export function outsideBy(p: Pt, w: number, h: number): number {
  const dx = Math.max(0, -p.x, p.x - w);
  const dy = Math.max(0, -p.y, p.y - h);
  return Math.hypot(dx, dy);
}

export const applyOffset = (p: Pt, off: Pt | null): Pt => (off ? { x: r2(p.x + off.x), y: r2(p.y + off.y) } : p);

/** Màxim que acceptem de correcció manual: més enllà, el més probable és que s'hagi tocat el lloc equivocat. */
export const MAX_CALIBRATION_M = 200;

/**
 * Correcció manual: el GPS d'una tauleta falla 5–10 m, però l'ortofoto és exacta. Si toques on ets de veritat (`real`),
 * la diferència amb el que diu el GPS (`gps`) és la correcció que s'aplica a la resta de posicions.
 */
export function calibrate(gps: Pt, real: Pt): Pt | null {
  const off = { x: r2(real.x - gps.x), y: r2(real.y - gps.y) };
  return Math.hypot(off.x, off.y) > MAX_CALIBRATION_M ? null : off;
}

export type Quality = 'good' | 'fair' | 'poor';
export const qualityOf = (acc: number): Quality => (acc <= 8 ? 'good' : acc <= 20 ? 'fair' : 'poor');

/** Descarta lectures impossibles o inútils (coordenades no finites, precisió de quilòmetres). */
export function validFix(lon: number, lat: number, acc: number): boolean {
  return (
    Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Number.isFinite(acc) && acc >= 0 && acc <= 500
  );
}

export type TrackError = 'denied' | 'unavailable' | 'timeout';

/** Segueix la posició (GPS d'alta precisió). Retorna la funció per parar-ho. */
export function trackPosition(
  base: { bbox: BBox },
  on: { fix(f: Fix): void; error(e: TrackError): void },
  geo: Pick<Geolocation, 'watchPosition' | 'clearWatch'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation,
): () => void {
  if (!geo) {
    on.error('unavailable');
    return () => {};
  }
  const id = geo.watchPosition(
    (pos) => {
      const { longitude, latitude, accuracy } = pos.coords;
      if (!validFix(longitude, latitude, accuracy)) return;
      on.fix({ p: toPlan(base, longitude, latitude), acc: Math.round(accuracy * 10) / 10, t: pos.timestamp });
    },
    (err) => on.error(err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable'),
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
  );
  return () => geo.clearWatch(id);
}
