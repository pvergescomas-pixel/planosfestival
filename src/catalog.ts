import type { ElementKind, PlanElement } from './storage/db';

export type Lang = 'ca' | 'es';
export type CategoryId = 'escenari' | 'estructures' | 'serveis' | 'menjar' | 'mobiliari' | 'electric' | 'limits' | 'zones' | 'camp';

export interface CatalogItem {
  id: string;
  cat: CategoryId;
  kind: ElementKind;
  name: Record<Lang, string>;
  /** mida per defecte en metres (cercle: w = diàmetre; línies/àrees: 0) */
  w: number;
  h: number;
  color: string;
  /** emoji que es dibuixa al centre */
  symbol: string;
  /** paraules de cerca addicionals, en qualsevol idioma (sense accents) */
  alias: string[];
  /** només línies */
  line?: { width: number; dash?: number[] };
}

export const CATEGORIES: { id: CategoryId; name: Record<Lang, string> }[] = [
  { id: 'escenari', name: { ca: 'Escenari i so', es: 'Escenario y sonido' } },
  { id: 'estructures', name: { ca: 'Estructures', es: 'Estructuras' } },
  { id: 'serveis', name: { ca: 'Serveis', es: 'Servicios' } },
  { id: 'menjar', name: { ca: 'Menjar i beure', es: 'Comida y bebida' } },
  { id: 'mobiliari', name: { ca: 'Mobiliari', es: 'Mobiliario' } },
  { id: 'electric', name: { ca: 'Electricitat', es: 'Electricidad' } },
  { id: 'limits', name: { ca: 'Límits i accessos', es: 'Límites y accesos' } },
  { id: 'zones', name: { ca: 'Zones', es: 'Zonas' } },
  { id: 'camp', name: { ca: 'Notes de camp', es: 'Notas de campo' } },
];

const C = {
  escenari: '#7048e8',
  estructura: '#f08c00',
  servei: '#1c7ed6',
  menjar: '#d6336c',
  moble: '#868e96',
  electric: '#e8a900',
  acces: '#2f9e44',
};

