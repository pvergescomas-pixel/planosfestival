import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { fmt, fmtLen, useT } from '../i18n';
import { groundMetersPerCssPixel, lonLatToUtm } from '../geo/crs';
import { ORTO_LAYER, ORTO_WMS, TOPO_TILES, fetchCapture, planCapture, type CapturePlan } from '../geo/capture';
import { createProject } from '../storage/db';

/** Marge (px) entre el marc de captura i la vora del mapa. */
const INSET = 28;
const LAST_VIEW_KEY = 'lastMapView';

interface Hit {
  name: string;
  label: string;
  lat: number;
  lon: number;
  /** [sud, nord, oest, est] */
  bbox?: [number, number, number, number];
}

function computePlan(map: L.Map): CapturePlan | null {
  const size = map.getSize();
  const fw = size.x - 2 * INSET;
  const fh = size.y - 2 * INSET;
  if (fw < 50 || fh < 50) return null;
  const c = map.getCenter();
  const mpp = groundMetersPerCssPixel(map.getZoom(), c.lat);
  return planCapture(lonLatToUtm(c.lng, c.lat), fw * mpp, fh * mpp);
}

function loadView(): { lat: number; lng: number; z: number } {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_VIEW_KEY) ?? 'null');
    if (v && typeof v.lat === 'number') return v;
  } catch {
    /* res */
  }
  return { lat: 41.75, lng: 1.85, z: 8 }; // Catalunya
}

