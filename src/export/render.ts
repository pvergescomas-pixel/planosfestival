import Konva from 'konva';
import { getBaseImage, type PlanElement, type Project } from '../storage/db';
import type { Lang } from '../catalog';
import { createElements } from '../editor/elements';
import { gridStep } from '../editor/planView';
import { fmt, fmtDate, fmtLen, translate } from '../i18n';
import { buildLegend, type LegendRow } from './legend';
import {
  barMeters,
  computeLayout,
  elementsBounds,
  padRegion,
  pxPerMm,
  type Orient,
  type PaperId,
  type Rect,
  type Region,
  type SheetLayout,
} from './layout';
import type { ExportFormat } from './files';
import { makePdf } from './pdf';

const INK = '#1d1b19';
const MUTED = '#6b665e';
const ACCENT = '#e8590c';
const LINE = '#cfc8ba';
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
const FONT_SYM = 'system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/** Mida (px) del text dels elements a l'editor, i alçada que ha de tenir al paper (mm). */
const LABEL_PX = 12.5;
const LABEL_MM = 2.4;

export interface SheetOptions {
  project: Project;
  img: CanvasImageSource;
  elements: PlanElement[];
  paper: PaperId;
  orient: Orient;
  /** 'all' = tota la imatge capturada; 'fit' = ajustat als elements (amb marge) */
  area: 'all' | 'fit';
  grid: boolean;
  lang: Lang;
  dpi: number;
  /** data de l'exportació (només per a proves) */
  now?: number;
}

export interface Sheet {
  canvas: HTMLCanvasElement;
  layout: SheetLayout;
  region: Region;
}

export async function loadBaseImage(id: string): Promise<HTMLImageElement> {
  const blob = await getBaseImage(id);
  if (!blob) throw new Error('Falta la imatge del plànol');
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Dibuixa la zona del plànol amb el mateix motor que l'editor (mateixos colors, símbols i noms).
 * `pxPerM` són píxels de sortida per metre real. Les etiquetes tenen sempre ~2,4 mm d'alt al paper.
 */
export function renderPlan(o: {
  project: Project;
  img: CanvasImageSource;
  elements: PlanElement[];
  region: Region;
  pxPerM: number;
  dpi: number;
  grid: boolean;
}): HTMLCanvasElement {
  const { region, pxPerM } = o;
  const { base } = o.project;
  const W = base.w * base.pxSize;
  const H = base.h * base.pxSize;
  // L'editor dimensiona textos i símbols en «píxels de pantalla»: aquí la pantalla és virtual i
  // la multipliquem per k en dibuixar, de manera que la mida al paper no depèn de la resolució.
  const k = (LABEL_MM * pxPerMm(o.dpi)) / LABEL_PX;
  const sv = pxPerM / k;

  const stage = new Konva.Stage({ container: document.createElement('div'), width: region.w * sv, height: region.h * sv });
  try {
    stage.scale({ x: sv, y: sv });
    stage.position({ x: -region.x * sv, y: -region.y * sv });
    const baseLayer = new Konva.Layer({ listening: false });
    const gridLayer = new Konva.Layer({ listening: false, visible: o.grid });
    const elLayer = new Konva.Layer({ listening: false });
    const hLayer = new Konva.Layer({ listening: false, visible: false });
    stage.add(baseLayer, gridLayer, elLayer, hLayer);
    baseLayer.add(new Konva.Image({ image: o.img as CanvasImageSource & HTMLImageElement, x: 0, y: 0, width: W, height: H }));
    gridLayer.add(
      new Konva.Shape({
        stroke: 'rgba(255,255,255,0.75)',
        strokeWidth: 1,
        strokeScaleEnabled: false,
        listening: false,
        sceneFunc(ctx, shape) {
          const step = gridStep(sv);
          ctx.beginPath();
          for (let x = 0; x <= W + 1e-6; x += step) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
          }
          for (let y = 0; y <= H + 1e-6; y += step) {
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
          }
          ctx.strokeShape(shape);
        },
      }),
    );
    const api = createElements(
      { stage, elLayer, hLayer, snapOn: () => false, newId: () => 'export' },
      { onSelect() {}, onCommit() {}, onDraw() {} },
    );
    api.setElements(o.elements);
    api.onScaleChange();
    return stage.toCanvas({ pixelRatio: k }) as HTMLCanvasElement;
  } finally {
    stage.destroy();
  }
}

