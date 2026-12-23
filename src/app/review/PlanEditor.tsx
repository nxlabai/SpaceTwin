import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Underlay } from '../../cad/underlay.ts';
import type { Point } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { footprint, itemRing } from '../../scene/footprint.ts';
import { fitBox, linePath, ringPath, viewBoxAt } from '../../scene/plan-paths.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import { pick } from '../../scene/pick.ts';
import { settle } from '../../scene/place.ts';
import { planLines, snap, wallLines } from '../../scene/snap.ts';
import type { Snapped } from '../../scene/snap.ts';
import { PlanPicture } from '../components/PlanPicture.tsx';
import type { Picture } from '../components/picture.ts';
import { MAX_ZOOM, WHOLE } from '../components/view.ts';
import type { View } from '../components/view.ts';
import { PlanShapes } from '../components/PlanView.tsx';
import { NAME_PX, PLAN_MARGIN_M, frameStyle, useSize } from '../components/frame.ts';
import type { Layers } from '../components/PlanView.tsx';
import { formatNumber } from '../lang.ts';
import type { Lang } from '../lang.ts';
import { UnderlayCanvas } from './UnderlayCanvas.tsx';
import { REVIEW_TEXT } from './text.ts';
import type { Tool } from './text.ts';

type Item = FloorPlan['items'][number];
/** Something that is about to be placed. */
export interface Ghost {
  readonly widthM: number;
  readonly depthM: number;
  readonly rotationDeg: number;
  /** Lamps hang, so they keep no company with walls and furniture. */
  readonly lamp: boolean;
}
interface Props {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly underlay: Underlay | null;
  readonly layer: number | null;
  readonly label: string;
  readonly lang: Lang;
  readonly picked: readonly string[];
  readonly onPick: (id: string | null, more: boolean) => void;
  readonly layers: Layers;
  readonly view: View;
  readonly onView: (view: View) => void;
  readonly tool: Tool;
  readonly points: readonly Point[];
  readonly onPoints: (points: readonly Point[]) => void;
  /** Ends the shape that is being drawn. */
  readonly onFinish: () => void;
  readonly onCancel: () => void;
  readonly ghost: Ghost | null;
  /** Items that were moved or turned by hand. */
  readonly onArrange: (targets: readonly string[], change: { readonly atM: [number, number] } | { readonly rotationDeg: number }) => void;
  /** Turns what is picked or about to be placed by a quarter. */
  readonly onTurn: () => void;
  readonly onRemove: () => void;
  /** Two points make a rectangle. */
  readonly rectangle: boolean;
  /** Distance between the places that can be drawn on where there is no line. Null: anywhere. */
  readonly gridM: number | null;
  /** Outline to show, such as an area of the designer. */
  readonly outline: readonly Point[] | null;
  /** Place an item of a list speaks of. */
  readonly mark: Point | null;
  /** Rendered picture instead of lines, with `emphasis` on what is picked. Null shows lines. */
  readonly picture: Picture | null;
  readonly emphasis: boolean;
}

const REACH_PX = 9;
const SNAP_PX = 12;
/** A press that moves less than this is a click. */
const STILL_PX = 4;
const CROSS_STEP_PX = 24;
/** Lines of the grid are at least this far apart. */
const GRID_PX = 14;
/** From the edge of an item to the handle that turns it. */
const HANDLE_PX = 30;
/** From further away, a thing does not settle beside another: seen as a whole, a large plan has few pixels per metre. */
const SETTLE_M = 0.25;
const TURN_DEG = { coarse: 15, fine: 1 } as const;
const mm = (v: number): number => Math.round(v * 1000) / 1000;

/** Item that is held, and where it would come to. */
interface Held {
  readonly by: 'move' | 'turn';
  readonly item: Item;
  readonly start: Point;
  readonly at: Point;
  readonly rotationDeg: number;
}

