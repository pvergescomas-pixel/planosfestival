import type { PlanElement } from '../storage/db';

/** Mides de paper en mm, apaïsat (ample × alt). */
export const PAPERS = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
} as const;
export type PaperId = keyof typeof PAPERS;
export type Orient = 'auto' | 'landscape' | 'portrait';

/** Escales "rodones" (1:N) que es poden escriure a la capçalera. */
export const SCALES = [50, 100, 150, 200, 250, 300, 400, 500, 600, 750, 800, 1000, 1200, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000];

/** Longituds "rodones" per a la barra d'escala (metres). */
export const BAR_LENGTHS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Zona del plànol en metres reals (mateix sistema que els elements). */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** La menor escala rodona 1:N amb N ≥ min (l'última si no n'hi ha cap). */
export function niceScale(min: number): number {
  return SCALES.find((n) => n >= min - 1e-9) ?? SCALES[SCALES.length - 1];
}

/** Caixa que envolta tots els elements (comptant girs, cercles i línies); null si no n'hi ha. */
export function elementsBounds(elems: PlanElement[]): Region | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const e of elems) {
    if (e.kind === 'line' || e.kind === 'area') {
      const p = e.points ?? [];
      for (let i = 0; i + 1 < p.length; i += 2) add(p[i], p[i + 1]);
    } else if (e.kind === 'circle') {
      // el·lipse girada: la seva caixa és ≤ la del seu rectangle girat; n'hi ha prou amb aquesta
      const r = Math.max(e.w, e.h) / 2;
      add(e.x - r, e.y - r);
      add(e.x + r, e.y + r);
    } else {
      const a = (e.rot * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (const [dx, dy] of [
        [-e.w / 2, -e.h / 2],
        [e.w / 2, -e.h / 2],
        [e.w / 2, e.h / 2],
        [-e.w / 2, e.h / 2],
      ]) {
        add(e.x + dx * c - dy * s, e.y + dx * s + dy * c);
      }
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Marge al voltant de la zona (≥ 6 m i ≥ 12 %), sense sortir de la imatge de W × H metres. */
export function padRegion(r: Region, W: number, H: number): Region {
  const m = Math.max(6, 0.12 * Math.max(r.w, r.h));
  const x0 = Math.max(0, r.x - m);
  const y0 = Math.max(0, r.y - m);
  const x1 = Math.min(W, r.x + r.w + m);
  const y1 = Math.min(H, r.y + r.h + m);
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

export interface SheetLayout {
  /** mida del full en mm */
  pageW: number;
  pageH: number;
  landscape: boolean;
  margin: number;
  header: Rect;
  /** espai disponible per al mapa */
  mapArea: Rect;
  /** on va el plànol (≤ mapArea, centrat) */
  plan: Rect;
  legend: Rect | null;
  legendCols: number;
  legendRowH: number;
  legendTitleH: number;
  footer: Rect;
  /** denominador de l'escala: 1:scale al paper */
  scale: number;
  /** mm de paper per cada metre real */
  mmPerM: number;
}

const GAP = 4;

interface Dims {
  margin: number;
  headerH: number;
  footerH: number;
  colW: number;
  rowMin: number;
  rowMax: number;
  titleH: number;
}

const dimsOf = (p: PaperId): Dims =>
  p === 'A3'
    ? { margin: 10, headerH: 20, footerH: 7, colW: 76, rowMin: 5.4, rowMax: 7.5, titleH: 10 }
    : { margin: 8, headerH: 16, footerH: 6, colW: 62, rowMin: 4.6, rowMax: 6, titleH: 8.5 };

function layoutFor(paper: PaperId, landscape: boolean, region: Region, legendRows: number): SheetLayout {
  const P = PAPERS[paper];
  const d = dimsOf(paper);
  const pageW = landscape ? P.w : P.h;
  const pageH = landscape ? P.h : P.w;
  const M = d.margin;
  const header: Rect = { x: M, y: M, w: pageW - 2 * M, h: d.headerH };
  const footer: Rect = { x: M, y: pageH - M - d.footerH, w: pageW - 2 * M, h: d.footerH };
  const top = header.y + header.h + GAP;
  const bottom = footer.y - GAP;
  const bodyH = bottom - top;

  let legend: Rect | null = null;
  let cols = 1;
  let rowH = d.rowMax;
  let mapArea: Rect;

  if (legendRows === 0) {
    mapArea = { x: M, y: top, w: pageW - 2 * M, h: bodyH };
  } else if (landscape) {
    // columna a la dreta; si no hi caben les files, més columnes
    const rowsH = bodyH - d.titleH;
    cols = Math.min(3, Math.max(1, Math.ceil((legendRows * d.rowMin) / rowsH)));
    const perCol = Math.ceil(legendRows / cols);
    rowH = Math.min(d.rowMax, rowsH / perCol);
    const lw = d.colW * cols;
    legend = { x: pageW - M - lw, y: top, w: lw, h: bodyH };
    mapArea = { x: M, y: top, w: legend.x - GAP - M, h: bodyH };
  } else {
    // franja a sota, en columnes
    cols = Math.max(1, Math.floor((pageW - 2 * M) / d.colW));
    const perCol = Math.ceil(legendRows / cols);
    rowH = d.rowMin + (d.rowMax - d.rowMin) * 0.4;
    const lh = d.titleH + perCol * rowH;
    legend = { x: M, y: bottom - lh, w: pageW - 2 * M, h: lh };
    mapArea = { x: M, y: top, w: pageW - 2 * M, h: legend.y - GAP - top };
  }

  const need = Math.max((region.w * 1000) / mapArea.w, (region.h * 1000) / mapArea.h);
  const scale = niceScale(need);
  const mmPerM = 1000 / scale;
  const pw = region.w * mmPerM;
  const ph = region.h * mmPerM;
  // centrat en horitzontal i enganxat a dalt, sota el títol (el sobrant queda a sota)
  const plan: Rect = { x: mapArea.x + (mapArea.w - pw) / 2, y: mapArea.y, w: pw, h: ph };

  return { pageW, pageH, landscape, margin: M, header, mapArea, plan, legend, legendCols: cols, legendRowH: rowH, legendTitleH: d.titleH, footer, scale, mmPerM };
}

/**
 * Col·loca el plànol en un full. Amb orientació automàtica tria la que permet una escala més gran.
 * L'escala és sempre «rodona» (1:500, 1:750…) i honesta: imprimint al 100 % és la real.
 */
export function computeLayout(opts: { paper: PaperId; orient: Orient; region: Region; legendRows: number }): SheetLayout {
  const { paper, orient, region, legendRows } = opts;
  const land = layoutFor(paper, true, region, legendRows);
  const port = layoutFor(paper, false, region, legendRows);
  if (orient === 'landscape') return land;
  if (orient === 'portrait') return port;
  // empat → apaïsat; si no, la que dóna més mm per metre (plànol més gran)
  return port.mmPerM > land.mmPerM + 1e-9 ? port : land;
}

/** Barra d'escala: la mida rodona més gran que no passi de `maxMm` mm de paper. */
export function barMeters(mmPerM: number, maxMm: number): number {
  let best = BAR_LENGTHS[0];
  for (const b of BAR_LENGTHS) if (b * mmPerM <= maxMm) best = b;
  return best;
}

/** Píxels del full per mm, a una resolució en punts per polzada. */
export const pxPerMm = (dpi: number) => dpi / 25.4;
