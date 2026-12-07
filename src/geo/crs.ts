import proj4 from 'proj4';

/**
 * Tot el plànol viu en metres reals dins de l'ETRS89 / UTM 31N (EPSG:25831),
 * el sistema oficial de Catalunya. El factor d'escala de la graella UTM a
 * Catalunya és ≈ 0,9996–1,0000, és a dir, errors < 4 cm cada 100 m: negligible.
 * (Web Mercator, en canvi, estira les distàncies ≈ 33 % a la latitud de Barcelona.)
 */
export const UTM31 = 'EPSG:25831';
proj4.defs(UTM31, '+proj=utm +zone=31 +ellps=GRS80 +units=m +no_defs +type=crs');

export type LonLat = [lon: number, lat: number];
/** [est, nord] en metres UTM */
export type EN = [east: number, north: number];

export interface BBox {
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
}

const DEG = Math.PI / 180;
const CENTRAL_MERIDIAN = 3; // zona UTM 31

export const lonLatToUtm = (lon: number, lat: number): EN => proj4('EPSG:4326', UTM31, [lon, lat]) as EN;
export const utmToLonLat = (e: number, n: number): LonLat => proj4(UTM31, 'EPSG:4326', [e, n]) as LonLat;

/**
 * Convergència de meridians (graus): angle entre el nord de la graella (amunt a la
 * imatge) i el nord geogràfic. L'usem per girar la fletxa del nord.
 */
export function gridConvergenceDeg(lon: number, lat: number): number {
  return Math.atan(Math.tan((lon - CENTRAL_MERIDIAN) * DEG) * Math.sin(lat * DEG)) / DEG;
}

/** Metres de terreny per píxel CSS d'un mapa Leaflet (Web Mercator) a una latitud i zoom. */
export function groundMetersPerCssPixel(zoom: number, lat: number): number {
  return (40075016.68557849 / (256 * 2 ** zoom)) * Math.cos(lat * DEG);
}

/** Distància entre dos punts del plànol (ja en metres). */
export function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
