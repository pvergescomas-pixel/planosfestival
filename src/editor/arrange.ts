import type { PlanElement } from '../storage/db';
import { pointInPolygon } from './geometry';

/** Caixa que envolta alguna cosa, en metres del plànol. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Caixa alineada amb els eixos d'un element (comptant el gir). */
export function bboxOf(el: PlanElement): Box {
  if (el.kind === 'line' || el.kind === 'area') {
    const p = el.points ?? [];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      x0 = Math.min(x0, p[i]);
      x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]);
      y1 = Math.max(y1, p[i + 1]);
    }
    return x0 === Infinity ? { x0: el.x, y0: el.y, x1: el.x, y1: el.y } : { x0, y0, x1, y1 };
  }
  const a = el.w / 2;
  const b = el.h / 2;
  const c = Math.cos(rad(el.rot));
  const s = Math.sin(rad(el.rot));
  // rectangle girat: |a·cos|+|b·sin|; el·lipse girada: √((a·cos)²+(b·sin)²)
  const hw = el.kind === 'circle' ? Math.hypot(a * c, b * s) : Math.abs(a * c) + Math.abs(b * s);
  const hh = el.kind === 'circle' ? Math.hypot(a * s, b * c) : Math.abs(a * s) + Math.abs(b * c);
  return { x0: el.x - hw, y0: el.y - hh, x1: el.x + hw, y1: el.y + hh };
}

export const unionBox = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

const boxesOverlap = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
const inBox = (x: number, y: number, r: Box) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

/** El segment (ax,ay)-(bx,by) toca el rectangle `r`? (Liang–Barsky) */
export function segmentTouchesBox(ax: number, ay: number, bx: number, by: number, r: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, ax - r.x0) && clip(dx, r.x1 - ax) && clip(-dy, ay - r.y0) && clip(dy, r.y1 - ay);
}

/**
 * Un recuadre de selecció «toca» l'element? Per als objectes val la seva caixa; per a una vall o un cable,
 * que ocupen molt de mapa però són fins, cal que el recuadre en travessi algun tram (no n'hi ha prou amb
 * la caixa); una zona també es selecciona si el recuadre cau del tot a dins.
 */
export function intersectsBox(el: PlanElement, r: Box): boolean {
  if (el.kind === 'rect' || el.kind === 'circle') return boxesOverlap(bboxOf(el), r);
  const p = el.points ?? [];
  const n = p.length / 2;
  if (n === 0) return false;
  for (let i = 0; i < n; i++) if (inBox(p[2 * i], p[2 * i + 1], r)) return true;
  const last = el.kind === 'area' ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    if (segmentTouchesBox(p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1], r)) return true;
  }
  return el.kind === 'area' && n >= 3 && pointInPolygon({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }, p);
}

// ---------------------------------------------------------------- alinear i repartir

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vmiddle' | 'bottom';
export type DistributeAxis = 'h' | 'v';
export type Delta = { dx: number; dy: number };

interface Unit {
  ids: string[];
  box: Box;
}

/**
 * Un grup compta com una sola peça: si alinéssim cada membre per separat, es desfaria la seva disposició.
 * Els elements sense grup són peces d'un sol element.
 */
export function unitsOf(els: PlanElement[]): Unit[] {
  const byGroup = new Map<string, Unit>();
  const out: Unit[] = [];
  for (const e of els) {
    const b = bboxOf(e);
    if (!e.group) {
      out.push({ ids: [e.id], box: b });
      continue;
    }
    const u = byGroup.get(e.group);
    if (u) {
      u.ids.push(e.id);
      u.box = unionBox(u.box, b);
    } else {
      const nu = { ids: [e.id], box: b };
      byGroup.set(e.group, nu);
      out.push(nu);
    }
  }
  return out;
}

function spread(units: Unit[], delta: (u: Unit) => Delta): Map<string, Delta> {
  const m = new Map<string, Delta>();
  for (const u of units) {
    const d = delta(u);
    const dd = { dx: r3(d.dx), dy: r3(d.dy) };
    for (const id of u.ids) m.set(id, dd);
  }
  return m;
}

/** Desplaçament de cada element perquè quedin alineats (per la vora o pel centre de la seva caixa). */
export function alignDeltas(els: PlanElement[], op: AlignOp): Map<string, Delta> {
  const units = unitsOf(els);
  if (units.length < 2) return new Map();
  const all = units.map((u) => u.box).reduce(unionBox);
  const cx = (b: Box) => (b.x0 + b.x1) / 2;
  const cy = (b: Box) => (b.y0 + b.y1) / 2;
  const target = (): number => {
    switch (op) {
      case 'left':
        return all.x0;
      case 'right':
        return all.x1;
      case 'top':
        return all.y0;
      case 'bottom':
        return all.y1;
      case 'hcenter':
        return cx(all);
      default:
        return cy(all);
    }
  };
  const t = target();
  return spread(units, (u) => {
    switch (op) {
      case 'left':
        return { dx: t - u.box.x0, dy: 0 };
      case 'right':
        return { dx: t - u.box.x1, dy: 0 };
      case 'hcenter':
        return { dx: t - cx(u.box), dy: 0 };
      case 'top':
        return { dx: 0, dy: t - u.box.y0 };
      case 'bottom':
        return { dx: 0, dy: t - u.box.y1 };
      default:
        return { dx: 0, dy: t - cy(u.box) };
    }
  });
}

/**
 * Reparteix amb el mateix buit entre peces: la primera i l'última no es mouen. Cal ≥ 3 peces.
 * (Buit = distància entre vores, no entre centres: així una escena gran i un WC petit no es toquen.)
 */
export function distributeDeltas(els: PlanElement[], axis: DistributeAxis): Map<string, Delta> {
  const units = unitsOf(els);
  if (units.length < 3) return new Map();
  const lo = (b: Box) => (axis === 'h' ? b.x0 : b.y0);
  const hi = (b: Box) => (axis === 'h' ? b.x1 : b.y1);
  const sorted = [...units].sort((a, b) => lo(a.box) + hi(a.box) - (lo(b.box) + hi(b.box)));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = hi(last.box) - lo(first.box);
  const used = sorted.reduce((s, u) => s + (hi(u.box) - lo(u.box)), 0);
  const gap = (span - used) / (sorted.length - 1);
  const place = new Map<Unit, number>();
  let cursor = lo(first.box);
  for (const u of sorted) {
    place.set(u, cursor - lo(u.box));
    cursor += hi(u.box) - lo(u.box) + gap;
  }
  return spread(units, (u) => (axis === 'h' ? { dx: place.get(u) ?? 0, dy: 0 } : { dx: 0, dy: place.get(u) ?? 0 }));
}

/** Els ids dels elements que formen el mateix grup que `id` (o només `id` si no en té). */
export function groupMates(els: PlanElement[], id: string): string[] {
  const e = els.find((x) => x.id === id);
  if (!e) return [];
  return e.group ? els.filter((x) => x.group === e.group).map((x) => x.id) : [id];
}
