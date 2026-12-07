// Validació de la resposta de Nominatim. El servei és de tercers: no ens refiem del format.
// El text només es mostra com a text (Preact l'escapa), però les coordenades han de ser números sensats
// perquè Leaflet no peti i no es pugui demanar una captura absurda.

export interface Hit {
  name: string;
  label: string;
  lat: number;
  lon: number;
  /** [sud, nord, oest, est] */
  bbox?: [number, number, number, number];
}

const MAX_HITS = 6;
const MAX_TEXT = 200;

const num = (v: unknown): number => (typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN);
const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_TEXT) : '');

/** Converteix la resposta JSON en resultats vàlids; descarta el que no quadra. */
export function parseHits(data: unknown): Hit[] {
  if (!Array.isArray(data)) return [];
  const out: Hit[] = [];
  for (const d of data) {
    if (out.length >= MAX_HITS) break;
    if (!d || typeof d !== 'object') continue;
    const r = d as Record<string, unknown>;
    const lat = num(r.lat);
    const lon = num(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const label = text(r.display_name);
    const name = text(r.name) || label.split(',')[0].trim();
    if (!name) continue;
    let bbox: Hit['bbox'];
    if (Array.isArray(r.boundingbox) && r.boundingbox.length === 4) {
      const [s, n, w, e] = r.boundingbox.map(num);
      if ([s, n, w, e].every(Number.isFinite) && s >= -90 && n <= 90 && w >= -180 && e <= 180 && s < n && w < e) bbox = [s, n, w, e];
    }
    out.push({ name, label: label || name, lat, lon, bbox });
  }
  return out;
}
