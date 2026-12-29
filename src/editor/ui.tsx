import { useEffect, useRef, useState } from 'preact/hooks';
import { CATALOG, CATALOG_BY_ID, CATEGORIES, parseInput, searchCatalog, type CatalogItem, type CategoryId, type ParsedInput } from '../catalog';
import { fmt, fmtLen, useT } from '../i18n';
import type { PlanElement } from '../storage/db';
import type { DrawState } from './planView';
import { polygonArea, polylineLength } from './geometry';
import { qualityOf } from '../geo/locate';
import { buildLegend } from '../export/legend';
import type { AlignOp } from './arrange';
import { DEFAULT_ROW, MAX_NEW_ELEMENTS, MAX_PER_ROW, MAX_ROWS, clampInt, rowCopyCount, rowSteps, type RowOpts } from './row';

// ------------------------------------------------------------------ afegir: "Què hi poses?"

const dimText = (item: CatalogItem, p: ParsedInput) => {
  if (item.kind === 'line') return '—';
  if (item.kind === 'area') return '—';
  if (item.kind === 'circle') return `⌀ ${fmt(p.single ?? p.w ?? item.w, 2)} m`;
  return `${fmt(p.w ?? p.single ?? item.w, 2)} × ${fmt(p.h ?? p.single ?? item.h, 2)} m`;
};

function Swatch({ item }: { item: CatalogItem }) {
  return (
    <span class="sw" style={{ background: item.color }}>
      {item.symbol || (item.kind === 'line' ? '┈' : item.kind === 'area' ? '▱' : '')}
    </span>
  );
}

