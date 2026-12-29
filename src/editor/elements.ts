import Konva from 'konva';
import type { PlanElement } from '../storage/db';
import { CATALOG_BY_ID } from '../catalog';
import { fmt } from '../i18n';
import {
  hitElement,
  minPoints,
  normDeg,
  polygonArea,
  polygonCentroid,
  polylineLength,
  snapStep,
  snapTo,
  type Pt,
} from './geometry';
import { alignDeltas, distributeDeltas, groupMates, intersectsBox, type AlignOp, type Box } from './arrange';
import { buildRow, rowOffsets, rowOk, type RowOpts } from './row';

const ACCENT = '#e8590c'; // eines de mesura / dibuix
const SEL = '#1c7ed6'; // selecció
const FONT_SYM = 'system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const FONT_TXT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** índex de vèrtex guardat a una manilla */
const viOf = (n: Konva.Node) => n.getAttr('vi') as number | undefined;

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function darken(hex: string, f = 0.62): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * f);
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export interface DrawState {
  kind: 'line' | 'area';
  label: string;
  points: number;
  length: number;
  area: number | null;
  /** hi ha prou punts per acabar */
  ok: boolean;
}

export interface ElementsHooks {
  /** canvia la selecció o les dades de l'element seleccionat (també mentre s'arrossega) */
  onSelect(el: PlanElement | null, activeVertex: number | null): void;
  /** després de cada edició completa: aquí s'hi enganxa l'historial i el desat */
  onCommit(els: PlanElement[]): void;
  onDraw(s: DrawState | null): void;
  /** canvia la selecció múltiple (llista buida = ja no n'hi ha); també després d'editar-la */
  onMulti?(els: PlanElement[]): void;
}

export interface ElementsCtx {
  stage: Konva.Stage;
  elLayer: Konva.Layer;
  hLayer: Konva.Layer;
  snapOn: () => boolean;
  newId: () => string;
}

interface Rec {
  data: PlanElement;
  body: Konva.Shape;
  ui: Konva.Group;
  sym: Konva.Text;
  lbl: Konva.Text;
}

export type ElementsApi = ReturnType<typeof createElements>;

