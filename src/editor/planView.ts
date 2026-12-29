import Konva from 'konva';
import { newId, type PlanElement, type Project } from '../storage/db';
import { distance } from '../geo/crs';
import { fmt } from '../i18n';
import { createElements, type DrawState } from './elements';
import type { Pt } from './geometry';
import { bboxOf, unionBox, type AlignOp, type Box } from './arrange';
import type { RowOpts } from './row';

export type { DrawState } from './elements';

/** Longituds "rodones" per a la quadrícula i la barra d'escala (metres). */
export const NICE = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** Pas de quadrícula perquè les línies quedin separades ≥ ~50 px a pantalla. */
export function gridStep(pxPerMeter: number): number {
  return NICE.find((n) => n * pxPerMeter >= 50) ?? NICE[NICE.length - 1];
}

/**
 * pan     = mode normal: arrossegar desplaça, tocar un element el selecciona
 * measure = cinta mètrica
 * pick    = esperant que triïs un punt per afegir-hi alguna cosa
 * draw    = dibuixant una vall / cable / zona punt a punt
 * select  = selecció múltiple: tocar afegeix o treu, arrossegar al buit marca un recuadre (dos dits mouen el mapa)
 */
export type Tool = 'pan' | 'measure' | 'pick' | 'draw' | 'select';

export interface PlanViewHooks {
  /** píxels de pantalla per metre, cada cop que canvia el zoom */
  onScale(pxPerMeter: number): void;
  onSelect(el: PlanElement | null, activeVertex: number | null): void;
  /** edició completa feta (soltar, escalar, afegir, esborrar…) */
  onCommit(els: PlanElement[]): void;
  /** s'ha triat un punt (mode pick), en metres del plànol */
  onPick(p: Pt): void;
  onDraw(s: DrawState | null): void;
  /** canvia la selecció múltiple (llista buida = ja no n'hi ha) */
  onMulti?(els: PlanElement[]): void;
  /** l'usuari ha mogut el plànol amb el dit/ratolí (desplaçar, pessic, roda): atura el «segueix-me» */
  onUserMove?(): void;
}

export interface PlanView {
  fit(): void;
  setGrid(on: boolean): void;
  setSnap(on: boolean): void;
  setTool(t: Tool): void;
  resize(): void;
  destroy(): void;

  // elements
  setElements(els: PlanElement[]): void;
  getElements(): PlanElement[];
  addElements(els: PlanElement[]): void;
  select(id: string | null): void;
  readonly selectedId: string | null;
  updateSelected(patch: Partial<Pick<PlanElement, 'w' | 'h' | 'rot' | 'label' | 'color'>>): void;
  deleteSelected(): void;
  duplicateSelected(): void;
  previewRow(o: RowOpts | null): number;
  /** esbossos de la fila que hi ha dibuixats (per a proves) */
  ghostCount(): number;
  applyRow(o: RowOpts, groupAll: boolean): number;
  deleteVertex(): boolean;
  setPin(p: Pt | null): void;

  // selecció múltiple i grups
  readonly selectedIds: string[];
  /** selecciona exactament aquests elements (amb 0 o 1 és la selecció normal) */
  selectMany(ids: string[]): void;
  selectAll(): void;
  /** tots els elements dels mateixos tipus que els seleccionats */
  selectSameType(): void;
  /** selecciona el grup de l'element `id` (o l'element sol si no en té) */
  selectGroupOf(id: string): void;
  groupSelected(): boolean;
  ungroupSelected(): boolean;
  /** alinea o reparteix la selecció múltiple (un grup es mou sencer) */
  arrangeSelected(op: AlignOp | 'hdist' | 'vdist'): boolean;

  /** punt blau «sóc aquí» amb el cercle de precisió (radi en metres reals); null = amagat */
  setPosition(p: Pt | null, accuracyM?: number): void;
  /** desplaça el plànol perquè `p` quedi al centre de la pantalla (sense canviar el zoom) */
  centerOn(p: Pt): void;
  readonly position: Pt | null;

  // dibuix de línies i àrees
  startDraw(el: PlanElement): void;
  extendSelected(): void;
  undoDrawPoint(): void;
  finishDraw(): boolean;
  cancelDraw(): void;

