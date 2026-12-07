import Konva from 'konva';
import type { Project } from '../storage/db';
import { distance } from '../geo/crs';
import { fmt } from '../i18n';

/** Longituds "rodones" per a la quadrícula i la barra d'escala (metres). */
export const NICE = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** Pas de quadrícula perquè les línies quedin separades ≥ ~50 px a pantalla. */
export function gridStep(pxPerMeter: number): number {
  return NICE.find((n) => n * pxPerMeter >= 50) ?? NICE[NICE.length - 1];
}

export type Tool = 'pan' | 'measure';

export interface PlanViewHooks {
  /** píxels de pantalla per metre, cada cop que canvia el zoom */
  onScale(pxPerMeter: number): void;
}

export interface PlanView {
  fit(): void;
  setGrid(on: boolean): void;
  setTool(t: Tool): void;
  resize(): void;
  destroy(): void;
  /** per a proves i per a posicionar coses: metres del plànol → píxels CSS dins del contenidor */
  worldToScreen(x: number, y: number): { x: number; y: number };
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
  const toolLayer = new Konva.Layer();
  stage.add(baseLayer, gridLayer, toolLayer);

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
  toolLayer.add(line, dotA, dotB, label);

  let tool: Tool = 'pan';
  let a: { x: number; y: number } | null = null;
  let b: { x: number; y: number } | null = null;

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

  function zoomAt(screen: { x: number; y: number }, wanted: number) {
    const old = stage.scaleX();
    const next = Math.min(maxScale, Math.max(minScale, wanted));
    const wx = (screen.x - stage.x()) / old;
    const wy = (screen.y - stage.y()) / old;
    stage.scale({ x: next, y: next });
    stage.position({ x: screen.x - wx * next, y: screen.y - wy * next });
    redrawMeasure();
    hooks.onScale(next);
  }

  function fit() {
    const pad = 24;
    const s = Math.min((stage.width() - 2 * pad) / W, (stage.height() - 2 * pad) / H);
    minScale = s * 0.5;
    stage.scale({ x: s, y: s });
    stage.position({ x: (stage.width() - W * s) / 2, y: (stage.height() - H * s) / 2 });
    redrawMeasure();
    hooks.onScale(s);
  }

  // ---------- gestos (eventos de punter del DOM: estàndard, independent de Konva) ----------
  // · un dit/ratolí arrossegant → desplaça (ho fa Konva amb draggable)
  // · dos dits → pessic: zoom + desplaçament
  // · toc curt (sense moure's) → col·loca un punt de mesura
  const TAP_SLOP = 8; // px: un dit sempre tremola una mica
  const TAP_MAX_MS = 700;
  const pointers = new Map<number, { x: number; y: number }>();
  let tapCand: { id: number; x: number; y: number; t: number } | null = null;
  let gesture: { cx: number; cy: number; d: number } | null = null;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  host.addEventListener('pointerdown', (e) => {
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      // si el dit cau sobre un punt de mesura, és per arrossegar-lo, no per col·locar-ne un altre
      const hit = stage.getIntersection(p);
      tapCand = hit === dotA || hit === dotB ? null : { id: e.pointerId, x: p.x, y: p.y, t: performance.now() };
    } else {
      tapCand = null;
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
    if (pointers.size >= 2) {
      const [p1, p2] = [...pointers.values()];
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (gesture && gesture.d > 0 && d > 0) {
        stage.position({ x: stage.x() + cx - gesture.cx, y: stage.y() + cy - gesture.cy });
        zoomAt({ x: cx, y: cy }, stage.scaleX() * (d / gesture.d));
      }
      gesture = { cx, cy, d };
    }
  });

  const pointerEnd = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && tapCand && tapCand.id === e.pointerId && performance.now() - tapCand.t < TAP_MAX_MS) {
      onTap(tapCand.x, tapCand.y);
    }
    tapCand = null;
    if (pointers.size < 2) gesture = null;
    if (pointers.size === 0) stage.draggable(true);
  };
  host.addEventListener('pointerup', pointerEnd);
  host.addEventListener('pointercancel', pointerEnd);

  host.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomAt(local(e), stage.scaleX() * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    },
    { passive: false },
  );

  function onTap(sx: number, sy: number) {
    if (tool !== 'measure') return;
    const s = stage.scaleX();
    const p = { x: (sx - stage.x()) / s, y: (sy - stage.y()) / s };
    if (!a || b) {
      a = p;
      b = null;
    } else {
      b = p;
    }
    redrawMeasure();
  }

  stage.on('dragmove', () => hooks.onScale(stage.scaleX()));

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
    setTool(tl) {
      tool = tl;
      if (tl === 'pan') {
        a = b = null;
        redrawMeasure();
      }
      host.style.cursor = tl === 'measure' ? 'crosshair' : 'grab';
    },
    destroy() {
      ro.disconnect();
      stage.destroy();
    },
    worldToScreen(x, y) {
      return { x: stage.x() + x * stage.scaleX(), y: stage.y() + y * stage.scaleX() };
    },
    get scale() {
      return stage.scaleX();
    },
    get measurement() {
      return a && b ? distance(a, b) : null;
    },
  };
}
