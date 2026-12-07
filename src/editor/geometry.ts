import type { PlanElement } from '../storage/db';

export type Pt = { x: number; y: number };

/** Arrodoneix a un múltiple de `step` (i evita el -0). */
export function snapTo(v: number, step: number): number {
  const r = Math.round(v / step) * step;
  return Math.abs(r) < 1e-9 ? 0 : Math.round(r * 1e6) / 1e6;
}

/** Pas de l'imant segons el zoom (px/m): més zoom, més fi. */
export function snapStep(pxPerMeter: number): number {
  if (pxPerMeter >= 15) return 0.1;
  if (pxPerMeter >= 6) return 0.25;
  return 0.5;
}

export function polylineLength(pts: number[], closed = false): number {
  let len = 0;
  const n = pts.length / 2;
  for (let i = 0; i + 1 < n; i++) len += Math.hypot(pts[2 * i + 2] - pts[2 * i], pts[2 * i + 3] - pts[2 * i + 1]);
  if (closed && n > 2) len += Math.hypot(pts[0] - pts[2 * n - 2], pts[1] - pts[2 * n - 1]);
  return len;
}

/** Àrea d'un polígon (fórmula de Gauss), sempre positiva. */
export function polygonArea(pts: number[]): number {
  const n = pts.length / 2;
  let a = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
  }
  return Math.abs(a) / 2;
}

export function polygonCentroid(pts: number[]): Pt {
  const n = pts.length / 2;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const f = pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
    a += f;
    cx += (pts[2 * i] + pts[2 * j]) * f;
    cy += (pts[2 * i + 1] + pts[2 * j + 1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    // degenerat (recta o punt): mitjana simple
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += pts[2 * i];
      sy += pts[2 * i + 1];
    }
    return { x: sx / (n || 1), y: sy / (n || 1) };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function distToSegment(p: Pt, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2));
  return Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy));
}

export function distToPolyline(p: Pt, pts: number[], closed = false): number {
  const n = pts.length / 2;
  if (n === 0) return Infinity;
  if (n === 1) return Math.hypot(p.x - pts[0], p.y - pts[1]);
  let best = Infinity;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    best = Math.min(best, distToSegment(p, pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1]));
  }
  return best;
}

export function pointInPolygon(p: Pt, pts: number[]): boolean {
  const n = pts.length / 2;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i];
    const yi = pts[2 * i + 1];
    const xj = pts[2 * j];
    const yj = pts[2 * j + 1];
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Passa un punt del món al sistema local d'un element girat `rotDeg` (horari) al voltant de (cx, cy). */
export function toLocal(p: Pt, cx: number, cy: number, rotDeg: number): Pt {
  const r = (rotDeg * Math.PI) / 180;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: dx * Math.cos(r) + dy * Math.sin(r), y: -dx * Math.sin(r) + dy * Math.cos(r) };
}

/** Un toc "encerta" l'element? `tol` és la tolerància en metres (≈ gruix d'un dit al zoom actual). */
export function hitElement(el: PlanElement, p: Pt, tol: number): boolean {
  switch (el.kind) {
    case 'rect': {
      const l = toLocal(p, el.x, el.y, el.rot);
      return Math.abs(l.x) <= el.w / 2 + tol && Math.abs(l.y) <= el.h / 2 + tol;
    }
    case 'circle':
      return Math.hypot(p.x - el.x, p.y - el.y) <= el.w / 2 + tol;
    case 'line':
      return distToPolyline(p, el.points ?? [], false) <= tol;
    case 'area': {
      const pts = el.points ?? [];
      return pointInPolygon(p, pts) || distToPolyline(p, pts, true) <= tol;
    }
  }
}

/** Mínim de punts perquè una línia/àrea sigui vàlida. */
export const minPoints = (kind: 'line' | 'area') => (kind === 'line' ? 2 : 3);

export const normDeg = (d: number) => Math.round((((d % 360) + 360) % 360) * 10) / 10;