export function createElements(ctx: ElementsCtx, hooks: ElementsHooks) {
  const { stage, elLayer, hLayer } = ctx;
  const scale = () => stage.scaleX();

  // capes de dibuix: zones a sota, objectes al mig, línies a sobre, textos al capdamunt
  const gAreas = new Konva.Group();
  const gObjs = new Konva.Group();
  const gLines = new Konva.Group();
  const gUi = new Konva.Group({ listening: false });
  elLayer.add(gAreas, gObjs, gLines, gUi);

  const tr = new Konva.Transformer({
    rotateEnabled: true,
    rotationSnaps: Array.from({ length: 24 }, (_, i) => i * 15),
    rotationSnapTolerance: 4,
    rotateAnchorOffset: 36,
    anchorSize: 22,
    anchorCornerRadius: 11,
    anchorStroke: SEL,
    anchorFill: '#fff',
    anchorStrokeWidth: 2.5,
    borderStroke: SEL,
    borderStrokeWidth: 2,
    flipEnabled: false,
    ignoreStroke: true,
    // mai més petit que 6 px a pantalla (però deixa créixer els que ja són petits)
    boundBoxFunc: (o, n) => ((n.width < 6 && n.width < o.width) || (n.height < 6 && n.height < o.height) ? o : n),
  });
  const handleGroup = new Konva.Group();
  const segGroup = new Konva.Group({ listening: false });
  const pin = new Konva.Group({ visible: false, listening: false });
  const drawGroup = new Konva.Group({ listening: false });
  hLayer.add(tr, handleGroup, segGroup, pin, drawGroup);

  // pin (punt triat per afegir)
  pin.add(
    new Konva.Circle({ radius: 14, stroke: '#fff', strokeWidth: 5, strokeScaleEnabled: false }),
    new Konva.Circle({ radius: 14, stroke: ACCENT, strokeWidth: 3, strokeScaleEnabled: false }),
    new Konva.Line({ points: [-7, 0, 7, 0], stroke: ACCENT, strokeWidth: 3, strokeScaleEnabled: false }),
    new Konva.Line({ points: [0, -7, 0, 7], stroke: ACCENT, strokeWidth: 3, strokeScaleEnabled: false }),
  );

  const recs = new Map<string, Rec>();
  let order: string[] = [];
  let selId: string | null = null;
  let activeV: number | null = null;
  /** ids de la selecció múltiple (≥ 2); si hi ha un element sol seleccionat, és `selId` i això és buit */
  let multi: string[] = [];
  /** arrossegament d'una selecció múltiple: l'element que es toca guia i la resta el segueix */
  let groupDrag: { lead: Rec; starts: Map<string, Pt> } | null = null;
  /** eina «selecciona»: es tria, no s'edita; les nanses d'un sol element només estorbarien en tocar-ne els veïns */
  let selectMode = false;

  const redraw = () => {
    elLayer.batchDraw();
    hLayer.batchDraw();
  };

  // ---------------------------------------------------------------- nodes
  const styleOf = (el: PlanElement) => {
    const item = CATALOG_BY_ID[el.item];
    return { color: el.color ?? item?.color ?? '#868e96', symbol: item?.symbol ?? '', line: item?.line };
  };

  function makeBody(el: PlanElement): Konva.Shape {
    const { color, line } = styleOf(el);
    const common = { name: 'body', strokeScaleEnabled: false, draggable: false };
    if (el.kind === 'rect') {
      return new Konva.Rect({
        ...common,
        x: el.x,
        y: el.y,
        width: el.w,
        height: el.h,
        offsetX: el.w / 2,
        offsetY: el.h / 2,
        rotation: el.rot,
        fill: rgba(color, 0.82),
        stroke: darken(color),
        strokeWidth: 1.5,
      });
    }
    if (el.kind === 'circle') {
      return new Konva.Ellipse({
        ...common,
        x: el.x,
        y: el.y,
        radiusX: el.w / 2,
        radiusY: el.h / 2,
        rotation: el.rot,
        fill: rgba(color, 0.82),
        stroke: darken(color),
        strokeWidth: 1.5,
      });
    }
    const area = el.kind === 'area';
    return new Konva.Line({
      ...common,
      points: el.points ?? [],
      closed: area,
      stroke: area ? color : color,
      strokeWidth: area ? 2.5 : (line?.width ?? 3),
      dash: area ? [12, 6] : line?.dash,
      fill: area ? rgba(color, 0.16) : undefined,
      lineCap: 'round',
      lineJoin: 'round',
      hitStrokeWidth: 26,
    });
  }

  /** Torna a posar el node d'acord amb `data` (després d'un escalat, undo…). */
  function applyData(rec: Rec) {
    const d = rec.data;
    const b = rec.body;
    if (d.kind === 'rect') {
      const r = b as Konva.Rect;
      r.setAttrs({ x: d.x, y: d.y, width: d.w, height: d.h, offsetX: d.w / 2, offsetY: d.h / 2, rotation: d.rot, scaleX: 1, scaleY: 1 });
    } else if (d.kind === 'circle') {
      (b as Konva.Ellipse).setAttrs({ x: d.x, y: d.y, radiusX: d.w / 2, radiusY: d.h / 2, rotation: d.rot, scaleX: 1, scaleY: 1 });
    } else {
      (b as Konva.Line).setAttrs({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, points: d.points ?? [] });
    }
  }

  function liveDims(rec: Rec): { w: number; h: number } {
    const b = rec.body;
    const sx = Math.abs(b.scaleX());
    const sy = Math.abs(b.scaleY());
    if (rec.data.kind === 'rect') return { w: (b as Konva.Rect).width() * sx, h: (b as Konva.Rect).height() * sy };
    const e = b as Konva.Ellipse;
    return { w: e.radiusX() * 2 * sx, h: e.radiusY() * 2 * sy };
  }

  /** Dades actuals llegides del node (inclou un arrossegament o escalat en curs). */
  function readData(rec: Rec): PlanElement {
    const d: PlanElement = { ...rec.data };
    const b = rec.body;
    if (d.kind === 'rect' || d.kind === 'circle') {
      const { w, h } = liveDims(rec);
      d.w = r3(w);
      d.h = d.kind === 'circle' ? d.w : r3(h);
      d.x = r3(b.x());
      d.y = r3(b.y());
      d.rot = normDeg(b.rotation());
    } else {
      const pts = rec.data.points ?? [];
      if (b.rotation() === 0 && b.scaleX() === 1 && b.scaleY() === 1) {
        const ox = b.x();
        const oy = b.y();
        d.points = pts.map((v, i) => r3(v + (i % 2 === 0 ? ox : oy)));
      } else {
        // girada amb una selecció múltiple: es passa pel mateix gir que el node
        const tf = b.getTransform();
        const out: number[] = [];
        for (let i = 0; i + 1 < pts.length; i += 2) {
          const q = tf.point({ x: pts[i], y: pts[i + 1] });
          out.push(r3(q.x), r3(q.y));
        }
        d.points = out;
      }
    }
    return d;
  }

  const groupOf = (k: PlanElement['kind']) => (k === 'area' ? gAreas : k === 'line' ? gLines : gObjs);

  function createRec(el: PlanElement): Rec {
    const data: PlanElement = { ...el, points: el.points ? [...el.points] : undefined };
    const body = makeBody(data);
    const ui = new Konva.Group({ listening: false });
    const sym = new Konva.Text({ fontFamily: FONT_SYM, listening: false });
    const lbl = new Konva.Text({
      fontFamily: FONT_TXT,
      fontSize: 12.5,
      fontStyle: 'bold',
      fill: '#1d1b19',
      stroke: '#ffffff',
      strokeWidth: 3.5,
      fillAfterStrokeEnabled: true,
      lineJoin: 'round',
      listening: false,
    });
    ui.add(sym, lbl);
    groupOf(data.kind).add(body);
    gUi.add(ui);
    const rec: Rec = { data, body, ui, sym, lbl };

    const isLine = data.kind === 'line' || data.kind === 'area';
    // Les posicions de sortida es prenen en tocar, no en començar l'arrossegament: quan Konva avisa de
    // «dragstart» ja ha mogut aquest element els píxels d'umbral i els altres quedarien endarrerits.
    let pressStarts: Map<string, Pt> | null = null;
    body.on('pointerdown', () => {
      pressStarts = multi.includes(data.id) ? new Map(multi.map((id) => [id, { x: recs.get(id)!.body.x(), y: recs.get(id)!.body.y() }])) : null;
    });
    body.on('dragstart', () => {
      if (!pressStarts || !multi.includes(data.id)) return;
      groupDrag = { lead: rec, starts: pressStarts };
    });
    body.on('dragmove', () => {
      const step = snapStep(scale());
      if (ctx.snapOn()) body.position({ x: snapTo(body.x(), step), y: snapTo(body.y(), step) });
      if (groupDrag && groupDrag.lead === rec) {
        const s0 = groupDrag.starts.get(data.id)!;
        const dx = body.x() - s0.x;
        const dy = body.y() - s0.y;
        for (const [id, st] of groupDrag.starts) {
          const o = id === data.id ? undefined : recs.get(id);
          if (!o) continue;
          o.body.position({ x: st.x + dx, y: st.y + dy });
          layout(o);
        }
        layout(rec);
        tr.forceUpdate();
        redraw();
        return;
      }
      if (isLine) {
        refreshHandlePositions(rec);
        updateSegLabels(rec);
      }
      layout(rec);
      emitSoon();
    });
    body.on('dragend', () => {
      if (groupDrag && groupDrag.lead === rec) {
        groupDrag = null;
        for (const id of multi) {
          const o = recs.get(id);
          if (o) {
            bake(o);
            layout(o);
          }
        }
        tr.forceUpdate();
        commit();
        emitMulti();
        return;
      }
      bake(rec);
      if (isLine && selId === rec.data.id) buildHandles(rec);
      layout(rec);
      commit();
      emitSelect();
    });
    body.on('transform', () => {
      layout(rec);
      emitSoon();
    });
    body.on('transformend', () => {
      if (multi.length) return finishMultiTransform(); // un sol desat per a tota la selecció
      bake(rec);
      fitTransformer();
      layout(rec);
      commit();
      emitSelect();
    });
    applyData(rec);
    return rec;
  }

  function bake(rec: Rec) {
    rec.data = readData(rec);
    applyData(rec);
  }

  function destroyRec(rec: Rec) {
    rec.body.destroy();
    rec.ui.destroy();
  }

  // ---------------------------------------------------------------- etiquetes (símbol + nom)
  /** Símbol i nom mantenen la mida a pantalla; s'amaguen si l'element és massa petit. */
  function layout(rec: Rec) {
    const sc = scale();
    const d = rec.data;
    if (d.kind === 'line') {
      rec.ui.visible(false);
      return;
    }
    const sel = d.id === selId || multi.includes(d.id);
    const style = styleOf(d);
    let cx: number;
    let cy: number;
    let pxMin: number;
    let pxMax: number;
    let name = d.label;

    if (d.kind === 'area') {
      const pts = readData(rec).points ?? [];
      const c = polygonCentroid(pts);
      const xs = pts.filter((_, i) => i % 2 === 0);
      const ys = pts.filter((_, i) => i % 2 === 1);
      cx = c.x;
      cy = Math.min(...ys); // el nom d'una zona va a dalt: al mig taparia el que hi ha dins
      const bw = (Math.max(...xs) - Math.min(...xs)) * sc;
      const bh = (Math.max(...ys) - Math.min(...ys)) * sc;
      pxMin = Math.min(bw, bh);
      pxMax = Math.max(bw, bh);
      if (pts.length >= 6) name = `${d.label} · ${fmt(polygonArea(pts), 0)} m²`;
    } else {
      cx = rec.body.x();
      cy = rec.body.y();
      const dm = liveDims(rec);
      pxMin = Math.min(dm.w, dm.h) * sc;
      pxMax = Math.max(dm.w, dm.h) * sc;
    }

    const symPx = Math.min(34, pxMin * 0.55);
    const showSym = !!style.symbol && symPx >= 12 && d.kind !== 'area';
    const showLbl = !!name && ((pxMax >= 60 && pxMin >= 14) || (sel && pxMax >= 24));

    rec.ui.setAttrs({ x: cx, y: cy, scaleX: 1 / sc, scaleY: 1 / sc, visible: showSym || showLbl });
    rec.sym.visible(showSym);
    rec.lbl.visible(showLbl);
    if (showSym) {
      rec.sym.fontSize(Math.max(12, symPx)).text(style.symbol);
      rec.sym.offset({ x: rec.sym.width() / 2, y: rec.sym.height() / 2 });
    }
    if (showLbl) {
      rec.lbl.text(name);
      rec.lbl.offset({ x: rec.lbl.width() / 2, y: rec.lbl.height() / 2 });
    }
    if (showSym && showLbl) {
      const gap = 3;
      const total = rec.sym.height() + gap + rec.lbl.height();
      rec.sym.y(-total / 2 + rec.sym.height() / 2);
      rec.lbl.y(total / 2 - rec.lbl.height() / 2);
    } else {
      rec.sym.y(0);
      rec.lbl.y(d.kind === 'area' && showLbl ? rec.lbl.height() / 2 + 8 : 0);
    }
  }

  const layoutAll = () => recs.forEach(layout);

  // ---------------------------------------------------------------- longituds dels trams
  const segPool: Konva.Text[] = [];
  function showSegLabels(pts: number[], closed: boolean) {
    const sc = scale();
    const n = pts.length / 2;
    const count = n < 2 ? 0 : closed && n > 2 ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % n;
      const len = Math.hypot(pts[2 * j] - pts[2 * i], pts[2 * j + 1] - pts[2 * i + 1]);
      let t = segPool[i];
      if (!t) {
        t = new Konva.Text({
          fontFamily: FONT_TXT,
          fontSize: 12,
          fontStyle: 'bold',
          fill: '#1d1b19',
          stroke: '#fff',
          strokeWidth: 3.5,
          fillAfterStrokeEnabled: true,
          lineJoin: 'round',
          listening: false,
        });
        segPool[i] = t;
        segGroup.add(t);
      }
      const show = len * sc >= 44;
      t.visible(show);
      if (show) {
        t.text(`${fmt(len, 1)} m`);
        t.offset({ x: t.width() / 2, y: t.height() + 8 });
        t.position({ x: (pts[2 * i] + pts[2 * j]) / 2, y: (pts[2 * i + 1] + pts[2 * j + 1]) / 2 });
        t.scale({ x: 1 / sc, y: 1 / sc });
      }
    }
    for (let i = count; i < segPool.length; i++) segPool[i]?.visible(false);
  }
  const hideSegLabels = () => segPool.forEach((t) => t.visible(false));

  function updateSegLabels(rec: Rec) {
    showSegLabels(readData(rec).points ?? [], rec.data.kind === 'area');
  }

  // ---------------------------------------------------------------- manetes de vèrtexs (línies i àrees)
  let mids: { node: Konva.Circle; i: number }[] = [];

  function clearHandles() {
    handleGroup.destroyChildren();
    mids = [];
    hideSegLabels();
  }

  function buildHandles(rec: Rec) {
    clearHandles();
    const pts = rec.data.points ?? [];
    const n = pts.length / 2;
    const closed = rec.data.kind === 'area';
    const sc = scale();
    const segs = closed ? n : n - 1;

    // "+" al mig de cada tram: un toc hi afegeix un vèrtex
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const m = new Konva.Circle({
        x: (pts[2 * i] + pts[2 * j]) / 2,
        y: (pts[2 * i + 1] + pts[2 * j + 1]) / 2,
        radius: 8,
        fill: 'rgba(255,255,255,0.9)',
        stroke: SEL,
        strokeWidth: 2,
        strokeScaleEnabled: false,
        listening: false,
        scaleX: 1 / sc,
        scaleY: 1 / sc,
      });
      handleGroup.add(m);
      mids.push({ node: m, i });
    }
    for (let i = 0; i < n; i++) {
      const h = new Konva.Circle({
        x: pts[2 * i],
        y: pts[2 * i + 1],
        radius: 11,
        fill: i === activeV ? ACCENT : '#fff',
        stroke: SEL,
        strokeWidth: 3,
        strokeScaleEnabled: false,
        hitStrokeWidth: 26,
        draggable: true,
        name: 'handle',
        scaleX: 1 / sc,
        scaleY: 1 / sc,
      });
      h.setAttr('vi', i);
      h.on('dragmove', () => {
        const step = snapStep(scale());
        let x = h.x();
        let y = h.y();
        if (ctx.snapOn()) {
          x = snapTo(x, step);
          y = snapTo(y, step);
          h.position({ x, y });
        }
        // mentre s'arrossega un vèrtex la línia no té desplaçament: les manetes són coordenades del món
        const p = rec.data.points!;
        p[2 * i] = r3(x);
        p[2 * i + 1] = r3(y);
        (rec.body as Konva.Line).points(p);
        refreshMids(rec);
        updateSegLabels(rec);
        layout(rec);
        emitSoon();
      });
      h.on('dragend', () => {
        commit();
        emitSelect();
      });
      handleGroup.add(h);
    }
    updateSegLabels(rec);
  }

  function refreshMids(rec: Rec) {
    const pts = rec.data.points ?? [];
    const n = pts.length / 2;
    for (const { node, i } of mids) {
      const j = (i + 1) % n;
      node.position({ x: (pts[2 * i] + pts[2 * j]) / 2, y: (pts[2 * i + 1] + pts[2 * j + 1]) / 2 });
    }
  }

  /** Mentre s'arrossega TOTA la línia, les manetes la segueixen. */
  function refreshHandlePositions(rec: Rec) {
    const ox = rec.body.x();
    const oy = rec.body.y();
    const pts = rec.data.points ?? [];
    handleGroup.getChildren().forEach((c) => {
      const vi = viOf(c);
      if (vi !== undefined) c.position({ x: pts[2 * vi] + ox, y: pts[2 * vi + 1] + oy });
    });
    const n = pts.length / 2;
    for (const { node, i } of mids) {
      const j = (i + 1) % n;
      node.position({ x: (pts[2 * i] + pts[2 * j]) / 2 + ox, y: (pts[2 * i + 1] + pts[2 * j + 1]) / 2 + oy });
    }
  }

  // ---------------------------------------------------------------- selecció
  let emitPending = false;
  function emitSoon() {
    if (emitPending) return;
    emitPending = true;
    requestAnimationFrame(() => {
      emitPending = false;
      emitSelect();
    });
  }
  function emitSelect() {
    const rec = selId ? recs.get(selId) : undefined;
    hooks.onSelect(rec ? readData(rec) : null, activeV);
  }

  /**
   * Els ancoratges fan 22 px: en un element petit a pantalla (un generador a zoom lluny) el taparien
   * del tot i en prémer-ne el centre redimensionaries en lloc d'arrossegar. Per això, quan l'element és
   * petit, l'envoltem amb un marge i només deixem les cantonades; en acostar el zoom torna al normal.
   */
  function fitTransformer() {
    if (multi.length) return;
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec || (rec.data.kind !== 'rect' && rec.data.kind !== 'circle')) return;
    const sc = scale();
    const minPx = Math.min(rec.data.w, rec.data.h) * sc;
    tr.padding(Math.round(Math.max(0, Math.min(18, 18 - minPx / 3))));
    const corners: ('top-left' | 'top-right' | 'bottom-left' | 'bottom-right')[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    const sides: ('top-center' | 'middle-left' | 'middle-right' | 'bottom-center')[] = ['top-center', 'middle-left', 'middle-right', 'bottom-center'];
    tr.enabledAnchors(rec.data.kind === 'circle' || minPx < 40 ? corners : [...corners, ...sides]);
  }

  function select(id: string | null) {
    if (multi.length) clearMulti();
    if (id && !recs.has(id)) id = null;
    if (id === selId) return;
    const prev = selId ? recs.get(selId) : undefined;
    if (prev) prev.body.draggable(false);
    tr.nodes([]);
    clearHandles();
    activeV = null;
    selId = id;
    const rec = id ? recs.get(id) : undefined;
    if (rec) {
      rec.body.draggable(true);
      if (rec.data.kind === 'rect' || rec.data.kind === 'circle') {
        tr.padding(0);
        tr.keepRatio(rec.data.kind === 'circle');
        applyTransformerMode();
        tr.nodes([rec.body]);
        fitTransformer();
      } else {
        buildHandles(rec);
      }
      layout(rec);
    }
    if (prev) layout(prev);
    emitSelect();
    redraw();
  }

  // ---------------------------------------------------------------- selecció múltiple i grups
  /** Un element sol: mida i gir (però amb l'eina «selecciona», cap nansa); diversos: només gir (la mida es deformaria). */
  function applyTransformerMode() {
    const several = multi.length > 0;
    tr.resizeEnabled(!several && !selectMode);
    tr.rotateEnabled(several || !selectMode);
    tr.forceUpdate();
  }
  function setSelectMode(on: boolean) {
    selectMode = on;
    applyTransformerMode();
    hLayer.batchDraw();
  }
  const selectedIds = () => (selId ? [selId] : [...multi]);
  const typeKey = (d: PlanElement) => (d.item === 'custom' ? `custom:${d.label}` : d.item);
  const matesOf = (id: string) =>
    groupMates(
      order.map((i) => recs.get(i)!.data),
      id,
    );

  function emitMulti() {
    hooks.onMulti?.(multi.map((id) => readData(recs.get(id)!)));
  }

  function clearMulti() {
    if (!multi.length) return;
    const old = multi;
    multi = [];
    groupDrag = null;
    tr.nodes([]);
    for (const id of old) {
      const r = recs.get(id);
      if (r) {
        r.body.draggable(false);
        layout(r);
      }
    }
    hooks.onMulti?.([]);
    redraw();
  }

  /** Selecciona diversos elements alhora; amb 0 o 1 és la selecció normal. */
  function selectMany(ids: string[]) {
    const list = [...new Set(ids)].filter((id) => recs.has(id));
    if (list.length < 2) return select(list[0] ?? null);
    select(null); // desfà la selecció simple o l'altra múltiple
    multi = list;
    for (const id of list) recs.get(id)!.body.draggable(true);
    // en grup només es mou i es gira: canviar la mida de tot alhora deformaria mides reals (carpes, escenaris…)
    tr.keepRatio(true);
    tr.padding(8);
    applyTransformerMode();
    tr.nodes(list.map((id) => recs.get(id)!.body));
    for (const id of list) layout(recs.get(id)!);
    emitMulti();
    redraw();
  }

  /**
   * Toc normal sobre el plànol. Un element amb grup selecciona tot el grup; tocar un membre d'una selecció
   * l'aïlla per editar-lo sol, i tocar-lo un altre cop torna al grup.
   */
  function tapSelect(id: string | null) {
    if (!id) return select(null);
    const mates = matesOf(id);
    if (multi.includes(id)) return select(id);
    selectMany(mates);
  }

  /** Mode «selecciona»: tocar afegeix o treu l'element (i tot el seu grup). */
  function toggleWithGroup(id: string) {
    const mates = matesOf(id);
    const cur = selectedIds();
    const allIn = mates.every((m) => cur.includes(m));
    selectMany(allIn ? cur.filter((m) => !mates.includes(m)) : [...cur, ...mates]);
  }

  function selectAll() {
    selectMany(order.slice());
  }

  /** Tots els elements dels mateixos tipus que els seleccionats. */
  function selectSameType() {
    const keys = new Set(selectedIds().map((id) => typeKey(recs.get(id)!.data)));
    if (keys.size) selectMany(order.filter((id) => keys.has(typeKey(recs.get(id)!.data))));
  }

  /** Recuadre de selecció (en metres): afegeix el que toca, amb els seus grups. */
  function selectInRect(box: Box, additive = true) {
    const ids = new Set(additive ? selectedIds() : []);
    for (const id of order) {
      if (!intersectsBox(recs.get(id)!.data, box)) continue;
      for (const m of matesOf(id)) ids.add(m);
    }
    selectMany([...ids]);
  }

  /** Després de girar la selecció múltiple: una sola vegada per a tots els nodes. */
  let multiPending = false;
  function finishMultiTransform() {
    if (multiPending) return;
    multiPending = true;
    queueMicrotask(() => {
      multiPending = false;
      for (const id of multi) {
        const r = recs.get(id);
        if (r) {
          bake(r);
          layout(r);
        }
      }
      tr.forceUpdate();
      commit();
      emitMulti();
    });
  }

  function groupSelected(): boolean {
    if (multi.length < 2) return false;
    const gid = ctx.newId();
    for (const id of multi) {
      const r = recs.get(id)!;
      r.data = { ...readData(r), group: gid };
      bake(r);
    }
    commit();
    emitMulti();
    return true;
  }

  function ungroupSelected(): boolean {
    let changed = false;
    for (const id of selectedIds()) {
      const r = recs.get(id)!;
      if (!r.data.group) continue;
      const d = readData(r);
      delete d.group;
      r.data = d;
      bake(r);
      changed = true;
    }
    if (!changed) return false;
    commit();
    if (multi.length) emitMulti();
    else emitSelect();
    return true;
  }

  function moveRec(rec: Rec, dx: number, dy: number) {
    const d = readData(rec);
    if (d.kind === 'rect' || d.kind === 'circle') {
      d.x = r3(d.x + dx);
      d.y = r3(d.y + dy);
    } else {
      d.points = (d.points ?? []).map((v, i) => r3(v + (i % 2 === 0 ? dx : dy)));
    }
    rec.data = d;
    applyData(rec);
    layout(rec);
  }

  /** Alinea o reparteix la selecció. Un grup es mou sencer. @returns false si no ha canviat res */
  function arrangeSelected(op: AlignOp | 'hdist' | 'vdist'): boolean {
    if (multi.length < 2) return false;
    const datas = multi.map((id) => readData(recs.get(id)!));
    const deltas = op === 'hdist' ? distributeDeltas(datas, 'h') : op === 'vdist' ? distributeDeltas(datas, 'v') : alignDeltas(datas, op);
    let moved = false;
    for (const [id, d] of deltas) {
      if (Math.abs(d.dx) < 1e-6 && Math.abs(d.dy) < 1e-6) continue;
      moveRec(recs.get(id)!, d.dx, d.dy);
      moved = true;
    }
    if (!moved) return false;
    tr.forceUpdate();
    commit();
    emitMulti();
    return true;
  }

  const group = (r: Rec) => (r.data.kind === 'line' ? 0 : r.data.kind === 'area' ? 2 : 1);

  /** Element sota un toc: línies primer, després l'objecte més petit, després zones. */
  function hit(p: Pt): string | null {
    const tol = 14 / scale();
    const hits: Rec[] = [];
    for (const id of order) {
      const rec = recs.get(id)!;
      if (hitElement(rec.data, p, tol)) hits.push(rec);
    }
    if (!hits.length) return null;
    const area = (r: Rec) => (r.data.kind === 'rect' || r.data.kind === 'circle' ? r.data.w * r.data.h : Infinity);
    hits.sort((a, b) => group(a) - group(b) || area(a) - area(b));
    // dins d'un mateix grup, l'últim afegit queda a sobre
    const g0 = group(hits[0]);
    const same = hits.filter((r) => group(r) === g0);
    if (g0 === 1) return same[0].data.id; // objecte més petit
    return same[same.length - 1].data.id;
  }

  /** Posició a pantalla (px dins del contenidor) d'un ancoratge del Transformer, p. ex. 'bottom-right' (per a proves). */
  const anchorPos = (name: string): Pt | null => {
    const a = tr.findOne('.' + name);
    if (!a || !a.visible()) return null;
    const r = a.getClientRect({ skipStroke: true }); // centre visual (la posició de Konva ignora el marge)
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const isHandle = (node: Konva.Node | null | undefined) => !!node && (node.name() === 'handle' || node.getParent() instanceof Konva.Transformer);

  /** El dit ha caigut sobre una manilla de vèrtex: queda "activa" (per esborrar-la). */
  function pointerDownOn(node: Konva.Node | null | undefined) {
    if (!node || node.name() !== 'handle') return;
    const vi = viOf(node);
    if (vi === undefined || activeV === vi) return;
    activeV = vi;
    handleGroup.getChildren().forEach((c) => {
      const i = viOf(c);
      if (i !== undefined) (c as Konva.Circle).fill(i === vi ? ACCENT : '#fff');
    });
    emitSelect();
    hLayer.batchDraw();
  }

  /** Toc sobre un "+" d'un tram de la línia seleccionada: hi afegeix un vèrtex. */
  function tapMid(p: Pt): boolean {
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec || (rec.data.kind !== 'line' && rec.data.kind !== 'area')) return false;
    const tol = 18 / scale();
    for (const m of mids) {
      if (Math.hypot(m.node.x() - p.x, m.node.y() - p.y) <= tol) {
        const pts = rec.data.points!;
        const at = 2 * (m.i + 1);
        pts.splice(at, 0, r3(m.node.x()), r3(m.node.y()));
        (rec.body as Konva.Line).points(pts);
        activeV = m.i + 1;
        buildHandles(rec);
        layout(rec);
        commit();
        emitSelect();
        redraw();
        return true;
      }
    }
    return false;
  }

  function deleteActiveVertex(): boolean {
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec || activeV === null || (rec.data.kind !== 'line' && rec.data.kind !== 'area')) return false;
    const pts = rec.data.points!;
    if (pts.length / 2 <= minPoints(rec.data.kind)) return false;
    pts.splice(2 * activeV, 2);
    (rec.body as Konva.Line).points(pts);
    activeV = null;
    buildHandles(rec);
    layout(rec);
    commit();
    emitSelect();
    redraw();
    return true;
  }

  // ---------------------------------------------------------------- edició
  function getElements(): PlanElement[] {
    return order.map((id) => {
      const d = readData(recs.get(id)!);
      return { ...d, points: d.points ? [...d.points] : undefined };
    });
  }

  function commit() {
    hooks.onCommit(getElements());
    redraw();
  }

  function setElements(list: PlanElement[]) {
    tr.nodes([]);
    clearHandles();
    recs.forEach(destroyRec);
    recs.clear();
    order = [];
    selId = null;
    activeV = null;
    multi = [];
    groupDrag = null;
    for (const el of list) {
      const rec = createRec(el);
      recs.set(el.id, rec);
      order.push(el.id);
    }
    layoutAll();
    redraw();
    emitSelect();
    hooks.onMulti?.([]);
  }

  function addElements(els: PlanElement[], selectAll = false) {
    for (const el of els) {
      const rec = createRec(el);
      recs.set(el.id, rec);
      order.push(el.id);
    }
    layoutAll();
    if (selectAll && els.length > 1) selectMany(els.map((e) => e.id));
    else if (els.length) select(els[els.length - 1].id);
    commit();
  }

  function updateSelected(patch: Partial<Pick<PlanElement, 'w' | 'h' | 'rot' | 'label' | 'color'>>) {
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec) return;
    const d = readData(rec);
    const clamp = (v: number) => Math.min(500, Math.max(0.1, v));
    if (patch.label !== undefined) d.label = patch.label;
    if (patch.color !== undefined) d.color = patch.color;
    if (d.kind === 'rect' || d.kind === 'circle') {
      if (patch.w !== undefined && Number.isFinite(patch.w)) d.w = r3(clamp(patch.w));
      if (patch.h !== undefined && Number.isFinite(patch.h)) d.h = r3(clamp(patch.h));
      if (d.kind === 'circle') d.h = d.w;
      if (patch.rot !== undefined && Number.isFinite(patch.rot)) d.rot = normDeg(patch.rot);
    }
    rec.data = d;
    if (patch.color !== undefined) {
      const { color } = styleOf(d);
      rec.body.fill(rgba(color, d.kind === 'area' ? 0.16 : 0.82));
      if (d.kind === 'rect' || d.kind === 'circle') rec.body.stroke(darken(color));
      else rec.body.stroke(color);
    }
    applyData(rec);
    fitTransformer();
    layout(rec);
    tr.forceUpdate();
    commit();
    emitSelect();
  }

  function deleteSelected() {
    if (multi.length) {
      const ids = [...multi];
      select(null);
      for (const id of ids) {
        const r = recs.get(id);
        if (r) {
          destroyRec(r);
          recs.delete(id);
        }
      }
      order = order.filter((x) => recs.has(x));
      commit();
      return;
    }
    const id = selId;
    if (!id) return;
    const rec = recs.get(id)!;
    select(null);
    destroyRec(rec);
    recs.delete(id);
    order = order.filter((x) => x !== id);
    commit();
  }

  function duplicateSelected() {
    if (multi.length) {
      const off = 1;
      const gmap = new Map<string, string>(); // una còpia d'un grup és un grup nou, no el mateix
      const copies = multi.map((id) => {
        const d = readData(recs.get(id)!);
        const c: PlanElement = { ...d, id: ctx.newId(), points: d.points ? d.points.map((v) => r3(v + off)) : undefined };
        if (d.kind === 'rect' || d.kind === 'circle') {
          c.x = r3(d.x + off);
          c.y = r3(d.y + off);
        }
        if (d.group) {
          if (!gmap.has(d.group)) gmap.set(d.group, ctx.newId());
          c.group = gmap.get(d.group);
        }
        return c;
      });
      addElements(copies, true);
      return;
    }
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec) return;
    const d = readData(rec);
    const off = 1;
    const copy: PlanElement = { ...d, id: ctx.newId(), points: d.points ? d.points.map((v) => r3(v + off)) : undefined };
    if (d.kind === 'rect' || d.kind === 'circle') {
      copy.x = r3(d.x + off);
      copy.y = r3(d.y + off);
    }
    addElements([copy]);
  }

  // ---------------------------------------------------------------- duplicar en fila
  /** Esbós de les còpies d'una fila: es veu al plànol mentre es trien les opcions i s'esborra en tancar. */
  const ghosts = new Konva.Group({ listening: false });
  hLayer.add(ghosts);

  /** Dibuixa (o amb `null` esborra) l'esbós de la fila de la selecció. @returns quants elements nous hi ha */
  function previewRow(o: RowOpts | null): number {
    ghosts.destroyChildren();
    const src = o ? selectedIds().map((id) => readData(recs.get(id)!)) : [];
    if (!o || !src.length || !rowOk(src.length, o)) {
      hLayer.batchDraw();
      return 0;
    }
    const look = { stroke: ACCENT, strokeWidth: 2, dash: [6, 4], strokeScaleEnabled: false, listening: false };
    const fill = rgba(ACCENT, 0.14);
    const offs = rowOffsets(src, o);
    for (const off of offs) {
      for (const e of src) {
        if (e.kind === 'rect') {
          ghosts.add(new Konva.Rect({ ...look, fill, x: e.x + off.dx, y: e.y + off.dy, width: e.w, height: e.h, offsetX: e.w / 2, offsetY: e.h / 2, rotation: e.rot }));
        } else if (e.kind === 'circle') {
          ghosts.add(new Konva.Ellipse({ ...look, fill, x: e.x + off.dx, y: e.y + off.dy, radiusX: e.w / 2, radiusY: e.h / 2, rotation: e.rot }));
        } else {
          const pts = (e.points ?? []).map((v, i) => v + (i % 2 === 0 ? off.dx : off.dy));
          ghosts.add(new Konva.Line({ ...look, points: pts, closed: e.kind === 'area', fill: e.kind === 'area' ? fill : undefined, lineJoin: 'round' }));
        }
      }
    }
    hLayer.batchDraw();
    return offs.length * src.length;
  }

  /**
   * Crea la fila (o graella) a partir de la selecció. Els nous elements queden junts amb els originals
   * seleccionats, i tot és un sol pas d'«desfés». @returns quants elements nous ha creat (0 si no es pot)
   */
  function applyRow(o: RowOpts, groupAll: boolean): number {
    const ids = selectedIds();
    if (!ids.length || !rowOk(ids.length, o)) return 0;
    const src = ids.map((id) => readData(recs.get(id)!));
    const inSel = new Set(ids);
    const members = (g: string) => order.filter((i) => recs.get(i)!.data.group === g);
    const { copies, groupId } = buildRow(src, o, ctx.newId, {
      groupAll,
      isWholeGroup: (g) => members(g).every((i) => inSel.has(i)),
    });
    if (!copies.length) return 0;
    ghosts.destroyChildren();
    if (groupId) {
      for (const id of ids) {
        const r = recs.get(id)!;
        r.data = { ...readData(r), group: groupId };
        bake(r);
      }
    }
    addElements(copies); // un sol desat i un sol pas d'historial
    selectMany([...ids, ...copies.map((c) => c.id)]);
    return copies.length;
  }

  // ---------------------------------------------------------------- mode dibuix (vall, cable, zona)
  let drawing: { el: PlanElement; existing: Rec | null; pts: number[] } | null = null;
  const drawLine = new Konva.Line({
    stroke: ACCENT,
    strokeWidth: 3.5,
    dash: [10, 6],
    strokeScaleEnabled: false,
    lineCap: 'round',
    lineJoin: 'round',
    listening: false,
  });
  drawGroup.add(drawLine);
  const drawDots: Konva.Circle[] = [];

  function drawState(): DrawState | null {
    if (!drawing) return null;
    const kind = drawing.el.kind as 'line' | 'area';
    const n = drawing.pts.length / 2;
    return {
      kind,
      label: drawing.el.label,
      points: n,
      length: polylineLength(drawing.pts, kind === 'area'),
      area: kind === 'area' && n >= 3 ? polygonArea(drawing.pts) : null,
      ok: n >= minPoints(kind),
    };
  }

  function renderDraw() {
    if (!drawing) return;
    const sc = scale();
    const pts = drawing.pts;
    const area = drawing.el.kind === 'area';
    drawLine.points(pts);
    drawLine.closed(area && pts.length >= 6);
    drawLine.fill(area && pts.length >= 6 ? rgba(ACCENT, 0.15) : undefined);
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      let c = drawDots[i];
      if (!c) {
        c = new Konva.Circle({ radius: 7, fill: '#fff', stroke: ACCENT, strokeWidth: 3, strokeScaleEnabled: false, listening: false });
        drawDots[i] = c;
        drawGroup.add(c);
      }
      c.visible(true);
      c.position({ x: pts[2 * i], y: pts[2 * i + 1] });
      c.scale({ x: 1 / sc, y: 1 / sc });
      c.fill(i === n - 1 ? ACCENT : '#fff');
    }
    for (let i = n; i < drawDots.length; i++) drawDots[i].visible(false);
    showSegLabels(pts, false);
    hLayer.batchDraw();
    hooks.onDraw(drawState());
  }

  function endDraw() {
    drawing = null;
    drawLine.points([]);
    drawDots.forEach((c) => c.visible(false));
    hideSegLabels();
    hLayer.batchDraw();
    hooks.onDraw(null);
  }

  function startDraw(el: PlanElement) {
    select(null);
    drawing = { el, existing: null, pts: [...(el.points ?? [])] };
    renderDraw();
  }

  /** Continua dibuixant la línia/àrea seleccionada (afegeix punts al final). */
  function extendSelected() {
    const rec = selId ? recs.get(selId) : undefined;
    if (!rec || (rec.data.kind !== 'line' && rec.data.kind !== 'area')) return;
    const data = readData(rec);
    select(null);
    drawing = { el: data, existing: rec, pts: [...(data.points ?? [])] };
    renderDraw();
  }

  function snapPoint(p: Pt): Pt {
    if (!ctx.snapOn()) return { x: r3(p.x), y: r3(p.y) };
    const step = snapStep(scale());
    return { x: snapTo(p.x, step), y: snapTo(p.y, step) };
  }

  function drawTap(p: Pt) {
    if (!drawing) return;
    const q = snapPoint(p);
    const pts = drawing.pts;
    const n = pts.length;
    if (n >= 2 && Math.hypot(pts[n - 2] - q.x, pts[n - 1] - q.y) < 0.05) return; // mateix punt
    pts.push(q.x, q.y);
    renderDraw();
  }

  function undoDrawPoint() {
    if (!drawing) return;
    drawing.pts.splice(-2, 2);
    if (drawing.pts.length === 0) return cancelDraw();
    renderDraw();
  }

  function cancelDraw() {
    endDraw();
  }

  /** @returns false si no hi ha prou punts (queda cancel·lat) */
  function finishDraw(): boolean {
    if (!drawing) return false;
    const d = drawing;
    const ok = d.pts.length / 2 >= minPoints(d.el.kind as 'line' | 'area');
    endDraw();
    if (!ok) return false;
    const pts = d.pts.map(r3);
    if (d.existing) {
      d.existing.data = { ...d.existing.data, points: pts };
      applyData(d.existing);
      layout(d.existing);
      select(d.existing.data.id);
      commit();
    } else {
      addElements([{ ...d.el, points: pts }]);
    }
    return true;
  }

  // ---------------------------------------------------------------- pin
  function setPin(p: Pt | null) {
    if (!p) pin.visible(false);
    else pin.setAttrs({ x: p.x, y: p.y, visible: true, scaleX: 1 / scale(), scaleY: 1 / scale() });
    hLayer.batchDraw();
  }

  /** Cal cridar-ho cada cop que canvia el zoom: textos i manetes mantenen la mida a pantalla. */
  function onScaleChange() {
    const sc = scale();
    layoutAll();
    handleGroup.getChildren().forEach((c) => c.scale({ x: 1 / sc, y: 1 / sc }));
    if (pin.visible()) pin.scale({ x: 1 / sc, y: 1 / sc });
    drawDots.forEach((c) => c.scale({ x: 1 / sc, y: 1 / sc }));
    const rec = selId ? recs.get(selId) : undefined;
    if (rec && (rec.data.kind === 'line' || rec.data.kind === 'area')) updateSegLabels(rec);
    if (drawing) showSegLabels(drawing.pts, false);
    fitTransformer();
    redraw();
  }

  return {
    setElements,
    getElements,
    select,
    selectedId: () => selId,
    selectedIds,
    setSelectMode,
    selectMany,
    tapSelect,
    toggleWithGroup,
    selectAll,
    selectSameType,
    selectInRect,
    groupSelected,
    ungroupSelected,
    arrangeSelected,
    hit,
    isHandle,
    anchorPos,
    pointerDownOn,
    tapMid,
    addElements,
    updateSelected,
    deleteSelected,
    duplicateSelected,
    previewRow,
    applyRow,
    ghostCount: () => ghosts.getChildren().length,
    deleteActiveVertex,
    startDraw,
    extendSelected,
    drawTap,
    undoDrawPoint,
    finishDraw,
    cancelDraw,
    isDrawing: () => !!drawing,
    snapPoint,
    setPin,
    onScaleChange,
    redraw,
  };
}
