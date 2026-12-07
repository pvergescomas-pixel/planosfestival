import { CATALOG, CATALOG_BY_ID, type Lang } from '../catalog';
import { polygonArea, polylineLength } from '../editor/geometry';
import type { ElementKind, PlanElement } from '../storage/db';

export interface LegendRow {
  key: string;
  name: string;
  symbol: string;
  color: string;
  kind: ElementKind;
  /** línies: gruix i guionet del catàleg */
  line?: { width: number; dash?: number[] };
  order: number;
  count: number;
  /** metres totals (només línies) */
  length: number;
  /** m² totals (només àrees) */
  area: number;
}

/**
 * Una fila per tipus d'element (els del catàleg s'agrupen per id; els personalitzats, pel nom).
 * La fan servir el panell «Resum» i la llegenda de l'exportació, perquè diguin exactament el mateix.
 */
export function buildLegend(elems: PlanElement[], lang: Lang): LegendRow[] {
  const rows = new Map<string, LegendRow>();
  for (const e of elems) {
    const item = CATALOG_BY_ID[e.item];
    const key = item ? item.id : `custom:${e.label}`;
    let r = rows.get(key);
    if (!r) {
      r = {
        key,
        name: item ? item.name[lang] : e.label || '—',
        symbol: item?.symbol ?? '',
        color: e.color ?? item?.color ?? '#868e96',
        kind: e.kind,
        line: item?.line,
        order: item ? CATALOG.indexOf(item) : 999,
        count: 0,
        length: 0,
        area: 0,
      };
      rows.set(key, r);
    }
    r.count++;
    if (e.kind === 'line') r.length += polylineLength(e.points ?? []);
    if (e.kind === 'area') r.area += polygonArea(e.points ?? []);
  }
  return [...rows.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
