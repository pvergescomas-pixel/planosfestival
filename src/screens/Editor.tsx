import { useEffect, useRef, useState } from 'preact/hooks';
import { fmt, fmtDate, fmtLen, useT } from '../i18n';
import { getBaseImage, getProject, newId, saveProject, type PlanElement, type Project } from '../storage/db';
import { NICE, createPlanView, gridStep, type DrawState, type PlanView, type Tool } from '../editor/planView';
import { CATALOG_BY_ID, makeElements, type CatalogItem, type ParsedInput } from '../catalog';
import { MAX_CALIBRATION_M, applyOffset, calibrate, outsideBy, toPlan, trackPosition, type Fix } from '../geo/locate';
import { createKeepAwake, type KeepAwake } from '../geo/wakelock';
import { loadRecents, pushRecent } from '../recents';
import { clearDraft, readDraft, writeDraft } from '../storage/draft';
import { minPoints, type Pt } from '../editor/geometry';
import { AddSheet, CalibBar, ContextBar, DrawBar, GpsChip, MultiBar, PickBar, RowBar, SummaryPanel, type GpsState } from '../editor/ui';
import { ExportDialog } from '../editor/ExportDialog';

type Mode = 'idle' | 'pick' | 'sheet' | 'draw' | 'calib';
const isCatalogId = (id: string) => Object.hasOwn(CATALOG_BY_ID, id);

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
  const [exporting, setExporting] = useState(false);
  const [rowing, setRowing] = useState(false);
  const rowingRef = useRef(false);
  rowingRef.current = rowing;
  const exportingRef = useRef(false);
  exportingRef.current = exporting;
  const [scale, setScale] = useState(1);

  // elements
  const [elems, setElems] = useState<PlanElement[]>([]);
  const [sel, setSel] = useState<{ el: PlanElement; activeV: number | null } | null>(null);
  /** selecció múltiple (≥ 2 elements) o un grup seleccionat */
  const [multi, setMulti] = useState<PlanElement[]>([]);
  const [mode, setMode] = useState<Mode>('idle');
  const modeRef = useRef<Mode>('idle');
  const [draw, setDraw] = useState<DrawState | null>(null);
  const drawRef = useRef<DrawState | null>(null);
  const pendingRef = useRef<Pt | null>(null);
  const [msg, setMsg] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);

  // posició en viu (Fase 3). `rawRef` = el que diu el GPS; `fix` = ja amb la correcció manual
  const [track, setTrack] = useState<'off' | GpsState>('off');
  const [fix, setFix] = useState<Fix | null>(null);
  const rawRef = useRef<Fix | null>(null);
  const offsetRef = useRef<Pt | null>(null);
  const [offset, setOffset] = useState<Pt | null>(null);
  const [follow, setFollow] = useState(false);
  const followRef = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);
  const awakeRef = useRef<KeepAwake | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecents(isCatalogId));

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
      const p = projectRef.current;
      if (p) {
        const done = saveProject(p);
        const at = p.updatedAt; // saveProject l'estampa a l'instant
        void done.then(() => clearDraft(p.id, at)).catch(() => {});
      }
    }
  }
  function scheduleSave(els: PlanElement[]) {
    if (!projectRef.current) return;
    projectRef.current = { ...projectRef.current, elements: els };
    writeDraft(projectRef.current.id, els); // còpia síncrona: sobreviu encara que es tanqui la pàgina ara mateix
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flushSave, 150); // curt: cada canvi és un gest complet, no un flux continu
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
      // Un canvi fet just abans de tancar pot haver quedat només al diari: es recupera
      const draft = readDraft(id, p.updatedAt);
      if (draft) {
        p.elements = draft;
        void saveProject(p).then(() => clearDraft(id, p.updatedAt)).catch(() => {});
      }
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
        onMulti: setMulti,
        onUserMove: () => {
          if (followRef.current) {
            followRef.current = false;
            setFollow(false);
          }
        },
        onPick: (pt) => {
          if (modeRef.current === 'calib') return finishCalib(pt);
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
      stopRef.current?.();
      stopRef.current = null;
      awakeRef.current?.off();
      viewRef.current?.destroy();
      viewRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function openRow() {
    setRowing(true);
    viewRef.current?.revealSelection(210); // el panell és alt: que no tapi l'element que es copia
  }

  // el panell «en fila» és de la selecció que hi havia en obrir-lo: si canvia o desapareix, es tanca
  const selKey = sel ? sel.el.id : multi.map((e) => e.id).join(',');
  useEffect(() => setRowing(false), [selKey]);

  // dreceres de teclat (útils amb teclat extern i en desenvolupament)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      // Esc des d'un camp de text tanca la fulla d'afegir o el panell «en fila» (el cursor hi és, no es pot esperar que se'n surti)
      if (e.key === 'Escape' && tag === 'INPUT' && !exportingRef.current && (modeRef.current === 'sheet' || rowingRef.current)) {
        e.preventDefault();
        if (modeRef.current === 'sheet') endAdd();
        else setRowing(false);
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || exportingRef.current) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'a' && modeRef.current === 'idle') {
        e.preventDefault();
        viewRef.current?.selectAll();
      } else if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        redo();
      } else if ((k === 'delete' || k === 'backspace') && modeRef.current === 'idle') {
        viewRef.current?.deleteSelected();
      } else if (k === 'escape') {
        if (modeRef.current === 'draw') cancelDraw();
        else if (modeRef.current === 'pick' || modeRef.current === 'sheet' || modeRef.current === 'calib') endAdd();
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
    // amb el seguiment actiu ja tenim la posició (i la correcció manual): no cal tornar a demanar-la
    if (rawRef.current) return pickAt(applyOffset(rawRef.current.p, offsetRef.current));
    if (!base || !navigator.geolocation) return setMsg(t('gpsError'));
    setGpsBusy(true);
    setMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        pickAt(toPlan(base, pos.coords.longitude, pos.coords.latitude));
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
    if (item) setRecentIds(pushRecent(item.id, isCatalogId));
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

  // ---------------------------------------------------------------- posició en viu (Fase 3)
  function showFix() {
    const raw = rawRef.current;
    if (!raw) return;
    const p = applyOffset(raw.p, offsetRef.current);
    setFix({ ...raw, p });
    viewRef.current?.setPosition(p, raw.acc);
    if (followRef.current) viewRef.current?.centerOn(p);
  }
  function startTrack() {
    const base = projectRef.current?.base;
    if (!base || stopRef.current) return;
    setTrack('wait');
    (awakeRef.current ??= createKeepAwake()).on(); // la pantalla no s'apaga mentre camines
    stopRef.current = trackPosition(base, {
      fix: (f) => {
        rawRef.current = f;
        setTrack('on');
        showFix();
      },
      error: (e) => {
        if (e === 'timeout') return; // segueix buscant
        if (e === 'denied') {
          stopRef.current?.();
          stopRef.current = null;
          awakeRef.current?.off();
          setTrack('denied');
        } else if (!rawRef.current) setTrack('unavailable');
      },
    });
  }
  function stopTrack() {
    stopRef.current?.();
    stopRef.current = null;
    awakeRef.current?.off();
    rawRef.current = null;
    offsetRef.current = null;
    followRef.current = false;
    setOffset(null);
    setFix(null);
    setFollow(false);
    setTrack('off');
    viewRef.current?.setPosition(null);
    if (modeRef.current === 'calib') endAdd();
  }
  function toggleFollow() {
    const on = !followRef.current;
    followRef.current = on;
    setFollow(on);
    if (on) showFix();
  }
  function startCalib() {
    if (!rawRef.current) return;
    resetMode();
    setSel(null);
    setTool('pick');
    viewRef.current?.setTool('pick');
    changeMode('calib');
  }
  function finishCalib(pt: Pt) {
    const raw = rawRef.current;
    if (!raw) return endAdd();
    const off = calibrate(raw.p, pt);
    if (!off) return setMsg(t('calibFar', { n: MAX_CALIBRATION_M }));
    offsetRef.current = off;
    setOffset(off);
    showFix();
    endAdd();
  }
  function resetOffset() {
    offsetRef.current = null;
    setOffset(null);
    showFix();
  }
  function addHere() {
    if (!fix) return;
    startAdd();
    pickAt(fix.p);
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
  const outside = base && fix ? outsideBy(fix.p, base.w * base.pxSize, base.h * base.pxSize) : 0;
  const hint =
    tool === 'measure'
      ? t('measureHint')
      : tool === 'select' && multi.length < 2
        ? t('selectHint')
        : sel && mode === 'idle' && (sel.el.kind === 'line' || sel.el.kind === 'area') ? t('vertexHint') : '';

  return (
    <div class="screen editor">
      <header class="bar">
        <button class="btn ghost" onClick={onBack} data-testid="btn-back" aria-label={t('plans')}>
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
        <button class={`btn tool keep${track !== 'off' ? ' on' : ''}`} onClick={track === 'off' ? startTrack : stopTrack} data-testid="tool-locate">
          📍 <span class="lbl">{t('locate')}</span>
        </button>
        <button class={`btn tool${tool === 'select' ? ' on' : ''}`} onClick={() => changeTool(tool === 'select' ? 'pan' : 'select')} data-testid="tool-select" title={t('select')}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" class="ico">
            <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 2.6" />
            <path d="M12 9v6M9 12h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>{' '}
          <span class="lbl">{t('select')}</span>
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
        <button class="btn tool" onClick={() => viewRef.current?.fit()} data-testid="tool-fit" aria-label={t('fit')} title={t('fit')}>
          ⤢ <span class="lbl">{t('fit')}</span>
        </button>
        <button
          class="btn tool"
          onClick={() => (viewRef.current?.select(null), setSummary(false), setInfo(false), setExporting(true))}
          disabled={!base || mode !== 'idle'}
          data-testid="tool-export"
          title={t('export')}
        >
          ⤓ <span class="lbl">{t('export')}</span>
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

        {track !== 'off' && (
          <GpsChip
            state={track}
            acc={fix?.acc ?? 0}
            outside={outside}
            follow={follow}
            offsetM={offset ? Math.hypot(offset.x, offset.y) : null}
            onFollow={toggleFollow}
            onCalibrate={startCalib}
            onResetOffset={resetOffset}
            onStop={stopTrack}
          />
        )}

        {/* afegir */}
        {base && mode === 'idle' && tool === 'pan' && !summary && !info && !rowing && (
          <button class={`fab${sel || multi.length > 1 ? ' up' : ''}`} onClick={startAdd} data-testid="fab-add">
            ＋ {t('add')}
          </button>
        )}
        {base && mode === 'idle' && tool === 'pan' && !summary && !info && !rowing && track === 'on' && fix && outside === 0 && (
          <button class={`fab here${sel || multi.length > 1 ? ' up' : ''}`} onClick={addHere} data-testid="fab-here">
            📍 {t('addHere')}
          </button>
        )}
        {mode === 'calib' && <CalibBar msg={msg} onCancel={endAdd} />}
        {mode === 'pick' && <PickBar msg={msg} busy={gpsBusy} onGps={pickGps} onCenter={() => pickAt(viewRef.current!.centerWorld())} onCancel={endAdd} />}
        {mode === 'sheet' && <AddSheet onChoose={choose} onCancel={() => changeMode('pick')} recent={recentIds.map((i) => CATALOG_BY_ID[i]).filter(Boolean)} />}
        {mode === 'draw' && draw && <DrawBar st={draw} msg={msg} onUndo={undoDrawPoint} onDone={doneDraw} onCancel={cancelDraw} />}
        {mode === 'idle' && rowing && (sel || multi.length > 1) && (
          <RowBar
            els={sel ? [sel.el] : multi}
            onPreview={(o) => viewRef.current?.previewRow(o)}
            onApply={(o, g) => {
              viewRef.current?.applyRow(o, g);
              setRowing(false);
              viewRef.current?.revealSelection(150); // que es vegi tot el que s'ha creat, no amagat sota la barra
            }}
            onClose={() => setRowing(false)}
          />
        )}
        {mode === 'idle' && !rowing && sel && (
          <ContextBar
            el={sel.el}
            activeVertex={sel.activeV}
            onPatch={(p) => viewRef.current?.updateSelected(p)}
            onDuplicate={() => viewRef.current?.duplicateSelected()}
            onDelete={() => viewRef.current?.deleteSelected()}
            onClose={() => viewRef.current?.select(null)}
            onDeleteVertex={() => viewRef.current?.deleteVertex()}
            onExtend={extend}
            groupN={sel.el.group ? elems.filter((e) => e.group === sel.el.group).length : 0}
            onSelectGroup={() => viewRef.current?.selectGroupOf(sel.el.id)}
            onRow={openRow}
          />
        )}
        {mode === 'idle' && !rowing && !sel && multi.length > 1 && (
          <MultiBar
            els={multi}
            onAll={() => viewRef.current?.selectAll()}
            onSame={() => viewRef.current?.selectSameType()}
            onArrange={(op) => viewRef.current?.arrangeSelected(op)}
            onGroup={() => viewRef.current?.groupSelected()}
            onUngroup={() => viewRef.current?.ungroupSelected()}
            onDuplicate={() => viewRef.current?.duplicateSelected()}
            onRow={openRow}
            onDelete={() => viewRef.current?.deleteSelected()}
            onClose={() => viewRef.current?.select(null)}
          />
        )}

        {summary && <SummaryPanel elems={elems} onClose={() => setSummary(false)} />}
        {exporting && project && (
          <ExportDialog project={project} elements={viewRef.current?.getElements() ?? elems} onClose={() => setExporting(false)} />
        )}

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
