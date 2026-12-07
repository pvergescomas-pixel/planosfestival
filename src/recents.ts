// Els últims elements triats, perquè repetir-los al camp sigui un sol toc.
const KEY = 'recents';
const MAX = 8;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const safeStore = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // accés bloquejat (mode privat, etc.)
  }
};

/** Llegeix els recents; ignora tot el que no sigui un id vàlid del catàleg (les dades del disc no es fien). */
export function loadRecents(isValid: (id: string) => boolean, store: Store | null = safeStore()): string[] {
  try {
    const v: unknown = JSON.parse(store?.getItem(KEY) ?? '[]');
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((x): x is string => typeof x === 'string' && isValid(x)))].slice(0, MAX);
  } catch {
    return [];
  }
}

/** Posa `id` el primer (sense duplicats) i desa. Retorna la llista nova. */
export function pushRecent(id: string, isValid: (id: string) => boolean, store: Store | null = safeStore()): string[] {
  const next = [id, ...loadRecents(isValid, store).filter((x) => x !== id)].slice(0, MAX);
  try {
    store?.setItem(KEY, JSON.stringify(next));
  } catch {
    /* sense espai o bloquejat: no passa res */
  }
  return next;
}