/** Mides habituals de festival (metres). L'usuari les pot canviar en escriure-les o a la barra d'edició. */
export const CATALOG: CatalogItem[] = [
  // ---- Escenari i so
  { id: 'escenari', cat: 'escenari', kind: 'rect', name: { ca: 'Escenari', es: 'Escenario' }, w: 10, h: 8, color: C.escenari, symbol: '🎤', alias: ['stage', 'tarima', 'tarimas', 'escenaris', 'escenarios'] },
  { id: 'escenari-petit', cat: 'escenari', kind: 'rect', name: { ca: 'Escenari petit', es: 'Escenario pequeño' }, w: 6, h: 4, color: C.escenari, symbol: '🎸', alias: ['escenari xicotet', 'escenario chico', 'mini escenari'] },
  { id: 'foh', cat: 'escenari', kind: 'rect', name: { ca: 'Torre de so (FOH)', es: 'Torre de sonido (FOH)' }, w: 3, h: 2, color: C.escenari, symbol: '🎛️', alias: ['foh', 'taula de so', 'mesa de so', 'mesa de mezclas', 'so', 'sonido', 'mescles', 'control'] },
  { id: 'altaveu', cat: 'escenari', kind: 'rect', name: { ca: 'Altaveu', es: 'Altavoz' }, w: 0.6, h: 0.6, color: C.escenari, symbol: '🔊', alias: ['altavoz', 'altaveus', 'altavoces', 'pa', 'speaker', 'monitor', 'subgrave', 'sub'] },
  { id: 'llum', cat: 'escenari', kind: 'circle', name: { ca: 'Llum', es: 'Luz' }, w: 0.5, h: 0.5, color: '#f2b705', symbol: '💡', alias: ['luz', 'llums', 'luces', 'focus', 'foco', 'focos', 'projector', 'bombeta', 'llum de treball'] },
  { id: 'camerinos', cat: 'escenari', kind: 'rect', name: { ca: 'Camerinos', es: 'Camerinos' }, w: 6, h: 2.5, color: C.escenari, symbol: '🎭', alias: ['camerino', 'backstage', 'artistes', 'artistas'] },

  // ---- Estructures
  { id: 'carpa', cat: 'estructures', kind: 'rect', name: { ca: 'Carpa', es: 'Carpa' }, w: 3, h: 3, color: C.estructura, symbol: '⛺', alias: ['carpes', 'carpas', 'tenda', 'tendes', 'toldo', 'tent', 'pergola'] },
  { id: 'mercat', cat: 'estructures', kind: 'rect', name: { ca: 'Parada de mercat', es: 'Puesto de mercado' }, w: 3, h: 2, color: C.estructura, symbol: '🛍️', alias: ['market', 'markets', 'mercat', 'mercats', 'parada', 'parades', 'paradeta', 'puesto', 'puestos', 'stand', 'artesans', 'artesanos'] },
  { id: 'contenidor', cat: 'estructures', kind: 'rect', name: { ca: 'Contenidor', es: 'Contenedor' }, w: 6, h: 2.4, color: C.estructura, symbol: '📦', alias: ['contenedor', 'container', 'caseta', 'barraca', 'oficina'] },

  // ---- Serveis
  { id: 'wc', cat: 'serveis', kind: 'rect', name: { ca: 'WC químic', es: 'WC químico' }, w: 1.2, h: 1.2, color: C.servei, symbol: '🚻', alias: ['bany', 'banys', 'bano', 'banos', 'lavabo', 'lavabos', 'wc', 'toilet', 'servei', 'cabina'] },
  { id: 'lavabos', cat: 'serveis', kind: 'rect', name: { ca: 'Mòdul de lavabos', es: 'Módulo de aseos' }, w: 6, h: 2.4, color: C.servei, symbol: '🚻', alias: ['modul wc', 'bateria wc', 'aseos', 'modulo aseos', 'banys', 'banos', 'serveis'] },
  { id: 'wc-pmr', cat: 'serveis', kind: 'rect', name: { ca: 'WC adaptat', es: 'WC adaptado' }, w: 2, h: 2, color: C.servei, symbol: '♿', alias: ['pmr', 'adaptat', 'adaptado', 'minusvalids', 'accessible'] },
  { id: 'primers-auxilis', cat: 'serveis', kind: 'rect', name: { ca: 'Primers auxilis', es: 'Primeros auxilios' }, w: 3, h: 3, color: '#e03131', symbol: '🚑', alias: ['ambulancia', 'sanitaris', 'sanitarios', 'creu roja', 'cruz roja', 'auxilis', 'auxilios', 'infermeria', 'enfermeria', 'dispositiu sanitari'] },
  { id: 'info', cat: 'serveis', kind: 'rect', name: { ca: "Punt d'informació", es: 'Punto de información' }, w: 3, h: 3, color: C.servei, symbol: 'ℹ️', alias: ['informacio', 'informacion', 'organitzacio', 'organizacion', 'taquilla', 'tiquets', 'entrades', 'acreditacions', 'acreditaciones'] },
  { id: 'aigua', cat: 'serveis', kind: 'circle', name: { ca: "Punt d'aigua", es: 'Punto de agua' }, w: 0.8, h: 0.8, color: C.servei, symbol: '🚰', alias: ['agua', 'aigua', 'font', 'fuente', 'dipòsit', 'deposito', 'aljub'] },

  // ---- Menjar i beure
  { id: 'barra', cat: 'menjar', kind: 'rect', name: { ca: 'Barra', es: 'Barra' }, w: 6, h: 2, color: C.menjar, symbol: '🍺', alias: ['bar', 'barres', 'barras', 'cervesa', 'cerveza', 'begudes', 'bebidas'] },
  { id: 'food-truck', cat: 'menjar', kind: 'rect', name: { ca: 'Food truck', es: 'Food truck' }, w: 6, h: 2.5, color: C.menjar, symbol: '🚚', alias: ['foodtruck', 'food trucks', 'camio', 'camion', 'furgoneta', 'foodtrucks', 'menjar', 'comida', 'cuina', 'cocina'] },
  { id: 'taula-alta', cat: 'menjar', kind: 'circle', name: { ca: 'Taula alta', es: 'Mesa alta' }, w: 0.8, h: 0.8, color: C.menjar, symbol: '🍸', alias: ['mesa alta', 'taules altes', 'mesas altas', 'cocktail', 'coctel', 'barril', 'alta'] },

  // ---- Mobiliari
  { id: 'taula', cat: 'mobiliari', kind: 'rect', name: { ca: 'Taula', es: 'Mesa' }, w: 1.8, h: 0.8, color: C.moble, symbol: '🍽️', alias: ['mesa', 'taules', 'mesas', 'taulell', 'tableros'] },
  { id: 'cadira', cat: 'mobiliari', kind: 'rect', name: { ca: 'Cadira', es: 'Silla' }, w: 0.5, h: 0.5, color: C.moble, symbol: '🪑', alias: ['silla', 'cadires', 'sillas', 'tamboret', 'banqueta'] },
  { id: 'zona-cadires', cat: 'mobiliari', kind: 'rect', name: { ca: 'Zona de cadires', es: 'Zona de sillas' }, w: 6, h: 4, color: C.moble, symbol: '🪑', alias: ['bloc de cadires', 'zona sillas', 'grades', 'graderia', 'gradas', 'seients', 'asientos', 'patio de butacas'] },
  { id: 'banc', cat: 'mobiliari', kind: 'rect', name: { ca: 'Banc', es: 'Banco' }, w: 1.8, h: 0.5, color: C.moble, symbol: '', alias: ['banco', 'bancs', 'bancos', 'banqueta'] },
  { id: 'bido', cat: 'mobiliari', kind: 'circle', name: { ca: 'Bidó', es: 'Bidón' }, w: 0.6, h: 0.6, color: '#495057', symbol: '🛢️', alias: ['bidon', 'bidons', 'bidones', 'barril', 'tonell', 'tonel', 'lastre', 'pes'] },
  { id: 'brossa', cat: 'mobiliari', kind: 'rect', name: { ca: 'Contenidor de brossa', es: 'Contenedor de basura' }, w: 1.2, h: 1, color: '#2b8a3e', symbol: '🗑️', alias: ['brossa', 'basura', 'residus', 'residuos', 'reciclatge', 'reciclaje', 'paperera', 'papelera', 'escombraries'] },

  // ---- Electricitat
  { id: 'generador', cat: 'electric', kind: 'rect', name: { ca: 'Generador', es: 'Generador' }, w: 3, h: 1.2, color: C.electric, symbol: '⚡', alias: ['generadors', 'generadores', 'grup electrogen', 'grupo electrogeno', 'electrogen', 'electrogeno', 'corrent'] },
  { id: 'quadre', cat: 'electric', kind: 'rect', name: { ca: 'Quadre elèctric', es: 'Cuadro eléctrico' }, w: 0.8, h: 0.5, color: C.electric, symbol: '🔌', alias: ['cuadro', 'quadre', 'electric', 'electrico', 'distribucio', 'distribucion', 'cgd', 'endoll', 'enchufe'] },
  { id: 'cable', cat: 'electric', kind: 'line', name: { ca: 'Cablejat elèctric', es: 'Cableado eléctrico' }, w: 0, h: 0, color: '#e03131', symbol: '', alias: ['cable', 'cables', 'cablejat', 'cableado', 'manguera', 'mangueres', 'corrent', 'electricitat', 'electricidad', 'linia', 'linea'], line: { width: 3, dash: [10, 6] } },

  // ---- Límits i accessos
  { id: 'vall', cat: 'limits', kind: 'line', name: { ca: 'Vall', es: 'Valla' }, w: 0, h: 0, color: '#343a40', symbol: '', alias: ['valla', 'valles', 'valls', 'vallas', 'tanca', 'tancat', 'tanques', 'cerca', 'vallat', 'vallado', 'perimetre', 'perimetro', 'tancament', 'cercado'], line: { width: 4 } },
  { id: 'acces', cat: 'limits', kind: 'rect', name: { ca: 'Accés', es: 'Acceso' }, w: 4, h: 1, color: C.acces, symbol: '🚪', alias: ['acceso', 'accessos', 'accesos', 'entrada', 'entrades', 'porta', 'puerta', 'control d\'acces', 'control de acceso'] },
  { id: 'emergencia', cat: 'limits', kind: 'rect', name: { ca: "Sortida d'emergència", es: 'Salida de emergencia' }, w: 3, h: 0.6, color: '#2b8a3e', symbol: '🏃', alias: ['emergencia', 'sortida', 'salida', 'evacuacio', 'evacuacion', 'seguretat', 'seguridad'] },

  // ---- Zones (polígons)
  { id: 'zona', cat: 'zones', kind: 'area', name: { ca: 'Zona', es: 'Zona' }, w: 0, h: 0, color: '#1c7ed6', symbol: '', alias: ['area', 'àrea', 'espai', 'recinte', 'recinto', 'espacio'] },
  { id: 'zona-public', cat: 'zones', kind: 'area', name: { ca: 'Zona de públic', es: 'Zona de público' }, w: 0, h: 0, color: '#2f9e44', symbol: '', alias: ['public', 'publico', 'pista', 'audiencia', 'ballar', 'baile'] },
  { id: 'zona-vip', cat: 'zones', kind: 'area', name: { ca: 'Zona VIP', es: 'Zona VIP' }, w: 0, h: 0, color: '#ae3ec9', symbol: '', alias: ['vip', 'reservat', 'reservado', 'artistes', 'artistas'] },
  { id: 'aparcament', cat: 'zones', kind: 'area', name: { ca: 'Aparcament', es: 'Aparcamiento' }, w: 0, h: 0, color: '#495057', symbol: '🅿️', alias: ['parking', 'parquing', 'pàrquing', 'estacionament', 'estacionamiento', 'cotxes', 'coches'] },
  { id: 'carrega', cat: 'zones', kind: 'area', name: { ca: 'Càrrega i descàrrega', es: 'Carga y descarga' }, w: 0, h: 0, color: '#f76707', symbol: '🚛', alias: ['carrega', 'carga', 'descarrega', 'descarga', 'logistica', 'muntatge', 'montaje', 'produccio', 'produccion'] },

  // ---- Notes de camp: el que es veu en visitar l'espai i condiciona el muntatge
  { id: 'arbre', cat: 'camp', kind: 'circle', name: { ca: 'Arbre', es: 'Árbol' }, w: 6, h: 6, color: '#2b8a3e', symbol: '🌳', alias: ['arbres', 'arbol', 'arboles', 'tree', 'pino', 'palmera', 'ombra', 'sombra'] },
  { id: 'obstacle', cat: 'camp', kind: 'rect', name: { ca: 'Obstacle / perill', es: 'Obstáculo / peligro' }, w: 2, h: 2, color: '#e03131', symbol: '⚠️', alias: ['obstacle', 'obstaculo', 'perill', 'peligro', 'desnivell', 'desnivel', 'escales', 'escaleras', 'tapa', 'pou', 'reixa', 'rejilla', 'forat', 'agujero', 'fanal', 'farola'] },
  { id: 'nota', cat: 'camp', kind: 'circle', name: { ca: 'Nota de camp', es: 'Nota de campo' }, w: 1.2, h: 1.2, color: '#495057', symbol: '📝', alias: ['notes', 'notas', 'apunt', 'anotacio', 'anotacion', 'recordatori', 'recordatorio'] },
  { id: 'referencia', cat: 'camp', kind: 'circle', name: { ca: 'Punt de referència', es: 'Punto de referencia' }, w: 0.8, h: 0.8, color: '#0ca678', symbol: '📍', alias: ['referencia', 'marca', 'piquet', 'estaca', 'mesura', 'medida'] },
];

