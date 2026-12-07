import type { BBox, EN } from './crs';
import { UTM31 } from './crs';

/** Ortofoto Territorial de l'ICGC (WMS). CORS obert, fins a 4096×4096 px per petició. */
export const ORTO_WMS = 'https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms';
export const ORTO_LAYER = 'ortofoto_color_vigent';
export const TOPO_TILES =
  'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic/MON3857NW/{z}/{x}/{y}.png';
export const ATTRIBUTION = '© Institut Cartogràfic i Geològic de Catalunya';

/** Resolució nativa de l'ortofoto: 25 cm/píxel. Demanar-ne més només engreixaria la imatge. */
export const NATIVE_PX_SIZE = 0.25;
export const MAX_IMAGE_PX = 4096;
/** Per sobre d'aquesta mida de píxel (m) avisem que la imatge perd detall. */
export const REDUCED_ABOVE = 0.3;
/** Costat màxim capturable (m). A 2 km la resolució baixa a ~0,49 m/píxel. */
export const MAX_SIDE_M = 2000;

export interface CapturePlan {
  /** Rectangle UTM exacte que es demanarà; píxel = pxSize metres exactes. */
  bbox: BBox;
  w: number;
  h: number;
  /** metres per píxel de la imatge resultant */
  pxSize: number;
  widthM: number;
  heightM: number;
  /** true si la resolució ha baixat de debò (> 30 cm/píxel) per no passar de 4096 px */
  reduced: boolean;
  tooBig: boolean;
}

/**
 * Decideix mida d'imatge i bbox per a una àrea centrada a `center` (UTM) de
 * `widthM × heightM` metres. Garanteix que bbox.width === w · pxSize, de manera
 * que la imatge i els metres coincideixen exactament.
 */
export function planCapture(center: EN, widthM: number, heightM: number): CapturePlan {
  const side = Math.max(widthM, heightM);
  // arrodonit amunt a 1 mm: així el nombre de píxels mai passa de MAX_IMAGE_PX
  const pxSize = Math.max(NATIVE_PX_SIZE, Math.ceil((side / MAX_IMAGE_PX) * 1000) / 1000);
  const w = Math.max(1, Math.round(widthM / pxSize));
  const h = Math.max(1, Math.round(heightM / pxSize));
  const exactW = w * pxSize;
  const exactH = h * pxSize;
  const minE = round3(center[0] - exactW / 2);
  const minN = round3(center[1] - exactH / 2);
  const bbox: BBox = { minE, minN, maxE: round3(minE + exactW), maxN: round3(minN + exactH) };
  return {
    bbox,
    w,
    h,
    pxSize,
    widthM: exactW,
    heightM: exactH,
    reduced: pxSize > REDUCED_ABOVE,
    tooBig: side > MAX_SIDE_M,
  };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function wmsUrl(plan: CapturePlan): string {
  const { bbox } = plan;
  const q = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: ORTO_LAYER,
    STYLES: '',
    CRS: UTM31,
    // WMS 1.3.0 + CRS projectat: l'ordre és est,nord (x,y)
    BBOX: [bbox.minE, bbox.minN, bbox.maxE, bbox.maxN].map((v) => v.toFixed(3)).join(','),
    WIDTH: String(plan.w),
    HEIGHT: String(plan.h),
    FORMAT: 'image/jpeg',
  });
  return `${ORTO_WMS}?${q.toString()}`;
}

/** Descarrega la captura i en valida el resultat (el WMS respon amb XML 200 quan falla). */
export async function fetchCapture(plan: CapturePlan, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(wmsUrl(plan), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) {
    const txt = await blob.text().catch(() => '');
    const m = txt.match(/<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/);
    throw new Error(m ? m[1].trim().slice(0, 140) : 'resposta no vàlida del servidor');
  }
  const bmp = await createImageBitmap(blob);
  const ok = bmp.width === plan.w && bmp.height === plan.h;
  bmp.close();
  if (!ok) throw new Error('la imatge rebuda no té la mida demanada');
  return blob;
}