  /**
   * Fa que la selecció es vegi sencera per sobre d'una barra inferior (px): la desplaça i, si no hi cap, allunya el zoom.
   * Si ja es veu, no toca res; mai apropa. @returns true si ha mogut la vista
   */
  revealSelection(insetBottom?: number): boolean;
  /** centre de la zona visible, en metres del plànol */
  centerWorld(): Pt;
  /** mida del plànol en metres */
  readonly size: { w: number; h: number };

  /** per a proves i per a posicionar coses: metres del plànol → píxels CSS dins del contenidor */
  worldToScreen(x: number, y: number): { x: number; y: number };
  /** per a proves: on és (a pantalla) un ancoratge del Transformer de l'element seleccionat */
  anchorPos(name: string): { x: number; y: number } | null;
  readonly scale: number;
  /** distància mesurada ara mateix (m), o null */
  readonly measurement: number | null;
}

const ACCENT = '#e8590c';

// Un dit tremola: sota ~8 px és un toc, no un arrossegament.
Konva.dragDistance = 8;

export function createPlanView(
  host: HTMLDivElement,
  project: Project,
  img: HTMLImageElement,
  hooks: PlanViewHooks,
): PlanView {
  const { base } = project;
  /** mida de la imatge en METRES: 1 unitat del món = 1 m reals */
  const W = base.w * base.pxSize;
  const H = base.h * base.pxSize;

  const stage = new Konva.Stage({
    container: host,
    width: host.clientWidth,
    height: host.clientHeight,
    draggable: true,
  });
  const baseLayer = new Konva.Layer({ listening: false });
  const gridLayer = new Konva.Layer({ listening: false, visible: false });
  const elLayer = new Konva.Layer(); // elements del plànol
  const hLayer = new Konva.Layer(); // transformador, manetes, pin, dibuix en curs
  const posLayer = new Konva.Layer({ listening: false }); // posició GPS
  const toolLayer = new Konva.Layer(); // cinta mètrica
  stage.add(baseLayer, gridLayer, elLayer, posLayer, hLayer, toolLayer);

  baseLayer.add(new Konva.Image({ image: img, x: 0, y: 0, width: W, height: H }));

  gridLayer.add(
    new Konva.Shape({
      stroke: 'rgba(255,255,255,0.75)',
      strokeWidth: 1,
      strokeScaleEnabled: false,
      listening: false,
      sceneFunc(ctx, shape) {
        const step = gridStep(stage.scaleX());
        ctx.beginPath();
        for (let x = 0; x <= W + 1e-6; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
        }
        for (let y = 0; y <= H + 1e-6; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
        }
        ctx.strokeShape(shape);
      },
    }),
  );

  let snapOn = true;
  const els = createElements(
    { stage, elLayer, hLayer, snapOn: () => snapOn, newId },
    { onSelect: hooks.onSelect, onCommit: hooks.onCommit, onDraw: hooks.onDraw, onMulti: hooks.onMulti },
  );

  // ---------- posició GPS ----------
  const posAcc = new Konva.Circle({ radius: 1, fill: 'rgba(28,126,214,0.16)', stroke: '#1c7ed6', strokeWidth: 1, strokeScaleEnabled: false });
  const posDot = new Konva.Group();
  posDot.add(
    new Konva.Circle({ radius: 11, fill: '#ffffff', shadowColor: '#000', shadowBlur: 6, shadowOpacity: 0.35 }),
    new Konva.Circle({ radius: 7.5, fill: '#1c7ed6' }),
  );
  const posGroup = new Konva.Group({ visible: false });
  posGroup.add(posAcc, posDot);
  posLayer.add(posGroup);
  let position: Pt | null = null;
  const placeDot = () => {
    const s = stage.scaleX();
    posDot.scale({ x: 1 / s, y: 1 / s });
  };

  // ---------- cinta mètrica ----------
  const line = new Konva.Line({
    stroke: ACCENT,
    strokeWidth: 3,
    strokeScaleEnabled: false,
    dash: [10, 6],
    listening: false,
    visible: false,
  });
  const mkDot = () =>
    new Konva.Circle({
      radius: 11,
      fill: ACCENT,
      stroke: '#fff',
      strokeWidth: 3,
      strokeScaleEnabled: false,
      hitStrokeWidth: 36,
      draggable: true,
      visible: false,
    });
  const dotA = mkDot();
  const dotB = mkDot();
  const label = new Konva.Label({ listening: false, visible: false });
  label.add(new Konva.Tag({ fill: '#1d1b19', cornerRadius: 8, opacity: 0.94 }));
  const labelText = new Konva.Text({ text: '', fontSize: 17, fontStyle: 'bold', fill: '#fff', padding: 7 });
  label.add(labelText);
  const marqueeBox = new Konva.Rect({
    stroke: '#1c7ed6',
    strokeWidth: 1.5,
    dash: [6, 4],
    fill: 'rgba(28,126,214,0.12)',
    strokeScaleEnabled: false,
    listening: false,
    visible: false,
  });
  toolLayer.add(line, dotA, dotB, label, marqueeBox);

  let tool: Tool = 'pan';
  let a: Pt | null = null;
  let b: Pt | null = null;

  function redrawMeasure() {
    const s = stage.scaleX();
    for (const [d, p] of [
      [dotA, a],
      [dotB, b],
    ] as const) {
      d.visible(!!p);
      if (p) d.position(p);
      d.scale({ x: 1 / s, y: 1 / s });
    }
    const both = !!(a && b);
    line.visible(both);
    label.visible(both);
    if (a && b) {
      line.points([a.x, a.y, b.x, b.y]);
      labelText.text(`${fmt(distance(a, b), 1)} m`);
      // L'etiqueta va al costat de la línia (perpendicular, cap amunt a pantalla) i no la tapa
      // ni tapa els punts. Les unitats locals de l'etiqueta són píxels de pantalla (escala 1/s).
      const lw = label.width();
      const lh = label.height();
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len;
      let ny = dx / len;
      if (ny > 0 || (ny === 0 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }
      const gap = (Math.abs(nx) * lw) / 2 + (Math.abs(ny) * lh) / 2 + 18;
      label.offset({ x: lw / 2, y: lh / 2 });
      label.position({ x: (a.x + b.x) / 2 + (nx * gap) / s, y: (a.y + b.y) / 2 + (ny * gap) / s });
      label.scale({ x: 1 / s, y: 1 / s });
    }
    toolLayer.batchDraw();
  }

  dotA.on('dragmove', () => {
    a = { x: dotA.x(), y: dotA.y() };
    redrawMeasure();
  });
  dotB.on('dragmove', () => {
    b = { x: dotB.x(), y: dotB.y() };
    redrawMeasure();
  });

  // ---------- zoom ----------
  let minScale = 0.01;
  const maxScale = 40;

  function scaleChanged(s: number) {
    placeDot();
    redrawMeasure();
    els.onScaleChange();
    hooks.onScale(s);
  }

  function zoomAt(screen: Pt, wanted: number) {
    const old = stage.scaleX();
    const next = Math.min(maxScale, Math.max(minScale, wanted));
    const wx = (screen.x - stage.x()) / old;
    const wy = (screen.y - stage.y()) / old;
    stage.scale({ x: next, y: next });
    stage.position({ x: screen.x - wx * next, y: screen.y - wy * next });
    scaleChanged(next);
  }

  function fit() {
    const pad = 24;
    const s = Math.min((stage.width() - 2 * pad) / W, (stage.height() - 2 * pad) / H);
    minScale = s * 0.5;
    stage.scale({ x: s, y: s });
    stage.position({ x: (stage.width() - W * s) / 2, y: (stage.height() - H * s) / 2 });
    scaleChanged(s);
  }

  // ---------- gestos (eventos de punter del DOM: estàndard, independent de Konva) ----------
  // · un dit/ratolí arrossegant → desplaça (ho fa Konva amb draggable)
  // · dos dits → pessic: zoom + desplaçament
  // · toc curt (sense moure's) → segons l'eina: seleccionar, triar punt, dibuixar, mesurar
  const TAP_SLOP = 8; // px: un dit sempre tremola una mica
  const TAP_MAX_MS = 700;
  const pointers = new Map<number, Pt>();
  let tapCand: { id: number; x: number; y: number; t: number } | null = null;
  let gesture: { cx: number; cy: number; d: number } | null = null;
  /** recuadre de selecció en curs (eina «selecciona»): coordenades de pantalla */
  let marquee: { id: number; x0: number; y0: number; x1: number; y1: number; on: boolean } | null = null;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (sx: number, sy: number): Pt => {
    const s = stage.scaleX();
    return { x: (sx - stage.x()) / s, y: (sy - stage.y()) / s };
  };

  host.addEventListener('pointerdown', (e) => {
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      // Si el dit cau sobre una manilla (cinta, vèrtex, ancoratge) és per arrossegar-la, no és un toc "al buit"
      const hit = stage.getIntersection(p);
      const onHandle = hit === dotA || hit === dotB || els.isHandle(hit);
      els.pointerDownOn(hit);
      tapCand = onHandle ? null : { id: e.pointerId, x: p.x, y: p.y, t: performance.now() };
      // en mode «selecciona», arrossegar sobre el buit marca un recuadre; sobre un element seleccionat, el mou
      marquee = tool === 'select' && !onHandle && !(hit && hit.draggable()) ? { id: e.pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y, on: false } : null;
    } else {
      tapCand = null;
      marquee = null;
      marqueeBox.visible(false);
      if (stage.isDragging()) stage.stopDrag();
      stage.draggable(false);
      gesture = null;
    }
  });

  host.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (tapCand && tapCand.id === e.pointerId && Math.hypot(p.x - tapCand.x, p.y - tapCand.y) > TAP_SLOP) tapCand = null;
    if (marquee && marquee.id === e.pointerId) {
      marquee.x1 = p.x;
      marquee.y1 = p.y;
      if (marquee.on || Math.hypot(p.x - marquee.x0, p.y - marquee.y0) > TAP_SLOP) {
        marquee.on = true;
        const a0 = toWorld(Math.min(marquee.x0, p.x), Math.min(marquee.y0, p.y));
        const a1 = toWorld(Math.max(marquee.x0, p.x), Math.max(marquee.y0, p.y));
        marqueeBox.setAttrs({ x: a0.x, y: a0.y, width: a1.x - a0.x, height: a1.y - a0.y, visible: true });
        toolLayer.batchDraw();
      }
    }
    if (pointers.size >= 2) {
      const [p1, p2] = [...pointers.values()];
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (gesture && gesture.d > 0 && d > 0) {
        stage.position({ x: stage.x() + cx - gesture.cx, y: stage.y() + cy - gesture.cy });
        zoomAt({ x: cx, y: cy }, stage.scaleX() * (d / gesture.d));
        hooks.onUserMove?.();
      }
      gesture = { cx, cy, d };
    }
  });

  const pointerEnd = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (marquee && marquee.id === e.pointerId) {
      if (marquee.on && e.type === 'pointerup') {
        const a0 = toWorld(Math.min(marquee.x0, marquee.x1), Math.min(marquee.y0, marquee.y1));
        const a1 = toWorld(Math.max(marquee.x0, marquee.x1), Math.max(marquee.y0, marquee.y1));
        els.selectInRect({ x0: a0.x, y0: a0.y, x1: a1.x, y1: a1.y }, true);
      }
      marquee = null;
      marqueeBox.visible(false);
      toolLayer.batchDraw();
    }
    if (e.type === 'pointerup' && tapCand && tapCand.id === e.pointerId && performance.now() - tapCand.t < TAP_MAX_MS) {
      onTap(tapCand.x, tapCand.y, e.shiftKey);
    }
    tapCand = null;
    if (pointers.size < 2) gesture = null;
    if (pointers.size === 0) stage.draggable(tool !== 'select');
  };
  host.addEventListener('pointerup', pointerEnd);
  host.addEventListener('pointercancel', pointerEnd);

  host.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomAt(local(e), stage.scaleX() * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
      hooks.onUserMove?.();
    },
    { passive: false },
  );

  function onTap(sx: number, sy: number, shift = false) {
    const p = toWorld(sx, sy);
    switch (tool) {
      case 'select': {
        const id = els.hit(p);
        if (id) els.toggleWithGroup(id);
        break;
      }
      case 'measure':
        if (!a || b) {
          a = p;
          b = null;
        } else {
          b = p;
        }
        redrawMeasure();
        break;
      case 'pick': {
        const q = els.snapPoint(p);
        els.setPin(q);
        hooks.onPick(q);
        break;
      }
      case 'draw':
        els.drawTap(p);
        break;
      default: {
        if (els.tapMid(p)) return;
        const id = els.hit(p);
        // Maj + clic (ratolí amb teclat): afegeix o treu de la selecció com a l'eina «selecciona»
        if (shift && id) els.toggleWithGroup(id);
        else els.tapSelect(id);
      }
    }
  }

  stage.on('dragmove', () => hooks.onScale(stage.scaleX()));
  stage.on('dragstart', (e) => {
    if (e.target === stage) hooks.onUserMove?.();
  });

  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  function resize() {
    if (!host.clientWidth || !host.clientHeight) return;
    stage.size({ width: host.clientWidth, height: host.clientHeight });
  }

  fit();

  return {
    fit,
    resize,
    setGrid(on) {
      gridLayer.visible(on);
    },
    setSnap(on) {
      snapOn = on;
    },
    setTool(tl) {
      tool = tl;
      if (tl !== 'measure') {
        a = b = null;
        redrawMeasure();
      }
      if (tl === 'measure' || tl === 'pick') els.select(null);
      if (tl !== 'pick') els.setPin(null);
      // amb l'eina «selecciona», un dit arrossegant marca un recuadre en lloc de moure el mapa
      stage.draggable(tl !== 'select');
      els.setSelectMode(tl === 'select');
      marquee = null;
      marqueeBox.visible(false);
      host.style.cursor = tl === 'pan' ? 'grab' : 'crosshair';
    },
    destroy() {
      ro.disconnect();
      stage.destroy();
    },

    setElements: els.setElements,
    getElements: els.getElements,
    addElements: els.addElements,
    select: els.select,
    get selectedId() {
      return els.selectedId();
    },
    get selectedIds() {
      return els.selectedIds();
    },
    selectMany: els.selectMany,
    selectAll: els.selectAll,
    selectSameType: els.selectSameType,
    selectGroupOf: (id) => els.tapSelect(id),
    groupSelected: els.groupSelected,
    ungroupSelected: els.ungroupSelected,
    arrangeSelected: els.arrangeSelected,
    updateSelected: els.updateSelected,
    deleteSelected: els.deleteSelected,
    duplicateSelected: els.duplicateSelected,
    previewRow: els.previewRow,
    ghostCount: els.ghostCount,
    applyRow: els.applyRow,
    deleteVertex: els.deleteActiveVertex,
    setPin: els.setPin,
    setPosition(p, accuracyM = 0) {
      position = p;
      posGroup.visible(!!p);
      if (p) {
        posAcc.position(p);
        posAcc.radius(Math.max(0.5, accuracyM));
        posDot.position(p);
        placeDot();
      }
      posLayer.batchDraw();
    },
    revealSelection(insetBottom = 0) {
      const ids = new Set(els.selectedIds());
      const sel = els.getElements().filter((e) => ids.has(e.id));
      if (!sel.length) return false;
      const box: Box = sel.map(bboxOf).reduce(unionBox);
      const pad = 24;
      const w = stage.width();
      const h = stage.height() - Math.max(0, insetBottom);
      const cur = stage.scaleX();
      const tl = { x: stage.x() + box.x0 * cur, y: stage.y() + box.y0 * cur };
      const br = { x: stage.x() + box.x1 * cur, y: stage.y() + box.y1 * cur };
      if (tl.x >= pad / 2 && tl.y >= pad / 2 && br.x <= w - pad / 2 && br.y <= h - pad / 2) return false;
      const fitScale = Math.min((w - 2 * pad) / Math.max(box.x1 - box.x0, 0.01), (h - 2 * pad) / Math.max(box.y1 - box.y0, 0.01));
      const next = Math.max(minScale, Math.min(cur, fitScale));
      stage.scale({ x: next, y: next });
      stage.position({ x: w / 2 - ((box.x0 + box.x1) / 2) * next, y: h / 2 - ((box.y0 + box.y1) / 2) * next });
      scaleChanged(next);
      return true;
    },
    centerOn(p) {
      const s = stage.scaleX();
      stage.position({ x: stage.width() / 2 - p.x * s, y: stage.height() / 2 - p.y * s });
      stage.batchDraw();
    },
    get position() {
      return position;
    },
    startDraw: els.startDraw,
    extendSelected: els.extendSelected,
    undoDrawPoint: els.undoDrawPoint,
    finishDraw: els.finishDraw,
    cancelDraw: els.cancelDraw,

    centerWorld() {
      return toWorld(stage.width() / 2, stage.height() / 2);
    },
    size: { w: W, h: H },
    worldToScreen(x, y) {
      return { x: stage.x() + x * stage.scaleX(), y: stage.y() + y * stage.scaleX() };
    },
    anchorPos: els.anchorPos,
    get scale() {
      return stage.scaleX();
    },
    get measurement() {
      return a && b ? distance(a, b) : null;
    },
  };
}
