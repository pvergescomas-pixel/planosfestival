import { useEffect, useRef, useState } from 'preact/hooks';
import { fmt, fmtDate, fmtLen, useT } from '../i18n';
import { getBaseImage, getProject, saveProject, type Project } from '../storage/db';
import { NICE, createPlanView, gridStep, type PlanView, type Tool } from '../editor/planView';

export function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<PlanView | null>(null);

  const [project, setProject] = useState<Project | null | undefined>(undefined); // undefined = carregant
  const [name, setName] = useState('');
  const [tool, setTool] = useState<Tool>('pan');
  const [grid, setGrid] = useState(false);
  const [info, setInfo] = useState(false);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    (async () => {
      const p = await getProject(id);
      const blob = p && (await getBaseImage(id));
      if (!alive) return;
      if (!p || !blob) return setProject(null);
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!alive) return;
      setName(p.name);
      setProject(p);
      viewRef.current = createPlanView(hostRef.current!, p, img, { onScale: setScale });
      // exposat per a proves automàtiques
      (window as unknown as { __planView?: PlanView }).__planView = viewRef.current;
    })().catch(() => alive && setProject(null));
    return () => {
      alive = false;
      viewRef.current?.destroy();
      viewRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);

  // El estat va a la vista a l'instant (no via useEffect, que s'executa després del pintat)
  function changeTool(next: Tool) {
    setTool(next);
    viewRef.current?.setTool(next);
  }
  function changeGrid(on: boolean) {
    setGrid(on);
    viewRef.current?.setGrid(on);
  }

  async function commitName() {
    if (!project) return;
    const n = name.trim() || t('untitled');
    setName(n);
    if (n !== project.name) {
      const next = { ...project, name: n };
      await saveProject(next);
      setProject(next);
    }
  }

  const bar = NICE.find((n) => n * scale >= 80) ?? NICE[NICE.length - 1];
  const barLabel = bar >= 1000 ? `${fmt(bar / 1000, 0)} km` : `${fmt(bar, 1)} m`;
  const base = project?.base;

  return (
    <div class="screen editor">
      <header class="bar">
        <button class="btn ghost" onClick={onBack}>
          ‹ {t('plans')}
        </button>
        <input
          class="title"
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label={t('planName')}
        />
        <div class="grow" />
        <button class={`btn tool${tool === 'measure' ? ' on' : ''}`} onClick={() => changeTool(tool === 'measure' ? 'pan' : 'measure')} data-testid="tool-measure">
          📏 {t('measure')}
        </button>
        <button class={`btn tool${grid ? ' on' : ''}`} onClick={() => changeGrid(!grid)} data-testid="tool-grid">
          ▦ {t('grid')}
        </button>
        <button class="btn tool" onClick={() => viewRef.current?.fit()}>
          ⤢ {t('fit')}
        </button>
        <button class={`btn tool${info ? ' on' : ''}`} onClick={() => setInfo(!info)}>
          ⓘ {t('info')}
        </button>
      </header>

      <div class="stagewrap">
        <div ref={hostRef} class="stage" data-testid="stage" />

        {project === undefined && <div class="center">{t('loading')}</div>}
        {project === null && <div class="center">{t('notFound')}</div>}

        {base && (
          <>
            <div class="scalebar" data-testid="scalebar" data-px-per-m={scale} data-meters={bar}>
              <div class="line" style={{ width: `${bar * scale}px` }} />
              <span>
                {barLabel}
                {grid && ` · ${t('grid').toLowerCase()} ${fmt(gridStep(scale), 1)} m`}
              </span>
            </div>
            <div class="north" style={{ transform: `rotate(${-base.convergenceDeg}deg)` }} aria-label="N">
              <svg viewBox="0 0 40 56" width="34" height="48">
                <path d="M20 2 L33 40 L20 32 L7 40 Z" fill="#fff" stroke="#1d1b19" stroke-width="2.5" stroke-linejoin="round" />
                <path d="M20 2 L20 32 L7 40 Z" fill="#1d1b19" />
                <text x="20" y="54" text-anchor="middle" font-size="14" font-weight="700" fill="#fff" stroke="#1d1b19" stroke-width="3" paint-order="stroke">
                  N
                </text>
              </svg>
            </div>
            <div class="attrib">{base.attribution}</div>
          </>
        )}

        {tool === 'measure' && <div class="toast">{t('measureHint')}</div>}

        {info && base && (
          <div class="info" role="dialog">
            <h3>{name}</h3>
            <dl>
              <dt>{t('surface')}</dt>
              <dd>
                {fmtLen(base.w * base.pxSize)} × {fmtLen(base.h * base.pxSize)}
              </dd>
              <dt>{t('resolution')}</dt>
              <dd>
                {t('cmPerPx', { n: fmt(base.pxSize * 100, 0) })} ({base.w} × {base.h} px)
              </dd>
              <dt>{t('source')}</dt>
              <dd>{base.source}</dd>
              <dt>{t('capturedOn')}</dt>
              <dd>{fmtDate(base.capturedAt)}</dd>
              <dt>{t('crs')}</dt>
              <dd>ETRS89 / UTM 31N (EPSG:25831)</dd>
              <dt>{t('gridNorth')}</dt>
              <dd>{fmt(base.convergenceDeg, 2)}°</dd>
            </dl>
            <button class="btn" onClick={() => setInfo(false)}>
              {t('close')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