// ---------------------------------------------------------------- dibuix del full

function rrect(c: CanvasRenderingContext2D, r: Rect, rad: number) {
  c.beginPath();
  c.moveTo(r.x + rad, r.y);
  c.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  c.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  c.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  c.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  c.closePath();
}

/** Text amb punts suspensius si no hi cap en `maxW`. */
function fitText(c: CanvasRenderingContext2D, s: string, maxW: number): string {
  if (c.measureText(s).width <= maxW) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (c.measureText(s.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + '…';
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function darken(hex: string, f = 0.62): string {
  const n = parseInt(hex.slice(1), 16);
  const v = (x: number) => Math.round(x * f);
  return `rgb(${v((n >> 16) & 255)},${v((n >> 8) & 255)},${v(n & 255)})`;
}

function drawSwatch(c: CanvasRenderingContext2D, r: LegendRow, cx: number, cy: number, w: number, h: number) {
  const color = /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#868e96';
  c.save();
  c.lineWidth = 0.35;
  if (r.kind === 'line') {
    c.strokeStyle = color;
    c.lineWidth = Math.max(0.5, Math.min(1.1, (r.line?.width ?? 3) * 0.2));
    c.lineCap = 'round';
    if (r.line?.dash) c.setLineDash(r.line.dash.map((d) => d * 0.13));
    c.beginPath();
    c.moveTo(cx - w / 2, cy);
    c.lineTo(cx + w / 2, cy);
    c.stroke();
  } else if (r.kind === 'area') {
    c.fillStyle = rgba(color, 0.18);
    c.strokeStyle = color;
    c.setLineDash([1.2, 0.7]);
    c.lineWidth = 0.5;
    c.fillRect(cx - w / 2, cy - h / 2, w, h);
    c.strokeRect(cx - w / 2, cy - h / 2, w, h);
  } else if (r.kind === 'circle') {
    c.fillStyle = rgba(color, 0.82);
    c.strokeStyle = darken(color);
    c.beginPath();
    c.ellipse(cx, cy, h / 2, h / 2, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  } else {
    c.fillStyle = rgba(color, 0.82);
    c.strokeStyle = darken(color);
    c.fillRect(cx - w / 2, cy - h / 2, w, h);
    c.strokeRect(cx - w / 2, cy - h / 2, w, h);
  }
  c.restore();
}

function qtyText(r: LegendRow): string {
  if (r.length > 0) return `${fmtLen(r.length)}${r.count > 1 ? ` (${r.count})` : ''}`;
  if (r.area > 0) return `${fmt(r.area, 0)} m²${r.count > 1 ? ` (${r.count})` : ''}`;
  return `× ${r.count}`;
}

function drawNorth(c: CanvasRenderingContext2D, x: number, y: number, size: number, convergenceDeg: number) {
  // mateixa fletxa que l'editor; la imatge està en UTM, així que es gira pel «nord de quadrícula»
  c.save();
  c.fillStyle = 'rgba(255,255,255,0.88)';
  rrect(c, { x, y, w: size * 0.8, h: size * 1.18 }, size * 0.12);
  c.fill();
  c.translate(x + size * 0.4, y + size * 0.62);
  c.rotate((-convergenceDeg * Math.PI) / 180);
  const k = size / 56;
  c.scale(k, k);
  c.translate(-20, -28);
  c.lineJoin = 'round';
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.fillStyle = '#fff';
  const arrow = new Path2D('M20 2 L33 40 L20 32 L7 40 Z');
  c.fill(arrow);
  c.stroke(arrow);
  c.fillStyle = INK;
  c.fill(new Path2D('M20 2 L20 32 L7 40 Z'));
  c.font = `700 15px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillText('N', 20, 55);
  c.restore();
}

function drawScaleBar(c: CanvasRenderingContext2D, plan: Rect, mmPerM: number) {
  const meters = barMeters(mmPerM, Math.min(plan.w * 0.34, 90));
  const len = meters * mmPerM;
  const pad = 2.4;
  const bh = 1.7;
  const box: Rect = { x: plan.x + 3, y: plan.y + plan.h - 3 - (bh + 6.6 + pad), w: len + pad * 2 + 7, h: bh + 6.6 + pad };
  c.save();
  c.fillStyle = 'rgba(255,255,255,0.9)';
  rrect(c, box, 1.2);
  c.fill();
  const x0 = box.x + pad;
  const y0 = box.y + pad + 3.3;
  c.fillStyle = INK;
  c.fillRect(x0, y0, len / 2, bh);
  c.fillStyle = '#fff';
  c.fillRect(x0 + len / 2, y0, len / 2, bh);
  c.strokeStyle = INK;
  c.lineWidth = 0.3;
  c.strokeRect(x0, y0, len, bh);
  c.fillStyle = INK;
  c.font = `600 2.6px ${FONT}`;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'center';
  c.fillText('0', x0, y0 - 0.9);
  c.fillText(fmt(meters / 2, 1), x0 + len / 2, y0 - 0.9);
  c.textAlign = 'left';
  c.fillText(`${fmt(meters, 0)} m`, x0 + len + 0.8, y0 - 0.9);
  c.restore();
}

function drawLegend(c: CanvasRenderingContext2D, L: SheetLayout, rows: LegendRow[]) {
  const box = L.legend;
  if (!box || rows.length === 0) return;
  c.save();
  c.fillStyle = '#faf8f4';
  c.strokeStyle = LINE;
  c.lineWidth = 0.3;
  rrect(c, box, 1.6);
  c.fill();
  c.stroke();
  c.fillStyle = INK;
  c.font = `700 ${L.legendTitleH * 0.5}px ${FONT}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillText(translate('legend'), box.x + 4, box.y + L.legendTitleH * 0.55);
  c.fillStyle = ACCENT;
  c.fillRect(box.x + 4, box.y + L.legendTitleH * 0.88, 9, 0.6);

  const cols = L.legendCols;
  const perCol = Math.ceil(rows.length / cols);
  const colW = box.w / cols;
  const rh = L.legendRowH;
  const fs = Math.min(3.4, rh * 0.56);
  rows.forEach((r, i) => {
    const col = Math.floor(i / perCol);
    const row = i % perCol;
    const x = box.x + col * colW;
    const y = box.y + L.legendTitleH + row * rh + rh / 2;
    drawSwatch(c, r, x + 7.2, y, 7, Math.min(4, rh * 0.62));
    let tx = x + 12.2;
    if (r.symbol) {
      c.font = `${rh * 0.6}px ${FONT_SYM}`;
      c.fillStyle = INK;
      c.textAlign = 'center';
      c.fillText(r.symbol, tx + rh * 0.3, y + 0.15);
      tx += rh * 0.85;
    }
    c.textAlign = 'right';
    c.font = `600 ${fs}px ${FONT}`;
    const q = qtyText(r);
    const qw = c.measureText(q).width;
    c.fillStyle = INK;
    c.fillText(q, x + colW - 3.5, y);
    c.textAlign = 'left';
    c.font = `500 ${fs}px ${FONT}`;
    c.fillText(fitText(c, r.name, x + colW - 3.5 - qw - 2 - tx), tx, y);
  });
  c.restore();
}

/** Composa el full complet (capçalera, plànol a escala, escala gràfica, nord, llegenda i peu). */
export function renderSheet(o: SheetOptions): Sheet {
  const { project, elements } = o;
  const { base } = project;
  const W = base.w * base.pxSize;
  const H = base.h * base.pxSize;
  const bounds = elementsBounds(elements);
  const region: Region = o.area === 'fit' && bounds ? padRegion(bounds, W, H) : { x: 0, y: 0, w: W, h: H };
  const legend = buildLegend(elements, o.lang);
  const L = computeLayout({ paper: o.paper, orient: o.orient, region, legendRows: legend.length });
  const px = pxPerMm(o.dpi);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(L.pageW * px);
  canvas.height = Math.round(L.pageH * px);
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas no disponible');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(px, px); // a partir d'aquí tot són mil·límetres de paper
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';

  // plànol
  const planCanvas = renderPlan({ project, img: o.img, elements, region, pxPerM: L.mmPerM * px, dpi: o.dpi, grid: o.grid });
  c.save();
  c.drawImage(planCanvas, L.plan.x, L.plan.y, L.plan.w, L.plan.h);
  c.restore();
  c.strokeStyle = INK;
  c.lineWidth = 0.35;
  c.strokeRect(L.plan.x, L.plan.y, L.plan.w, L.plan.h);
  drawScaleBar(c, L.plan, L.mmPerM);
  drawNorth(c, L.plan.x + L.plan.w - 3 - 12, L.plan.y + 3, 12, base.convergenceDeg);

  // capçalera
  const h = L.header;
  const big = o.paper === 'A3' ? 9 : 7;
  c.fillStyle = ACCENT;
  c.fillRect(h.x, h.y, 1.8, h.h);
  const rightW = o.paper === 'A3' ? 70 : 56;
  c.fillStyle = INK;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  c.font = `800 ${big}px ${FONT}`;
  c.fillText(fitText(c, project.name || translate('untitled'), h.w - rightW - 6), h.x + 5, h.y + big * 0.95);
  const place = project.place?.label?.split(',').slice(0, 3).join(',') ?? '';
  c.fillStyle = MUTED;
  c.font = `500 ${big * 0.42}px ${FONT}`;
  c.fillText(fitText(c, place, h.w - rightW - 6), h.x + 5, h.y + h.h - 1.2);
  c.textAlign = 'right';
  c.fillStyle = INK;
  c.font = `800 ${big * 0.7}px ${FONT}`;
  c.fillText(translate('exScale', { n: L.scale }), h.x + h.w, h.y + big * 0.8);
  c.fillStyle = MUTED;
  c.font = `500 ${big * 0.36}px ${FONT}`;
  c.fillText(translate('exScaleNote', { paper: o.paper }), h.x + h.w, h.y + h.h - 1.2);

  drawLegend(c, L, legend);

  // peu
  const f = L.footer;
  c.fillStyle = MUTED;
  c.font = `500 2.5px ${FONT}`;
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillText(`${translate('appName')} · ${translate('exDate', { date: fmtDate(o.now ?? Date.now()) })}`, f.x, f.y + f.h / 2);
  c.textAlign = 'right';
  c.fillText(fitText(c, `${base.attribution} · ${translate('cmPerPx', { n: fmt(base.pxSize * 100, 0) })}`, f.w * 0.7), f.x + f.w, f.y + f.h / 2);
  c.strokeStyle = LINE;
  c.lineWidth = 0.25;
  c.beginPath();
  c.moveTo(f.x, f.y);
  c.lineTo(f.x + f.w, f.y);
  c.stroke();

  return { canvas, layout: L, region };
}

// ---------------------------------------------------------------- fitxers

const toBlob = (cv: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('No s’ha pogut codificar la imatge'))), type, q));

export async function sheetToBlob(sheet: Sheet, format: ExportFormat, title: string): Promise<Blob> {
  if (format === 'png') return toBlob(sheet.canvas, 'image/png');
  const jpeg = new Uint8Array(await (await toBlob(sheet.canvas, 'image/jpeg', 0.93)).arrayBuffer());
  const pdf = makePdf({
    jpeg,
    imgW: sheet.canvas.width,
    imgH: sheet.canvas.height,
    pageWmm: sheet.layout.pageW,
    pageHmm: sheet.layout.pageH,
    title,
  });
  return new Blob([pdf as BlobPart], { type: 'application/pdf' });
}