export function Capture({ onCancel, onDone }: { onCancel: () => void; onDone: (id: string) => void }) {
  const { t } = useT();
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<{ orto: L.TileLayer; topo: L.TileLayer } | null>(null);
  const gpsRef = useRef<L.CircleMarker | null>(null);

  const [mode, setMode] = useState<'orto' | 'topo'>('orto');
  const [plan, setPlan] = useState<CapturePlan | null>(null);
  const [name, setName] = useState('');
  const [place, setPlace] = useState<Hit | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Mapa Leaflet
  useEffect(() => {
    const v = loadView();
    const map = L.map(mapEl.current!, {
      zoomSnap: 0,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      zoomControl: false,
      minZoom: 6,
      maxZoom: 20,
    }).setView([v.lat, v.lng], v.z);
    const orto = L.tileLayer.wms(ORTO_WMS, {
      layers: ORTO_LAYER,
      format: 'image/jpeg',
      version: '1.3.0',
      detectRetina: true,
      maxZoom: 20,
      attribution: '© ICGC',
    });
    // Les teselles del mapa base ja són de 512 px sobre una graella de 256: retina nativa
    const topo = L.tileLayer(TOPO_TILES, { maxZoom: 20, maxNativeZoom: 19, attribution: '© ICGC' });
    orto.addTo(map);
    layersRef.current = { orto, topo };
    mapRef.current = map;

    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setPlan(computePlan(map)));
    };
    map.on('move zoom resize', update);
    map.on('moveend', () => {
      const c = map.getCenter();
      try {
        localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() }));
      } catch {
        /* res */
      }
    });
    update();
    // exposat per a proves automàtiques
    (window as unknown as { __map?: L.Map }).__map = map;
    return () => {
      cancelAnimationFrame(raf);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Canvi de capa
  useEffect(() => {
    const map = mapRef.current;
    const ls = layersRef.current;
    if (!map || !ls) return;
    if (mode === 'orto') {
      map.removeLayer(ls.topo);
      ls.orto.addTo(map);
    } else {
      map.removeLayer(ls.orto);
      ls.topo.addTo(map);
    }
  }, [mode]);

  async function doSearch(e: Event) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setMsg('');
    try {
      const u = new URL('https://nominatim.openstreetmap.org/search');
      u.search = new URLSearchParams({
        q,
        format: 'jsonv2',
        limit: '6',
        'accept-language': 'ca',
        countrycodes: 'es',
        // preferència (no restricció) per Catalunya
        viewbox: '0.15,42.95,3.35,40.45',
      }).toString();
      const res = await fetch(u);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Array<{
        name?: string;
        display_name: string;
        lat: string;
        lon: string;
        boundingbox?: string[];
      }>;
      setHits(
        data.map((d) => ({
          name: d.name || d.display_name.split(',')[0],
          label: d.display_name,
          lat: parseFloat(d.lat),
          lon: parseFloat(d.lon),
          bbox: d.boundingbox?.length === 4 ? (d.boundingbox.map(parseFloat) as Hit['bbox']) : undefined,
        })),
      );
    } catch {
      setHits(null);
      setMsg(t('searchError'));
    } finally {
      setSearching(false);
    }
  }

  function pickHit(h: Hit) {
    const map = mapRef.current!;
    setPlace(h);
    if (!name.trim()) setName(h.name);
    setHits(null);
    if (h.bbox) {
      const [s, n, w, e] = h.bbox;
      const pad = INSET + 10;
      map.fitBounds(
        [
          [s, w],
          [n, e],
        ],
        { padding: [pad, pad], maxZoom: 19.5, animate: false },
      );
    } else {
      map.setView([h.lat, h.lon], 18, { animate: false });
    }
  }

  function locate() {
    setMsg('');
    if (!navigator.geolocation) return setMsg(t('gpsError'));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const map = mapRef.current!;
        const ll: L.LatLngTuple = [pos.coords.latitude, pos.coords.longitude];
        gpsRef.current?.remove();
        gpsRef.current = L.circleMarker(ll, {
          radius: 8,
          color: '#fff',
          weight: 3,
          fillColor: '#1c7ed6',
          fillOpacity: 1,
        }).addTo(map);
        map.setView(ll, 18, { animate: false });
      },
      () => setMsg(t('gpsError')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  }

  async function doCapture() {
    const map = mapRef.current!;
    const p = computePlan(map);
    if (!p || p.tooBig) return;
    if (!navigator.onLine) return setMsg(t('offline'));
    setBusy(true);
    setMsg('');
    try {
      const image = await fetchCapture(p);
      const c = map.getCenter();
      const project = await createProject({
        name: name.trim() || place?.name || t('untitled'),
        plan: p,
        image,
        place: { label: place?.label ?? '', lon: c.lng, lat: c.lat },
      });
      onDone(project.id);
    } catch (err) {
      setMsg(t('captureError', { msg: err instanceof Error ? err.message : String(err) }));
      setBusy(false);
    }
  }

  return (
    <div class="screen capture">
      <header class="bar">
        <button class="btn ghost" onClick={onCancel} aria-label={t('back')}>
          ‹ {t('back')}
        </button>
        <form class="search" onSubmit={doSearch}>
          <input
            type="search"
            value={query}
            placeholder={t('searchPlaceholder')}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            aria-label={t('search')}
          />
          <button class="btn" type="submit" disabled={searching}>
            {searching ? '…' : t('search')}
          </button>
        </form>
        <button class="btn" onClick={locate}>
          ⌖ {t('myLocation')}
        </button>
      </header>

      <div class="mapwrap">
        <div ref={mapEl} class="map" />

        {/* marc de captura: exactament el que es descarregarà */}
        <div class="frame" style={{ inset: `${INSET}px` }} aria-hidden="true">
          <i class="c tl" />
          <i class="c tr" />
          <i class="c bl" />
          <i class="c br" />
        </div>

        {hits && (
          <ul class="hits">
            {hits.length === 0 && <li class="muted">{t('noResults')}</li>}
            {hits.map((h, i) => (
              <li key={i}>
                <button onClick={() => pickHit(h)}>
                  <strong>{h.name}</strong>
                  <span>{h.label}</span>
                </button>
              </li>
            ))}
            <li class="credit">{t('osmCredit')}</li>
          </ul>
        )}

        <div class="layers" role="group">
          <button class={mode === 'orto' ? 'on' : ''} onClick={() => setMode('orto')}>
            {t('layerOrto')}
          </button>
          <button class={mode === 'topo' ? 'on' : ''} onClick={() => setMode('topo')}>
            {t('layerTopo')}
          </button>
        </div>

        <div class="chip" data-testid="area-info">
          {plan ? (
            plan.tooBig ? (
              <>
                <strong>
                  {fmtLen(plan.widthM)} × {fmtLen(plan.heightM)}
                </strong>
                <em class="warn">{t('tooBig')}</em>
              </>
            ) : (
              <>
                <strong>
                  {fmtLen(plan.widthM)} × {fmtLen(plan.heightM)}
                </strong>
                <span>{t('cmPerPx', { n: fmt(plan.pxSize * 100, 0) })}</span>
                {plan.reduced && <em>{t('reduced')}</em>}
              </>
            )
          ) : null}
        </div>

        <div class="dock">
          {msg && <p class="msg">{msg}</p>}
          <p class="hint">{t('frameHint')}</p>
          <div class="row">
            <input
              class="name"
              value={name}
              placeholder={t('planName')}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              aria-label={t('planName')}
            />
            <button class="btn primary big" onClick={doCapture} disabled={busy || !plan || plan.tooBig}>
              {busy ? t('capturing') : `▣ ${t('capture')}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
