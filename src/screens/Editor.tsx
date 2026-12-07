import { useEffect, useRef, useState } from 'preact/hooks';
import { fmt, fmtDate, fmtLen, useT } from '../i18n';
import { getBaseImage, getProject, newId, saveProject, type PlanElement, type Project } from '../storage/db';
import { NICE, createPlanView, gridStep, type DrawState, type PlanView, type Tool } from '../editor/planView';
import { makeElements, type CatalogItem, type ParsedInput } from '../catalog';
import { lonLatToUtm } from '../geo/crs';
import { minPoints, type Pt } from '../editor/geometry';
import { AddSheet, ContextBar, DrawBar, PickBar, SummaryPanel } from '../editor/ui';

type Mode = 'idle' | 'pick' | 'sheet' | 'draw';

export function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const { t, lang } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<PlanView | null>(null);
  const projectRef = useRef<Project | null>(null);

  const [project, setProject] = useState<Project | null | undefined>(undefined); // undefined = carregant
  const [name, setName] = useState('');
  const [tool, setTool] = useState<Tool>('pan');
  const [grid, setGrid] = useState(false);
  const [snap, setSnap] = useState(true);
  const [info, setInfo] = useState(false);
  const [summary, setSummary] = useState(false);
  const [scale, setScale] = useState(1);

  // elements
  const [elems, setElems] = useState<PlanElement[]>([]);
  const [sel, setSel] = useState<{ el: PlanElement; activeV: number | null } | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const modeRef = useRef<Mode>('idle');
  const [draw, setDraw] = useState<DrawState | null>(null);
  const drawRef = useRef<DrawState | null>(null);
  const pendingRef = useRef<Pt | null>(null);
  const [msg, setMsg] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);

  // historial (instantànies JSON dels elements) i desat
  const hist = useRef({ past: [] as string[], future: [] as string[], cur: '[]' });
  const [histN, setHistN] = useState({ undo: 0, redo: 0 });
  const saveTimer = useRef<number | undefined>(undefined);

  const changeMode = (m: Mode) => {
    modeRef.current = m;
    setMode(m);
  };

  function flushSave() {
    if (saveTimer.current !== undefined) {
      clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
      if (projectRef.current) void saveProject(projectRef.current);
    }
  }
  function scheduleSave(els: PlanElement[]) {
    if (!projectRef.current) return;
    projectRef.current = { ...projectRef.current, elements: els };
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flushSave, 400);
  }

  function onCommit(els: PlanElement[]) {
    const json = JSON.stringify(els);
    const h = hist.current;
    if (json === h.cur) return;
    h.past.push(h.cur);
    if (h.past.length > 150) h.past.shift();
    h.future = [];
    h.cur = json;
    setHistN({ undo: h.past.length, redo: 0 });
    setElems(els);
    scheduleSave(els);
  }

  function undo() {
    const h = hist.current;
    if (!h.past.length || modeRef.current === 'draw') return;
    h.future.push(h.cur);
    h.cur = h.past.pop()!;
    restore(h.cur);
  }
  function redo() {
    const h = hist.current;
    if (!h.future.length || modeRef.current === 'draw') return;
    h.past.push(h.cur);
    h.cur = h.future.pop()!;
    restore(h.cur);
  }
  function restore(json: string) {
    const els = JSON.parse(json) as PlanElement[];
    viewRef.current?.setElements(els);
    setElems(els);
    setHistN({ undo: hist.current.past.length, redo: hist.current.future.length });
    scheduleSave(els);
  }

  // ---------------------------------------------------------------- càrrega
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
      projectRef.current = p;
      setName(p.name);
      setProject(p);
      const view = createPlanView(hostRef.current!, p, img, {
        onScale: setScale,
        onSelect: (el, activeV) => setSel(el ? { el, activeV } : null),
        onCommit,
        onPick: (pt) => {
          pendingRef.current = pt;
          setMsg('');
          changeMode('sheet');
        },
        onDraw: (s) => {
          drawRef.current = s;
          setDraw(s);
        },
      });
      viewRef.current = view;
      view.setElements(p.elements);
      hist.current = { past: [], future: [], cur: JSON.stringify(p.elements) };
      setElems(p.elements);
      // exposat per a proves automàtiques
      (window as unknown as { __planView?: PlanView }).__planView = view;
    })().catch(() => alive && setProject(null));

    const onHide = () => document.visibilityState === 'hidden' && flushSave();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushSave);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushSave);
      flushSave();
      viewRef.current?.destroy();
      viewRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // dreceres de teclat (útils amb teclat extern i en desenvolupament)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        redo();
      } else if ((k === 'delete' || k === 'backspace') && modeRef.current === 'idle') {
        viewRef.current?.deleteSelected();
      } else if (k === 'escape') {
        if (modeRef.current === 'draw') cancelDraw();
        else if (modeRef.current === 'pick' || modeRef.current === 'sheet') endAdd();
        else viewRef.current?.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------------------------------------------------------- eines
  function resetMode() {
    if (modeRef.current === 'draw') viewRef.current?.cancelDraw();
    pendingRef.current = null;
    setMsg('');
    changeMode('idle');
  }
  // El estat va a la vista a l'instant (no via useEffect, que s'executa després del pintat)
  function changeTool(next: Tool) {
    resetMode();
    setTool(next);
    viewRef.current?.setTool(next);
  }
  function changeGrid(on: boolean) {
    setGrid(on);
    viewRef.current?.setGrid(on);
  }
  function changeSnap(on: boolean) {
    setSnap(on);
    viewRef.current?.setSnap(on);
  }

  // ---------------------------------------------------------------- afegir
  function startAdd() {
    resetMode();
    setSel(null);
    setTool('pick');
    viewRef.current?.setTool('pick');
    changeMode('pick');
  }
  function endAdd() {
    viewRef.current?.setPin(null);
    pendingRef.current = null;
    setMsg('');
    setTool('pan');
    viewRef.current?.setTool('pan');
    changeMode('idle');
  }
  function pickAt(p: Pt) {
    const view = viewRef.current!;
    if (p.x < 0 || p.y < 0 || p.x > view.size.w || p.y > view.size.h) return setMsg(t('outsideArea'));
    pendingRef.current = p;
    view.setPin(p);
    setMsg('');
    changeMode('sheet');
  }
  function pickGps() {
    const base = projectRef.current?.base;
    if (!base || !navigator.geolocation) return setMsg(t('gpsError'));
    setGpsBusy(true);
    setMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        const [e, n] = lonLatToUtm(pos.coords.longitude, pos.coords.latitude);
        pickAt({ x: Math.round((e - base.bbox.minE) * 100) / 100, y: Math.round((base.bbox.maxN - n) * 100) / 100 });
      },
      () => {
        setGpsBusy(false);
        setMsg(t('gpsError'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  }
  function choose(item: CatalogItem | null, parsed: ParsedInput) {
    const view = viewRef.current!;
    const at = pendingRef.current;
    if (!at) return;
    const created = makeElements(item, parsed, at, newId, lang);
    if (!created.length) return;
    pendingRef.current = null;
    view.setPin(null);
    if (created[0].kind === 'line' || created[0].kind === 'area') {
      setTool('draw');
      view.setTool('draw');
      changeMode('draw');
      view.startDraw(created[0]);
    } else {
      setTool('pan');
      view.setTool('pan');
      changeMode('idle');
      view.addElements(created);
    }
  }

  // ---------------------------------------------------------------- dibuix de línies / zones
  function exitDraw() {
    setTool('pan');
    viewRef.current?.setTool('pan');
    setMsg('');
    changeMode('idle');
  }
  function cancelDraw() {
    viewRef.current?.cancelDraw();
    exitDraw();
  }
  function doneDraw() {
    const d = drawRef.current;
    if (!d) return exitDraw();
    if (!d.ok) return setMsg(t('needPoints', { n: minPoints(d.kind) }));
    viewRef.current?.finishDraw();
    exitDraw();
  }
  function undoDrawPoint() {
    viewRef.current?.undoDrawPoint();
    if (!drawRef.current) exitDraw();
  }
  function extend() {
    const view = viewRef.current!;
    view.extendSelected();
    setTool('draw');
    view.setTool('draw');
    changeMode('draw');
  }

  // ---------------------------------------------------------------- nom del plànol
  async function commitName() {
    const p = projectRef.current;
    if (!p) return;
    const n = name.trim() || t('untitled');
    setName(n);
    if (n !== p.name) {
      const next = { ...p, name: n };
      projectRef.current = next;
      await saveProject(next);
      setProject(next);
    }
  }

  const bar = NICE.find((n) => n * scale >= 80) ?? NICE[NICE.length - 1];
  const barLabel = bar >= 1000 ? `${fmt(bar / 1000, 0)} km` : `${fmt(bar, 1)} m`;
  const base = project?.base;
  const hint =
    tool === 'measure' ? t('measureHint') : sel && mode === 'idle' && (sel.el.kind === 'line' || sel.el.kind === 'area') ? t('vertexHint') : '';

  return (
    <div class="screen editor">
      <header class="bar">
        <button class="btn ghost" onClick={onBack}>
          ‹ <span class="lbl">{t('plans')}</span>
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
        <button class="btn tool" onClick={undo} disabled={!histN.undo || mode === 'draw'} aria-label={t('undo')} data-testid="btn-undo">
          ↶
        </button>
        <button class="btn tool" onClick={redo} disabled={!histN.redo || mode === 'draw'} aria-label={t('redo')} data-testid="btn-redo">
          ↷
        </button>
        <button class={`btn tool${tool === 'measure' ? ' on' : ''}`} onClick={() => changeTool(tool === 'measure' ? 'pan' : 'measure')} data-testid="tool-measure">
          📏 <span class="lbl">{t('measure')}</span>
        </button>
        <button class={`btn tool${snap ? ' on' : ''}`} onClick={() => changeSnap(!snap)} data-testid="tool-snap" title={t('snap')}>
          🧲 <span class="lbl">{t('snap')}</span>
        </button>
        <button class={`btn tool${grid ? ' on' : ''}`} onClick={() => changeGrid(!grid)} data-testid="tool-grid">
          ▦ <span class="lbl">{t('grid')}</span>
        </button>
        <button class="btn tool" onClick={() => viewRef.current?.fit()}>
          ⤢ <span class="lbl">{t('fit')}</span>
        </button>
        <button class={`btn tool${summary ? ' on' : ''}`} onClick={() => (setSummary(!summary), setInfo(false))} data-testid="tool-summary">
          ☰ <span class="lbl">{t('summary')}</span>
        </button>
        <button class={`btn tool${info ? ' on' : ''}`} onClick={() => (setInfo(!info), setSummary(false))}>
          ⓘ <span class="lbl">{t('info')}</span>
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

        {hint && <div class="toast">{hint}</div>}

        {/* afegir */}
        {base && mode === 'idle' && tool === 'pan' && !summary && !info && (
          <button class={`fab${sel ? ' up' : ''}`} onClick={startAdd} data-testid="fab-add">
            ＋ {t('add')}
          </button>
        )}
        {mode === 'pick' && <PickBar msg={msg} busy={gpsBusy} onGps={pickGps} onCenter={() => pickAt(viewRef.current!.centerWorld())} onCancel={endAdd} />}
        {mode === 'sheet' && <AddSheet onChoose={choose} onCancel={() => changeMode('pick')} />}
        {mode === 'draw' && draw && <DrawBar st={draw} msg={msg} onUndo={undoDrawPoint} onDone={doneDraw} onCancel={cancelDraw} />}
        {mode === 'idle' && sel && (
          <ContextBar
            el={sel.el}
            activeVertex={sel.activeV}
            onPatch={(p) => viewRef.current?.updateSelected(p)}
            onDuplicate={() => viewRef.current?.duplicateSelected()}
            onDelete={() => viewRef.current?.deleteSelected()}
            onClose={() => viewRef.current?.select(null)}
            onDeleteVertex={() => viewRef.current?.deleteVertex()}
            onExtend={extend}
          />
        )}

        {summary && <SummaryPanel elems={elems} onClose={() => setSummary(false)} />}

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