/** Plan that can be moved, picked from and drawn on, with mouse, touch or keyboard. */
export function PlanEditor({ plan, paths, underlay, layer, label, lang, picked, onPick, layers, view, onView, tool, points, onPoints, onFinish, onCancel, outline, mark, picture, emphasis, ghost, onArrange, onTurn, onRemove, rectangle, gridM }: Props) {
  const t = REVIEW_TEXT[lang];
  const [sized, { width, height }] = useSize<SVGSVGElement>();
  const svg = useRef<SVGSVGElement | null>(null);
  const attach = useCallback((element: SVGSVGElement | null) => {
    svg.current = element;
    return sized(element);
  }, [sized]);
  const press = useRef<{ readonly x: number; readonly y: number; readonly centre: Point; moved: boolean } | null>(null);
  const [cross, setCross] = useState<Snapped | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const things = tool === 'select' ? plan.items.filter((i) => picked.includes(i.id) && i.status !== 'rejected').sort((a, b) => picked.indexOf(a.id) - picked.indexOf(b.id)) : [];
  const box = fitBox(viewBoxAt(paths.bounds, PLAN_MARGIN_M, view.zoom, view.centre ?? undefined), width, height);
  const rendered = picture?.state === 'ready';
  const metresPerPx = box.width / width;
  const centre: Point = [box.x + box.width / 2, -(box.y + box.height / 2)];
  // Lines to snap to are only needed while something is drawn.
  const lines = useMemo(() => (tool === 'select' || tool === 'item' ? [] : [tool === 'room' ? wallLines(plan) : planLines(plan), ...(underlay ? [underlay.lines] : [])]), [tool, plan, underlay]);

  const placeOf = (event: { readonly clientX: number; readonly clientY: number }): Point => {
    const frame = svg.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return [box.x + (event.clientX - frame.left) * metresPerPx, -(box.y + (event.clientY - frame.top) * metresPerPx)];
  };
  const settleM = Math.min(SNAP_PX * metresPerPx, SETTLE_M);
  /** Where the user means. With Shift that is exactly where they point. */
  const snapped = (p: Point, exact = false): Snapped => {
    if (tool === 'select' || (exact && tool === 'item')) return { at: p, to: 'free' };
    if (tool === 'item') return { at: ghost && !ghost.lamp ? settle(plan, ghost, p, settleM) : p, to: 'free' };
    return snap(lines, p, SNAP_PX * metresPerPx, rectangle ? undefined : points[points.length - 1], gridM);
  };
  const arranged = (from: Held, p: Point, exact: boolean): Held => {
    const [x, y] = from.item.positionM;
    if (from.by === 'move') {
      const free: Point = [x + p[0] - from.start[0], y + p[1] - from.start[1]];
      return { ...from, at: exact || from.item.category === 'lighting' ? free : settle(plan, from.item, free, settleM, things.map((i) => i.id)) };
    }
    const step = exact ? TURN_DEG.fine : TURN_DEG.coarse;
    const degrees = (Math.atan2(p[1] - y, p[0] - x) * 180) / Math.PI - 90;
    return { ...from, rotationDeg: (((Math.round(degrees / step) * step) % 360) + 360) % 360 };
  };

  /** Zooms so that the place under the pointer stays where it is. */
  const zoomAt = (p: Point, factor: number) => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * factor));
    const k = view.zoom / zoom;
    onView(zoom === 1 ? WHOLE : { zoom, centre: [p[0] + (centre[0] - p[0]) * k, p[1] + (centre[1] - p[1]) * k] });
  };
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined);
  useEffect(() => {
    wheel.current = (event) => {
      // Without the key, the wheel scrolls the page as everywhere else.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomAt(placeOf(event), Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0025)));
    };
  });
  useEffect(() => {
    const element = svg.current;
    // React listens passively, which would let the browser zoom the page.
    const listen = (event: WheelEvent) => { wheel.current(event); };
    /** A finger on what is picked drags it, and elsewhere scrolls the page. The style for that has no effect inside a drawing. */
    const grasp = (event: TouchEvent) => { if (event.target instanceof Element && event.target.closest('[data-grip]')) event.preventDefault(); };
    element?.addEventListener('wheel', listen, { passive: false });
    element?.addEventListener('touchstart', grasp, { passive: false });
    return () => {
      element?.removeEventListener('wheel', listen);
      element?.removeEventListener('touchstart', grasp);
    };
  }, []);

  const click = (at: Point, more: boolean) => {
    if (tool === 'select') onPick(pick(plan, at, REACH_PX * metresPerPx, layers), more);
    else onPoints([...points, at]);
  };
  const down = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const grip = event.target instanceof Element ? event.target.closest('[data-grip]') : null;
    const item = things.find((i) => i.id === grip?.getAttribute('data-item'));
    if (item) {
      setHeld({ by: grip?.getAttribute('data-grip') === 'turn' ? 'turn' : 'move', item, start: placeOf(event), at: [item.positionM[0], item.positionM[1]], rotationDeg: item.rotationDeg });
    }
    press.current = { x: event.clientX, y: event.clientY, centre, moved: false };
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const from = press.current;
    if (from && (from.moved || Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL_PX)) {
      from.moved = true;
      if (held) {
        setHeld(arranged(held, placeOf(event), event.shiftKey));
        return;
      }
      if (view.zoom > 1) onView({ zoom: view.zoom, centre: [from.centre[0] - (event.clientX - from.x) * metresPerPx, from.centre[1] + (event.clientY - from.y) * metresPerPx] });
      return;
    }
    if (tool !== 'select') setCross(snapped(placeOf(event), event.shiftKey));
    else if (cross) setCross(null);
  };
  const up = (event: PointerEvent<SVGSVGElement>) => {
    const from = press.current;
    press.current = null;
    setHeld(null);
    if (held && from?.moved) {
      const { by, item, at, rotationDeg } = arranged(held, placeOf(event), event.shiftKey);
      // The first of several items leads, and the others keep their distance to it.
      if (by === 'move') onArrange([item.id, ...things.filter((i) => i.id !== item.id).map((i) => i.id)], { atM: [mm(at[0]), mm(at[1])] });
      else onArrange([item.id], { rotationDeg });
      return;
    }
    if (!from || from.moved) return;
    click(snapped(placeOf(event), event.shiftKey).at, event.shiftKey);
  };

  const keys = (event: KeyboardEvent<SVGSVGElement>) => {
    const by = event.shiftKey ? 5 : 1;
    const step = CROSS_STEP_PX * metresPerPx * by;
    const at = cross?.at ?? centre;
    const go = (dx: number, dy: number) => {
      const next: Point = [at[0] + dx, at[1] + dy];
      setCross({ at: next, to: 'free' });
      const inside = next[0] > box.x && next[0] < box.x + box.width && -next[1] > box.y && -next[1] < box.y + box.height;
      if (!inside) onView({ zoom: view.zoom, centre: next });
    };
    const actions: Readonly<Record<string, () => void>> = {
      ArrowLeft: () => { go(-step, 0); }, ArrowRight: () => { go(step, 0); }, ArrowUp: () => { go(0, step); }, ArrowDown: () => { go(0, -step); },
      Enter: () => { click(snapped(at, event.shiftKey).at, event.shiftKey); },
      Backspace: () => { if (tool === 'select') onRemove(); else onPoints(points.slice(0, -1)); }, Delete: onRemove, r: onTurn, R: onTurn, Escape: onCancel,
      '+': () => { zoomAt(at, 1.5); }, '=': () => { zoomAt(at, 1.5); }, '-': () => { zoomAt(at, 1 / 1.5); },
    };
    const action = actions[event.key];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    action();
  };

  const size = 7 * metresPerPx;
  const [last] = points.slice(-1);
  const open = cross && tool !== 'select' && last ? [...points, cross.at] : points;
  const [a, b] = open;
  const drawing: readonly Point[] = rectangle && a && b ? [a, [b[0], a[1]], b, [a[0], b[1]]] : open;
  const metres = (v: number) => formatNumber(Math.abs(v), lang, 2);
  /** Size of what is being drawn, beside the pointer. */
  const measure = !cross || !last || tool === 'item' ? null : rectangle ? `${metres(cross.at[0] - last[0])} × ${metres(cross.at[1] - last[1])} m` : `${metres(Math.hypot(cross.at[0] - last[0], cross.at[1] - last[1]))} m`;
  const step = gridM === null ? null : [1, 5, 10, 50].find((m) => m >= GRID_PX * metresPerPx) ?? 100;
  const range = (from: number, length: number) => (step === null ? [] : Array.from({ length: Math.floor(length / step) + 2 }, (_, i) => (Math.floor(from / step) + i) * step));
  const grid = `${range(box.x, box.width).map((x) => `M${String(x)} ${String(box.y)}v${String(box.height)}`).join('')}${range(box.y, box.height).map((y) => `M${String(box.x)} ${String(y)}h${String(box.width)}`).join('')}`;
  /** What is held as it would stand, with what moves along. */
  const moved = held ? things.map((i) => itemRing(i.id === held.item.id ? { ...i, positionM: [...held.at, 0], rotationDeg: held.rotationDeg } : {
    ...i, positionM: [i.positionM[0] + held.at[0] - held.item.positionM[0], i.positionM[1] + held.at[1] - held.item.positionM[1], 0],
  })).slice(0, held.by === 'turn' ? 1 : undefined) : [];
  const [thing] = things;
  const turned = held?.by === 'turn' ? held.rotationDeg : thing?.rotationDeg ?? 0;
  const handle: Point | null = thing && things.length === 1 && held?.by !== 'move' ? [
    thing.positionM[0] - Math.sin((turned * Math.PI) / 180) * (thing.depthM / 2 + HANDLE_PX * metresPerPx), thing.positionM[1] + Math.cos((turned * Math.PI) / 180) * (thing.depthM / 2 + HANDLE_PX * metresPerPx),
  ] : null;
  return (
    <div className="editor">
      <div className="paper">
        {picture?.engine && picture.state === 'ready' ? (
          // Without perspective while drawing, so that the edges of the walls lie where they are clicked.
          <PlanPicture
            plan={plan} engine={picture.engine} look={{ projection: tool === 'select' ? 'top' : 'flat', box }} width={width} height={height}
            emphasis={emphasis ? picked : null}
          />
        ) : null}
        {underlay && !rendered ? <UnderlayCanvas underlay={underlay} view={box} width={width} height={height} layer={layer} /> : null}
        <svg
          ref={attach} className={rendered ? 'plan on-picture' : underlay ? 'plan over' : 'plan'} data-tool={tool} role="application" tabIndex={0}
          aria-label={label} aria-describedby="plan-keys" viewBox={`${String(box.x)} ${String(box.y)} ${String(box.width)} ${String(box.height)}`}
          style={{ ...frameStyle(paths), touchAction: view.zoom > 1 || tool !== 'select' ? 'none' : 'pan-y' }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = null; setHeld(null); }} onPointerLeave={() => { if (tool !== 'select') setCross(null); }}
          onDoubleClick={() => { if (tool === 'split' || tool === 'space' || tool === 'room') onFinish(); }} onKeyDown={keys} onBlur={() => { setCross(null); }}
        >
          {grid === '' ? null : <path className="grid" d={grid} />}
          <PlanShapes plan={plan} paths={paths} lang={lang} selected={picked} layers={layers} size={(rendered ? NAME_PX + 2 : NAME_PX) * metresPerPx} picture={rendered} />
          {picked.map((id) => {
            const shape = plan.spaces.some((s) => s.id === id) ? null : footprint(plan, id);
            return shape && <path key={id} className="picked" d={ringPath(shape)} />;
          })}
          {outline ? <path className="drawn-area" d={ringPath([outline])} /> : null}
          {mark ? <circle className="mark" cx={mark[0]} cy={-mark[1]} r={size * 1.8} /> : null}
          {things.map((i) => <path key={i.id} className="grip" data-grip="move" data-item={i.id} d={ringPath([itemRing(i)])} />)}
          {moved.map((ring, i) => <path key={i} className="drawing" d={ringPath([ring])} />)}
          {thing && handle ? (
            <g className="handle" data-grip="turn" data-item={thing.id}>
              <path d={linePath([[thing.positionM[0], thing.positionM[1]], handle])} />
              <circle className="wide" cx={handle[0]} cy={-handle[1]} r={20 * metresPerPx} />
              <circle cx={handle[0]} cy={-handle[1]} r={8 * metresPerPx} />
            </g>
          ) : null}
          {ghost && cross && tool === 'item' ? <path className="drawing" d={ringPath([itemRing({ ...ghost, positionM: [...cross.at, 0] })])} /> : null}
          {drawing.length > 1 && tool !== 'item' ? <path className="drawing" d={tool === 'space' || tool === 'room' ? ringPath([drawing]) : linePath(drawing)} /> : null}
          {points.map((p, i) => <circle key={i} className="point" cx={p[0]} cy={-p[1]} r={size * 0.6} />)}
          {cross ? <path className={`cross ${cross.to}`} d={`M${String(cross.at[0] - size * 1.6)} ${String(-cross.at[1])}h${String(size * 3.2)}M${String(cross.at[0])} ${String(-cross.at[1] - size * 1.6)}v${String(size * 3.2)}`} /> : null}
          {cross && measure ? <text className="measure" x={cross.at[0]} y={-cross.at[1] - size * 2.4} fontSize={14 * metresPerPx} strokeWidth={4 * metresPerPx}>{measure}</text> : null}
        </svg>
      </div>
      <p id="plan-keys" className="keys">{t.toolHint[tool]} {t.keys}</p>
      <output className="hidden">{cross ? `x ${formatNumber(cross.at[0], lang, 2)} m, y ${formatNumber(cross.at[1], lang, 2)} m${measure ? `, ${measure}` : ''}` : ''}</output>
    </div>
  );
}
