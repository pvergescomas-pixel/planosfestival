import type { PlanElement } from '../storage/db';

/** Opcions de «duplica en fila». Tot en metres i graus; la fila d'origen i l'element original compten. */
export interface RowOpts {
  /** elements per fila, l'original inclòs (≥ 1) */
  perRow: number;
  /** nombre de files, la de l'original inclosa (≥ 1) */
  rows: number;
  /** espai lliure entre elements consecutius d'una fila (entre vores, no entre centres) */
  gap: number;
  /** espai lliure entre files */
  rowGap: number;
  /** direcció de la fila, graus en sentit horari des de l'est: 0 = →, 90 = ↓ */
  angle: number;
}

export const MAX_PER_ROW = 200;
export const MAX_ROWS = 100;
/** Tope d'elements nous per operació: cada element té símbol i nom a pantalla i una tauleta no ho aguantaria. */
export const MAX_NEW_ELEMENTS = 400;

export const DEFAULT_ROW: RowOpts = { perRow: 5, rows: 1, gap: 0.2, rowGap: 0.5, angle: 0 };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Enters dins l'interval; el que no és un nombre queda al mínim. */
export const clampInt = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);

/** Interval que ocupa un element quan es projecta sobre el vector unitari (ux, uy). */
function spanOn(el: PlanElement, ux: number, uy: number): [number, number] {
  if (el.kind === 'line' || el.kind === 'area') {
    const p = el.points ?? [];
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const t = p[i] * ux + p[i + 1] * uy;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    if (lo === Infinity) {
      const c = el.x * ux + el.y * uy;
      return [c, c];
    }
    return [lo, hi];
  }
  // rectangle o el·lipse girats: es projecten els seus dos eixos
  const c = el.x * ux + el.y * uy;
  const a = el.w / 2;
  const b = el.h / 2;
  const co = Math.cos(rad(el.rot));
  const si = Math.sin(rad(el.rot));
  const p1 = ux * co + uy * si; // component sobre l'eix de l'ample
  const p2 = -ux * si + uy * co; // component sobre l'eix del fons
  const half = el.kind === 'circle' ? Math.hypot(a * p1, b * p2) : a * Math.abs(p1) + b * Math.abs(p2);
  return [c - half, c + half];
}

/** Llargada que ocupa el conjunt en una direcció (graus en sentit horari des de l'est). */
export function extentAlong(els: PlanElement[], angleDeg: number): number {
  const ux = Math.cos(rad(angleDeg));
  const uy = Math.sin(rad(angleDeg));
  let lo = Infinity;
  let hi = -Infinity;
  for (const e of els) {
    const [a, b] = spanOn(e, ux, uy);
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  }
  return lo === Infinity ? 0 : hi - lo;
}

/** Distància entre un element i el següent (de centre a centre) dins la fila i entre files. */
export function rowSteps(els: PlanElement[], o: RowOpts): { along: number; across: number } {
  return {
    along: extentAlong(els, o.angle) + Math.max(0, o.gap),
    across: extentAlong(els, o.angle + 90) + Math.max(0, o.rowGap),
  };
}

/** Quantes còpies noves crearia (l'original no compta). */
export function rowCopyCount(srcCount: number, o: RowOpts): number {
  return srcCount * (Math.max(1, o.perRow) * Math.max(1, o.rows) - 1);
}

/** Es pot fer? Cal alguna còpia i no passar-se del tope. */
export function rowOk(srcCount: number, o: RowOpts): boolean {
  const n = rowCopyCount(srcCount, o);
  return n > 0 && n <= MAX_NEW_ELEMENTS;
}

/** Desplaçament de cada còpia (fila a fila, sense l'original). */
export function rowOffsets(els: PlanElement[], o: RowOpts): { dx: number; dy: number }[] {
  const { along, across } = rowSteps(els, o);
  const ux = Math.cos(rad(o.angle));
  const uy = Math.sin(rad(o.angle));
  // les files segueixen el gir en sentit horari: amb la fila cap a l'est, les files noves van cap al sud
  const vx = -uy;
  const vy = ux;
  const out: { dx: number; dy: number }[] = [];
  for (let j = 0; j < Math.max(1, o.rows); j++) {
    for (let i = 0; i < Math.max(1, o.perRow); i++) {
      if (i === 0 && j === 0) continue;
      out.push({ dx: r3(i * along * ux + j * across * vx), dy: r3(i * along * uy + j * across * vy) });
    }
  }
  return out;
}

export interface RowBuild {
  copies: PlanElement[];
  /** si cal ajuntar-ho tot en un grup nou: l'id que també han de rebre els originals */
  groupId?: string;
}

/**
 * Còpies de la selecció repetides en fila (o en graella). Només es desplacen, no canvien de mida ni de gir.
 *  - Un grup sencer dins la selecció es copia com a grup nou per a cada còpia (com «Duplica»).
 *  - Un element que només és una part d'un grup (aïllat) fa que les còpies s'hi afegeixin.
 *  - Sense cap grup i amb `groupAll`, originals i còpies formen un sol grup nou: la fila es mou sencera.
 */
export function buildRow(
  src: PlanElement[],
  o: RowOpts,
  newId: () => string,
  opts: { groupAll?: boolean; isWholeGroup?: (g: string) => boolean } = {},
): RowBuild {
  const whole = opts.isWholeGroup ?? (() => true);
  const anyGroup = src.some((e) => e.group);
  const groupId = opts.groupAll && !anyGroup && src.length + rowCopyCount(src.length, o) > 1 ? newId() : undefined;
  const copies: PlanElement[] = [];
  for (const off of rowOffsets(src, o)) {
    const gmap = new Map<string, string>();
    for (const e of src) {
      const c: PlanElement = { ...e, id: newId(), points: e.points ? e.points.map((v, i) => r3(v + (i % 2 === 0 ? off.dx : off.dy))) : undefined };
      if (e.kind === 'rect' || e.kind === 'circle') {
        c.x = r3(e.x + off.dx);
        c.y = r3(e.y + off.dy);
      }
      if (e.group && whole(e.group)) {
        if (!gmap.has(e.group)) gmap.set(e.group, newId());
        c.group = gmap.get(e.group);
      } else if (groupId) {
        c.group = groupId;
      }
      copies.push(c);
    }
  }
  return { copies, groupId };
}
