// Diari de seguretat dels canvis. IndexedDB és asíncron i el navegador no garanteix acabar una escriptura iniciada
// just en tancar o recarregar la pàgina; localStorage és síncron i sí que s'acaba. Per això cada canvi s'hi copia a
// l'instant, i només s'esborra la còpia quan IndexedDB confirma l'escriptura. En obrir un plànol, si hi ha una còpia
// més nova que el que hi ha a la base de dades, es recupera.
import type { PlanElement } from './db';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const key = (id: string) => `draft:${id}`;
const KINDS = new Set(['rect', 'circle', 'line', 'area']);
/** límit per no omplir el disc amb un diari corrupte */
const MAX_ELEMENTS = 5000;

const safeStore = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Un element llegit del disc: no ens refiem de la forma que té. */
export function isPlanElement(v: unknown): v is PlanElement {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  if (typeof e.id !== 'string' || typeof e.item !== 'string' || typeof e.label !== 'string' || !KINDS.has(e.kind as string)) return false;
  if (![e.x, e.y, e.w, e.h, e.rot].every(fin)) return false;
  if (e.points !== undefined && !(Array.isArray(e.points) && e.points.length <= 20000 && e.points.every(fin))) return false;
  if (e.color !== undefined && typeof e.color !== 'string') return false;
  if (e.group !== undefined && !(typeof e.group === 'string' && e.group.length > 0 && e.group.length <= 64)) return false;
  return true;
}

export function writeDraft(id: string, elements: PlanElement[], t = Date.now(), store: Store | null = safeStore()): void {
  try {
    store?.setItem(key(id), JSON.stringify({ t, elements }));
  } catch {
    /* sense espai o bloquejat: queda el desat normal */
  }
}

/** Esborra el diari només si no n'hi ha un de més nou que el que s'acaba de desar (t = hora d'aquell desat). */
export function clearDraft(id: string, savedAt: number, store: Store | null = safeStore()): void {
  try {
    const v = JSON.parse(store?.getItem(key(id)) ?? 'null');
    if (!v || typeof v.t !== 'number' || v.t <= savedAt) store?.removeItem(key(id));
  } catch {
    try {
      store?.removeItem(key(id)); // diari il·legible: fora
    } catch {
      /* res */
    }
  }
}

/** Els elements del diari si són més nous que `savedAt` i vàlids; si no, null. */
export function readDraft(id: string, savedAt: number, store: Store | null = safeStore()): PlanElement[] | null {
  try {
    const v = JSON.parse(store?.getItem(key(id)) ?? 'null');
    if (!v || typeof v.t !== 'number' || v.t <= savedAt || !Array.isArray(v.elements) || v.elements.length > MAX_ELEMENTS) return null;
    return v.elements.every(isPlanElement) ? (v.elements as PlanElement[]) : null;
  } catch {
    return null;
  }
}