export const CATALOG_BY_ID: Record<string, CatalogItem> = Object.fromEntries(CATALOG.map((c) => [c.id, c]));

/** Minúscules, sense accents ni apòstrofs "rars": per comparar sense patir amb l'ortografia. */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

// ------------------------------------------------------------------ interpretació del text

export interface ParsedInput {
  /** unitats: "4 cadires" → 4 */
  qty: number;
  /** text net, sense quantitat ni mides */
  text: string;
  /** mida "3x3" / "10 per 8" */
  w?: number;
  h?: number;
  /** un sol nombre: "bidó 0,8", "carpa 4" → costat/diàmetre */
  single?: number;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const num = (s: string) => parseFloat(s.replace(',', '.'));
const okSize = (v: number) => Number.isFinite(v) && v >= 0.1 && v <= 500;

/** "4 carpes 3x3" → { qty: 4, text: "carpes", w: 3, h: 3 } */
export function parseInput(raw: string): ParsedInput {
  let s = raw.trim();
  let qty = 1;

  const q = s.match(/^(\d{1,3})\s*[x×]?\s+(?=\p{L})/u);
  if (q && parseInt(q[1], 10) >= 1) {
    qty = parseInt(q[1], 10);
    s = s.slice(q[0].length);
  }

  const out: ParsedInput = { qty, text: '' };

  const two = s.match(new RegExp(`${NUM}\\s*(?:x|×|\\*|per|por)\\s*${NUM}(?:\\s*m(?:etres|etros)?\\b)?`, 'iu'));
  if (two && okSize(num(two[1])) && okSize(num(two[2]))) {
    out.w = num(two[1]);
    out.h = num(two[2]);
    s = s.replace(two[0], ' ');
  } else {
    const dia = s.match(new RegExp(`(?:^|\\s)(?:d|ø|⌀|diam(?:etre|etro)?\\.?)\\s*${NUM}`, 'iu'));
    const one = s.match(new RegExp(`(?:^|\\s)${NUM}\\s*(?:m(?:etres|etros)?)?(?=\\s|$)`, 'iu'));
    const hit = dia ?? one;
    if (hit && okSize(num(hit[1]))) {
      out.single = num(hit[1]);
      s = s.replace(hit[0], ' ');
    }
  }

  out.text = s.replace(/\s+/g, ' ').trim();
  return out;
}

const STOP = new Set(['de', 'd', 'del', 'la', 'el', 'l', 'les', 'los', 'las', 'un', 'una', 'uns', 'unes', 'per', 'para']);
/** Paraules amb contingut ("punt d'aigua" → punt, aigua). */
const tokens = (s: string) => s.split(/[\s\-'’]+/).filter((w) => w && !STOP.has(w));

/** Puntuació d'un element del catàleg per a una consulta ja normalitzada (0 = no coincideix). */
function score(item: CatalogItem, q: string): number {
  if (!q) return 0;
  const cands = [item.name.ca, item.name.es, ...item.alias].map(norm);
  const qt = tokens(q);
  if (!qt.length) return 0; // només paraules buides ("de la")
  let best = 0;
  for (const c of cands) {
    let sc = 0;
    if (c === q) sc = 100;
    else if (c.startsWith(q)) sc = 80;
    else if (c.length >= 3 && q.startsWith(c)) sc = 70; // plurals: "carpas" → "carpa"
    else if (c.split(/[ \-']/).some((w) => w.startsWith(q))) sc = 60;
    else if (qt.length >= 2 && qt.every((w) => tokens(c).some((cw) => cw.startsWith(w)))) sc = 55; // "punt aigua" → "Punt d'aigua"
    else if (q.length >= 3 && c.includes(q)) sc = 40;
    if (sc > best) best = sc;
  }
  return best;
}

/** Elements del catàleg que encaixen amb el text, millors primer. */
export function searchCatalog(text: string, limit = 8): CatalogItem[] {
  const q = norm(text);
  if (!q) return [];
  return CATALOG.map((item, i) => ({ item, i, sc: score(item, q) }))
    .filter((r) => r.sc > 0)
    .sort((a, b) => b.sc - a.sc || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.item);
}

// ------------------------------------------------------------------ crear elements

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Crea els elements per a una tria. `item` null = element personalitzat (rectangle gris).
 * Si qty > 1 es posen en fila, separats 0,3 m.
 * Línies i àrees tornen un sol element amb el primer punt a `at`.
 */
export function makeElements(
  item: CatalogItem | null,
  parsed: ParsedInput,
  at: { x: number; y: number },
  newId: () => string,
  lang: Lang,
): PlanElement[] {
  const label = item ? item.name[lang] : cap(parsed.text) || '';

  if (item && (item.kind === 'line' || item.kind === 'area')) {
    return [{ id: newId(), item: item.id, kind: item.kind, x: 0, y: 0, w: 0, h: 0, rot: 0, points: [r3(at.x), r3(at.y)], label }];
  }

  const kind = item?.kind ?? 'rect';
  const dw = item?.w ?? 2;
  const dh = item?.h ?? 2;
  let w = parsed.w ?? parsed.single ?? dw;
  let h = parsed.h ?? parsed.single ?? dh;
  if (kind === 'circle') h = w;
  w = r3(w);
  h = r3(h);

  const GAP = 0.3;
  const out: PlanElement[] = [];
  for (let i = 0; i < Math.min(parsed.qty, 200); i++) {
    out.push({
      id: newId(),
      item: item?.id ?? 'custom',
      kind,
      x: r3(at.x + i * (w + GAP)),
      y: r3(at.y),
      w,
      h,
      rot: 0,
      label,
      ...(item ? {} : { color: '#868e96' }),
    });
  }
  return out;
}
