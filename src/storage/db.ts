import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { BBox } from '../geo/crs';
import { gridConvergenceDeg, utmToLonLat } from '../geo/crs';
import type { CapturePlan } from '../geo/capture';
import { ATTRIBUTION, ORTO_LAYER } from '../geo/capture';

/** Imatge de fons georeferenciada. 1 píxel = pxSize metres exactes. */
export interface BaseMap {
  crs: 'EPSG:25831';
  bbox: BBox;
  pxSize: number;
  w: number;
  h: number;
  source: string;
  layer: string;
  attribution: string;
  capturedAt: number;
  /** angle entre nord de la imatge (amunt) i nord geogràfic, en graus */
  convergenceDeg: number;
}

export type ElementKind = 'rect' | 'circle' | 'line' | 'area';

/**
 * Element del plànol. Tot en metres reals, des de l'angle superior esquerre de la imatge
 * (x cap a la dreta, y cap avall). Rectangles i cercles es posicionen pel CENTRE.
 */
export interface PlanElement {
  id: string;
  /** id del catàleg ('carpa', 'escenari'…) o 'custom' */
  item: string;
  kind: ElementKind;
  /** centre; no s'usa a línies i àrees */
  x: number;
  y: number;
  /** mida: rectangle ample × fons; cercle w = h = diàmetre; no s'usa a línies i àrees */
  w: number;
  h: number;
  /** graus en sentit horari */
  rot: number;
  /** línies i àrees: [x1, y1, x2, y2, …] */
  points?: number[];
  label: string;
  color?: string;
  /** id de grup: els elements que el comparteixen es seleccionen, mouen i esborren junts */
  group?: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  place?: { label: string; lon: number; lat: number };
  base: BaseMap;
  elements: PlanElement[];
  /** miniatura JPEG (data URL) per a la llista */
  thumb?: string;
}

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
  images: { key: string; value: Blob };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
/** la base ja oberta, per poder escriure sense esperar res (vegeu saveProject) */
let opened: IDBPDatabase<Schema> | null = null;
function db() {
  dbp ??= openDB<Schema>('planol-festival', 1, {
    upgrade(d) {
      d.createObjectStore('projects', { keyPath: 'id' });
      d.createObjectStore('images');
    },
  }).then((d) => (opened = d));
  return dbp;
}

export const newId = () =>
  (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export async function listProjects(): Promise<Project[]> {
  const all = await (await db()).getAll('projects');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | undefined> {
  const p = await (await db()).get('projects', id);
  if (p) p.elements ??= [];
  return p;
}

export async function getBaseImage(id: string): Promise<Blob | undefined> {
  return (await db()).get('images', id);
}

/**
 * Desa el projecte. Si la base ja és oberta, l'escriptura s'emet a l'instant (en el mateix pas, sense cap `await` abans):
 * és el que cal quan la pàgina s'amaga o es tanca i no hi ha temps d'esperar res.
 */
export function saveProject(p: Project): Promise<void> {
  p.updatedAt = Date.now();
  const write = (d: IDBPDatabase<Schema>) => d.put('projects', p).then(() => undefined);
  return opened ? write(opened) : db().then(write);
}

export async function deleteProject(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['projects', 'images'], 'readwrite');
  await Promise.all([tx.objectStore('projects').delete(id), tx.objectStore('images').delete(id), tx.done]);
}

export interface NewProjectInput {
  name: string;
  plan: CapturePlan;
  image: Blob;
  place?: { label: string; lon: number; lat: number };
}

export async function createProject(input: NewProjectInput): Promise<Project> {
  const { plan } = input;
  const cE = (plan.bbox.minE + plan.bbox.maxE) / 2;
  const cN = (plan.bbox.minN + plan.bbox.maxN) / 2;
  const [lon, lat] = utmToLonLat(cE, cN);
  const now = Date.now();
  const project: Project = {
    id: newId(),
    name: input.name,
    createdAt: now,
    updatedAt: now,
    place: input.place,
    base: {
      crs: 'EPSG:25831',
      bbox: plan.bbox,
      pxSize: plan.pxSize,
      w: plan.w,
      h: plan.h,
      source: 'ICGC · Ortofoto Territorial',
      layer: ORTO_LAYER,
      attribution: ATTRIBUTION,
      capturedAt: now,
      convergenceDeg: gridConvergenceDeg(lon, lat),
    },
    elements: [],
    thumb: await makeThumb(input.image),
  };
  const d = await db();
  const tx = d.transaction(['projects', 'images'], 'readwrite');
  await Promise.all([tx.objectStore('projects').put(project), tx.objectStore('images').put(input.image, project.id), tx.done]);
  return project;
}

async function makeThumb(blob: Blob): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(blob);
    const k = 360 / Math.max(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  }
}