export function AddSheet({
  onChoose,
  onCancel,
  recent = [],
}: {
  onChoose: (item: CatalogItem | null, parsed: ParsedInput) => void;
  onCancel: () => void;
  /** els últims elements triats: un toc i a la llista */
  recent?: CatalogItem[];
}) {
  const { t, lang } = useT();
  const [text, setText] = useState('');
  const [cat, setCat] = useState<CategoryId>('escenari');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const parsed = parseInput(text);
  const typing = text.trim().length > 0;
  const matches = typing ? searchCatalog(parsed.text) : [];
  const list = typing ? matches : CATALOG.filter((i) => i.cat === cat);

  function enter(e: Event) {
    e.preventDefault();
    if (matches[0]) onChoose(matches[0], parsed);
    else if (parsed.text) onChoose(null, parsed);
  }

  return (
    <div class="addsheet" role="dialog" aria-label={t('addTitle')} data-testid="addsheet">
      <div class="hd">
        <strong>{t('addTitle')}</strong>
        <button class="x" onClick={onCancel} aria-label={t('cancel')}>
          ✕
        </button>
      </div>
      <form onSubmit={enter}>
        <input
          ref={input}
          data-testid="add-input"
          value={text}
          placeholder={t('addPlaceholder')}
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          enterkeyhint="done"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
        />
      </form>

      {!typing && recent.length > 0 && (
        <div class="cats recent" data-testid="recent" aria-label={t('recent')}>
          <span class="lab">{t('recent')}</span>
          {recent.map((i) => (
            <button key={i.id} data-recent={i.id} onClick={() => onChoose(i, parsed)}>
              <span class="e" style={{ background: i.color }}>
                {i.symbol || (i.kind === 'line' ? '┈' : '▱')}
              </span>
              {i.name[lang]}
            </button>
          ))}
        </div>
      )}

      {!typing && (
        <div class="cats" role="tablist" aria-label={t('addBrowse')}>
          {CATEGORIES.map((c) => (
            <button key={c.id} class={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
              {c.name[lang]}
            </button>
          ))}
        </div>
      )}

      <ul class="sugg" data-testid="sugg">
        {list.map((item) => (
          <li key={item.id}>
            <button onClick={() => onChoose(item, parsed)} data-item={item.id}>
              <Swatch item={item} />
              <span class="nm">
                {item.name[lang]}
                {parsed.qty > 1 && item.kind !== 'line' && item.kind !== 'area' && <b class="q">× {parsed.qty}</b>}
              </span>
              <span class="dim">{dimText(item, parsed)}</span>
            </button>
          </li>
        ))}
        {typing && parsed.text && (
          <li>
            <button class="custom" onClick={() => onChoose(null, parsed)} data-item="custom">
              <span class="sw" style={{ background: '#868e96' }} />
              <span class="nm">{t('addCustom', { text: parsed.text })}</span>
              <span class="dim">
                {fmt(parsed.w ?? parsed.single ?? 2, 2)} × {fmt(parsed.h ?? parsed.single ?? 2, 2)} m
              </span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ posició GPS

export type GpsState = 'wait' | 'on' | 'denied' | 'unavailable';

export function GpsChip({
  state,
  acc,
  outside,
  follow,
  offsetM,
  onFollow,
  onCalibrate,
  onResetOffset,
  onStop,
}: {
  state: GpsState;
  acc: number;
  /** metres que la posició cau fora de l'àrea capturada (0 = dins) */
  outside: number;
  follow: boolean;
  /** mida de la correcció manual aplicada (m), o null */
  offsetM: number | null;
  onFollow: () => void;
  onCalibrate: () => void;
  onResetOffset: () => void;
  onStop: () => void;
}) {
  const { t } = useT();
  const ok = state === 'on';
  const q = ok ? qualityOf(acc) : 'poor';
  const text =
    state === 'wait'
      ? t('gpsSearching')
      : state === 'denied'
        ? t('gpsDenied')
        : state === 'unavailable'
          ? t('gpsError')
          : outside > 0
            ? t('gpsOutside', { n: fmt(outside, 0) })
            : t('gpsAcc', { n: fmt(acc, 0) });
  return (
    <div class="gpschip" data-testid="gpschip" data-state={state} data-quality={q} role="status">
      <span class={`q q-${ok ? q : state === 'wait' ? 'wait' : 'poor'}`} aria-hidden="true" />
      <span class="tx" data-testid="gps-text">
        {text}
      </span>
      {ok && (
        <>
          <button class={`ic${follow ? ' on' : ''}`} onClick={onFollow} aria-label={t('gpsCenter')} title={t('gpsFollow')} data-testid="gps-follow">
            🎯
          </button>
          <button class="ic" onClick={onCalibrate} title={t('calibrate')} data-testid="gps-calibrate">
            ⌖ <span class="lbl">{t('calibrate')}</span>
          </button>
          {offsetM !== null && (
            <button class="ic on" onClick={onResetOffset} title={t('calibReset')} data-testid="gps-offset">
              {t('calibActive', { n: fmt(offsetM, 1) })} ✕
            </button>
          )}
        </>
      )}
      <button class="ic" onClick={onStop} aria-label={t('gpsOffBtn')} title={t('gpsOffBtn')} data-testid="gps-stop">
        ✕
      </button>
    </div>
  );
}

export function CalibBar({ msg, onCancel }: { msg: string; onCancel: () => void }) {
  const { t } = useT();
  return (
    <div class="floatbar pickbar" data-testid="calibbar">
      <p>{msg || t('calibHint')}</p>
      <div class="row">
        <button class="btn ghost-dark" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ triar punt

export function PickBar({
  msg,
  busy,
  onGps,
  onCenter,
  onCancel,
}: {
  msg: string;
  busy: boolean;
  onGps: () => void;
  onCenter: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  return (
    <div class="floatbar pickbar" data-testid="pickbar">
      <p>{msg || t('pickHint')}</p>
      <div class="row">
        <button class="btn" onClick={onGps} disabled={busy}>
          ⌖ {busy ? t('gpsWait') : t('pickGps')}
        </button>
        <button class="btn" onClick={onCenter}>
          ◎ {t('pickCenter')}
        </button>
        <button class="btn ghost-dark" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dibuixant una vall / cable / zona

export function DrawBar({
  st,
  msg,
  onUndo,
  onDone,
  onCancel,
}: {
  st: DrawState;
  msg: string;
  onUndo: () => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  return (
    <div class="floatbar drawbar" data-testid="drawbar">
      <p>
        <strong>{st.label}</strong> · {t('nPoints', { n: st.points })}
        {st.points >= 2 && ` · ${fmtLen(st.length)}`}
        {st.area !== null && ` · ${fmt(st.area, 0)} m²`}
        <span class="sub">{msg || t('drawHint')}</span>
      </p>
      <div class="row">
        <button class="btn" onClick={onUndo}>
          ↶ {t('undoPoint')}
        </button>
        <button class="btn primary" onClick={onDone} data-testid="btn-done">
          ✓ {t('done')}
        </button>
        <button class="btn ghost-dark" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ barra de l'element seleccionat

function NumField({
  label,
  value,
  unit,
  testid,
  onCommit,
  digits = 2,
}: {
  label: string;
  value: number;
  unit: string;
  testid: string;
  onCommit: (v: number) => void;
  /** decimals que es mostren (0 per a quantitats senceres) */
  digits?: number;
}) {
  const show = (v: number) => fmt(v, digits);
  const [txt, setTxt] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTxt(show(value));
  }, [value]);
  const commit = () => {
    const v = parseFloat(txt.replace(',', '.'));
    if (Number.isFinite(v)) onCommit(v);
    else setTxt(show(value));
  };
  return (
    <label class="field">
      <span>{label}</span>
      <input
        data-testid={testid}
        inputMode={digits === 0 ? 'numeric' : 'decimal'}
        value={txt}
        onFocus={() => (focused.current = true)}
        onInput={(e) => setTxt((e.target as HTMLInputElement).value)}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <em>{unit}</em>
    </label>
  );
}

export function ContextBar({
  el,
  activeVertex,
  onPatch,
  onDuplicate,
  onDelete,
  onClose,
  onDeleteVertex,
  onExtend,
  groupN = 0,
  onSelectGroup,
  onRow,
}: {
  el: PlanElement;
  groupN?: number;
  onSelectGroup?: () => void;
  onRow?: () => void;
  activeVertex: number | null;
  onPatch: (p: Partial<Pick<PlanElement, 'w' | 'h' | 'rot' | 'label'>>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
  onDeleteVertex: () => void;
  onExtend: () => void;
}) {
  const { t, lang } = useT();
  const [label, setLabel] = useState(el.label);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setLabel(el.label);
  }, [el.id, el.label]);

  const isShape = el.kind === 'rect' || el.kind === 'circle';
  const pts = el.points ?? [];
  const item = CATALOG_BY_ID[el.item];
  const minPts = el.kind === 'line' ? 2 : 3;

  return (
    <div class="floatbar ctxbar" data-testid="ctxbar" key={el.id}>
      <div class="row wrap">
        <label class="field grow-field">
          <span>{item ? item.name[lang] : t('label')}</span>
          <input
            data-testid="f-label"
            value={label}
            onFocus={() => (editing.current = true)}
            onInput={(e) => setLabel((e.target as HTMLInputElement).value)}
            onBlur={() => {
              editing.current = false;
              if (label !== el.label) onPatch({ label });
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>

        {el.kind === 'rect' && (
          <>
            <NumField label={t('width')} value={el.w} unit="m" testid="f-w" onCommit={(v) => onPatch({ w: v })} />
            <NumField label={t('depth')} value={el.h} unit="m" testid="f-h" onCommit={(v) => onPatch({ h: v })} />
          </>
        )}
        {el.kind === 'circle' && <NumField label={t('diameter')} value={el.w} unit="m" testid="f-w" onCommit={(v) => onPatch({ w: v })} />}
        {isShape && <NumField label={t('rotation')} value={el.rot} unit="°" testid="f-rot" onCommit={(v) => onPatch({ rot: v })} />}

        {el.kind === 'line' && (
          <span class="stat" data-testid="stat">
            {t('length')}: <b>{fmtLen(polylineLength(pts))}</b> · {t('nPoints', { n: pts.length / 2 })}
          </span>
        )}
        {el.kind === 'area' && (
          <span class="stat" data-testid="stat">
            {t('surface')}: <b>{fmt(polygonArea(pts), 0)} m²</b> · {t('perimeter')}: <b>{fmtLen(polylineLength(pts, true))}</b>
          </span>
        )}

        {!isShape && (
          <>
            <button class="btn" onClick={onExtend} data-testid="btn-extend">
              ＋ {t('addPoints')}
            </button>
            <button class="btn" onClick={onDeleteVertex} disabled={activeVertex === null || pts.length / 2 <= minPts} data-testid="btn-delvertex">
              ⌫ {t('deleteVertex')}
            </button>
          </>
        )}
        {groupN > 1 && (
          <button class="btn" onClick={onSelectGroup} title={t('selectGroup', { n: groupN })} aria-label={t('selectGroup', { n: groupN })} data-testid="btn-selgroup">
            🔗 {groupN}
          </button>
        )}
        <button class="btn" onClick={onDuplicate} data-testid="btn-dup">
          ⧉ {t('duplicate')}
        </button>
        {onRow && (
          <button class="btn" onClick={onRow} data-testid="btn-row">
            <RowIcon /> {t('row')}
          </button>
        )}
        <button class="btn danger" onClick={onDelete} data-testid="btn-del">
          🗑 {t('delete')}
        </button>
        <button class="btn ghost-dark" onClick={onClose} aria-label={t('close')}>
          ✕
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ selecció múltiple

const ALIGN_OPS: { op: AlignOp; label: 'alignLeft' | 'alignHCenter' | 'alignRight' | 'alignTop' | 'alignVMiddle' | 'alignBottom' }[] = [
  { op: 'left', label: 'alignLeft' },
  { op: 'hcenter', label: 'alignHCenter' },
  { op: 'right', label: 'alignRight' },
  { op: 'top', label: 'alignTop' },
  { op: 'vmiddle', label: 'alignVMiddle' },
  { op: 'bottom', label: 'alignBottom' },
];

/** Icones d'alinear / repartir dibuixades a mà: els símbols Unicode d'aquests no els tenen tots els Android. */
function ArrangeIcon({ kind }: { kind: AlignOp | 'hdist' | 'vdist' }) {
  const bars: Record<string, [number, number, number, number][]> = {
    left: [[5, 5, 14, 5], [5, 14, 8, 5]],
    hcenter: [[4, 5, 16, 5], [7, 14, 10, 5]],
    right: [[5, 5, 14, 5], [11, 14, 8, 5]],
    top: [[5, 5, 5, 14], [14, 5, 5, 8]],
    vmiddle: [[5, 4, 5, 16], [14, 7, 5, 10]],
    bottom: [[5, 5, 5, 14], [14, 11, 5, 8]],
    hdist: [[4, 6, 3, 12], [10.5, 6, 3, 12], [17, 6, 3, 12]],
    vdist: [[6, 4, 12, 3], [6, 10.5, 12, 3], [6, 17, 12, 3]],
  };
  const guide: Record<string, [number, number, number, number]> = {
    left: [3, 2, 3, 22],
    hcenter: [12, 2, 12, 22],
    right: [21, 2, 21, 22],
    top: [2, 3, 22, 3],
    vmiddle: [2, 12, 22, 12],
    bottom: [2, 21, 22, 21],
  };
  const g = guide[kind];
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      {g && <line x1={g[0]} y1={g[1]} x2={g[2]} y2={g[3]} stroke="currentColor" stroke-width="2" stroke-linecap="round" />}
      {bars[kind].map((b, i) => (
        <rect key={i} x={b[0]} y={b[1]} width={b[2]} height={b[3]} rx="1" fill="currentColor" />
      ))}
    </svg>
  );
}

export function MultiBar({
  els,
  onAll,
  onSame,
  onArrange,
  onGroup,
  onUngroup,
  onDuplicate,
  onRow,
  onDelete,
  onClose,
}: {
  els: PlanElement[];
  onRow?: () => void;
  onAll: () => void;
  onSame: () => void;
  onArrange: (op: AlignOp | 'hdist' | 'vdist') => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const groups = new Set(els.map((e) => e.group).filter(Boolean));
  const anyGroup = groups.size > 0;
  const oneWholeGroup = groups.size === 1 && els.every((e) => e.group);
  // un grup es mou sencer: per alinear o repartir compten com a una sola peça
  const pieces = groups.size + els.filter((e) => !e.group).length;
  return (
    <div class="floatbar multibar" data-testid="multibar">
      <p class="mhead">
        <b data-testid="multi-count">{t('nSelected', { n: els.length })}</b>
        {anyGroup && <span class="sub1"> · 🔗 {groups.size}</span>}
        <span class="sub1 mhint"> · {t('multiHint')}</span>
      </p>
      <div class="row wrap">
        <button class="btn" onClick={onAll} data-testid="m-all">
          {t('selAll')}
        </button>
        <button class="btn" onClick={onSame} data-testid="m-same">
          {t('selSame')}
        </button>
        <button class={`btn${open ? ' on' : ''}`} onClick={() => setOpen(!open)} disabled={pieces < 2} aria-expanded={open} data-testid="m-arrange">
          ⇅ {t('arrange')}
        </button>
        {!oneWholeGroup && (
          <button class="btn" onClick={onGroup} data-testid="m-group">
            🔗 {t('group')}
          </button>
        )}
        {anyGroup && (
          <button class="btn" onClick={onUngroup} data-testid="m-ungroup">
            🔓 {t('ungroup')}
          </button>
        )}
        <button class="btn" onClick={onDuplicate} data-testid="m-dup">
          ⧉ {t('duplicate')}
        </button>
        {onRow && (
          <button class="btn" onClick={onRow} data-testid="m-row">
            <RowIcon /> {t('row')}
          </button>
        )}
        <button class="btn danger" onClick={onDelete} data-testid="m-del">
          🗑 {t('delete')}
        </button>
        <button class="btn ghost-dark" onClick={onClose} aria-label={t('close')} data-testid="m-close">
          ✕
        </button>
      </div>
      {open && pieces >= 2 && (
        <div class="row arrange" role="group" aria-label={t('arrange')}>
          {ALIGN_OPS.map(({ op, label }) => (
            <button key={op} class="btn ico" onClick={() => onArrange(op)} title={t(label)} aria-label={t(label)} data-testid={`m-align-${op}`}>
              <ArrangeIcon kind={op} />
            </button>
          ))}
          <span class="sep" />
          <button class="btn ico" onClick={() => onArrange('hdist')} disabled={pieces < 3} title={t('distH')} aria-label={t('distH')} data-testid="m-dist-h">
            <ArrangeIcon kind="hdist" />
          </button>
          <button class="btn ico" onClick={() => onArrange('vdist')} disabled={pieces < 3} title={t('distV')} aria-label={t('distV')} data-testid="m-dist-v">
            <ArrangeIcon kind="vdist" />
          </button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ duplicar en fila

/** Tres peces en fila amb una fletxa; dibuixada a mà per no dependre dels símbols del dispositiu. */
function RowIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" class="ico" style={{ verticalAlign: '-5px' }}>
      <rect x="2" y="8" width="5" height="8" rx="1" fill="currentColor" />
      <rect x="9.5" y="8" width="5" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.2 1.6" />
      <rect x="17" y="8" width="5" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.2 1.6" />
    </svg>
  );
}

/** Opcions que es recorden mentre l'app està oberta: sovint se'n fan diverses de seguides (files de cadires). */
let lastRow: RowOpts = { ...DEFAULT_ROW };

const DIRS: { angle: number; arrow: string; label: 'rowDirRight' | 'rowDirDown' | 'rowDirLeft' | 'rowDirUp'; id: string }[] = [
  { angle: 0, arrow: '→', label: 'rowDirRight', id: 'r' },
  { angle: 90, arrow: '↓', label: 'rowDirDown', id: 'd' },
  { angle: 180, arrow: '←', label: 'rowDirLeft', id: 'l' },
  { angle: 270, arrow: '↑', label: 'rowDirUp', id: 'u' },
];
const normAngle = (a: number) => ((Math.round(a * 10) / 10) % 360 + 360) % 360;

export function RowBar({
  els,
  onPreview,
  onApply,
  onClose,
}: {
  /** el que es copia: l'element o la selecció, tal com és ara (si es mou, l'esbós el segueix) */
  els: PlanElement[];
  onPreview: (o: RowOpts | null) => void;
  onApply: (o: RowOpts, groupAll: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [o, setO] = useState<RowOpts>(lastRow);
  const hasGroup = els.some((e) => e.group);
  const [groupAll, setGroupAll] = useState(true);
  const set = (p: Partial<RowOpts>) =>
    setO((cur) => {
      const n = { ...cur, ...p };
      lastRow = n;
      return n;
    });

  const total = rowCopyCount(els.length, o);
  const tooMany = total > MAX_NEW_ELEMENTS;
  const ok = total > 0 && !tooMany;
  const steps = rowSteps(els, o);
  const stepTxt = o.rows > 1 ? `${fmt(steps.along, 2)} × ${fmt(steps.across, 2)} m` : `${fmt(steps.along, 2)} m`;
  // si és un sol objecte girat, la fila pot seguir el seu gir (una carpa torçada, una fila de cadires en diagonal)
  const own = els.length === 1 && (els[0].kind === 'rect' || els[0].kind === 'circle') ? els[0] : null;

  // l'esbós es redibuixa amb cada canvi i també si l'element se sap que s'ha mogut
  const key = JSON.stringify(els.map((e) => [e.id, e.x, e.y, e.w, e.h, e.rot, e.points]));
  useEffect(() => {
    onPreview(o);
  }, [o, key]);
  useEffect(() => () => onPreview(null), []);

  return (
    <div class="floatbar rowbar" role="dialog" aria-label={t('rowTitle')} data-testid="rowbar">
      <p class="mhead">
        <b>{t('rowTitle')}</b>
        <span class="sub1" data-testid="row-step">
          {' · '}
          {t('rowStep', { n: stepTxt })}
        </span>
      </p>
      <div class="row wrap">
        <NumField label={t('rowPerRow')} value={o.perRow} unit="" digits={0} testid="row-per" onCommit={(v) => set({ perRow: clampInt(v, 1, MAX_PER_ROW) })} />
        <NumField label={t('rowRows')} value={o.rows} unit="" digits={0} testid="row-rows" onCommit={(v) => set({ rows: clampInt(v, 1, MAX_ROWS) })} />
        <NumField label={t('rowGap')} value={o.gap} unit="m" testid="row-gap" onCommit={(v) => set({ gap: Math.max(0, Math.min(1000, v)) })} />
        {o.rows > 1 && <NumField label={t('rowRowGap')} value={o.rowGap} unit="m" testid="row-rowgap" onCommit={(v) => set({ rowGap: Math.max(0, Math.min(1000, v)) })} />}
        <div class="dirs" role="group" aria-label={t('rowDir')}>
          {DIRS.map((d) => (
            <button key={d.id} class={`btn ico${normAngle(o.angle) === d.angle ? ' on' : ''}`} onClick={() => set({ angle: d.angle })} title={t(d.label)} aria-label={t(d.label)} aria-pressed={normAngle(o.angle) === d.angle} data-testid={`row-dir-${d.id}`}>
              {d.arrow}
            </button>
          ))}
        </div>
        <NumField label={t('rowDir')} value={normAngle(o.angle)} unit="°" digits={1} testid="row-angle" onCommit={(v) => Number.isFinite(v) && set({ angle: normAngle(v) })} />
        {own && own.rot !== 0 && (
          <button class="btn" onClick={() => set({ angle: normAngle(own.rot) })} data-testid="row-dir-own">
            ∠ {t('rowDirEl')}
          </button>
        )}
      </div>
      <div class="row wrap rowfoot">
        {!hasGroup && (
          <label class="check">
            <input type="checkbox" checked={groupAll} onChange={(e) => setGroupAll((e.target as HTMLInputElement).checked)} data-testid="row-group" /> {t('rowGroup')}
          </label>
        )}
        <span class="grow" />
        {!ok && (
          <span class="sub1 warn" data-testid="row-warn">
            {tooMany ? t('rowTooMany', { n: MAX_NEW_ELEMENTS }) : t('rowNone')}
          </span>
        )}
        <button class="btn" onClick={onClose} data-testid="row-cancel">
          {t('cancel')}
        </button>
        <button class="btn primary" disabled={!ok} onClick={() => ok && onApply(o, groupAll && !hasGroup)} data-testid="row-make">
          {total === 1 ? t('rowMake1') : t('rowMake', { n: ok ? total : '…' })}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ resum

export function SummaryPanel({ elems, onClose }: { elems: PlanElement[]; onClose: () => void }) {
  const { t, lang } = useT();
  const list = buildLegend(elems, lang);
  const total = elems.length;

  return (
    <div class="info summary" role="dialog" data-testid="summary">
      <h3>{t('summary')}</h3>
      {list.length === 0 ? (
        <p class="muted">{t('summaryEmpty')}</p>
      ) : (
        <table>
          <tbody>
            {list.map((r) => (
              <tr key={r.key}>
                <td>
                  <span class="dot" style={{ background: r.color }} /> {r.symbol} {r.name}
                </td>
                <td class="n">
                  {r.length > 0 ? fmtLen(r.length) : r.area > 0 ? `${fmt(r.area, 0)} m²` : `× ${r.count}`}
                  {(r.length > 0 || r.area > 0) && r.count > 1 && <small> ({r.count})</small>}
                </td>
              </tr>
            ))}
            <tr class="tot">
              <td>{t('total')}</td>
              <td class="n">{total}</td>
            </tr>
          </tbody>
        </table>
      )}
      <button class="btn" onClick={onClose}>
        {t('close')}
      </button>
    </div>
  );
}
