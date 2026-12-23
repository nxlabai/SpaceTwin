import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Underlay } from '../../cad/underlay.ts';
import type { Point } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { footprint } from '../../scene/footprint.ts';
import { fitBox, linePath, ringPath, viewBoxAt } from '../../scene/plan-paths.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import { pick } from '../../scene/pick.ts';
import { planLines, snap } from '../../scene/snap.ts';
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

/** Plan that can be moved, picked from and drawn on, with mouse, touch or keyboard. */
export function PlanEditor({ plan, paths, underlay, layer, label, lang, picked, onPick, layers, view, onView, tool, points, onPoints, onFinish, onCancel, outline, mark, picture, emphasis }: Props) {
  const t = REVIEW_TEXT[lang];
  const [measure, { width, height }] = useSize<SVGSVGElement>();
  const svg = useRef<SVGSVGElement | null>(null);
  const attach = useCallback((element: SVGSVGElement | null) => {
    svg.current = element;
    return measure(element);
  }, [measure]);
  const press = useRef<{ readonly x: number; readonly y: number; readonly centre: Point; moved: boolean } | null>(null);
  const [cross, setCross] = useState<Snapped | null>(null);
  const box = fitBox(viewBoxAt(paths.bounds, PLAN_MARGIN_M, view.zoom, view.centre ?? undefined), width, height);
  const rendered = picture?.state === 'ready';
  const metresPerPx = box.width / width;
  const centre: Point = [box.x + box.width / 2, -(box.y + box.height / 2)];
  // Lines to snap to are only needed while something is drawn.
  const lines = useMemo(() => (tool === 'select' ? [] : [planLines(plan), ...(underlay ? [underlay.lines] : [])]), [tool, plan, underlay]);

  const placeOf = (event: { readonly clientX: number; readonly clientY: number }): Point => {
    const frame = svg.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return [box.x + (event.clientX - frame.left) * metresPerPx, -(box.y + (event.clientY - frame.top) * metresPerPx)];
  };
  const snapped = (p: Point): Snapped => (tool === 'select' ? { at: p, to: 'free' } : snap(lines, p, SNAP_PX * metresPerPx, points[points.length - 1]));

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
    element?.addEventListener('wheel', listen, { passive: false });
    return () => { element?.removeEventListener('wheel', listen); };
  }, []);

  const click = (at: Point, more: boolean) => {
    if (tool === 'select') onPick(pick(plan, at, REACH_PX * metresPerPx, layers), more);
    else onPoints([...points, at]);
  };
  const down = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { x: event.clientX, y: event.clientY, centre, moved: false };
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const from = press.current;
    if (from && (from.moved || Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL_PX)) {
      from.moved = true;
      if (view.zoom > 1) onView({ zoom: view.zoom, centre: [from.centre[0] - (event.clientX - from.x) * metresPerPx, from.centre[1] + (event.clientY - from.y) * metresPerPx] });
      return;
    }
    if (tool !== 'select') setCross(snapped(placeOf(event)));
    else if (cross) setCross(null);
  };
  const up = (event: PointerEvent<SVGSVGElement>) => {
    const from = press.current;
    press.current = null;
    if (!from || from.moved) return;
    click(snapped(placeOf(event)).at, event.shiftKey);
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
      Enter: () => { click(snapped(at).at, event.shiftKey); },
      Backspace: () => { onPoints(points.slice(0, -1)); }, Escape: onCancel,
      '+': () => { zoomAt(at, 1.5); }, '=': () => { zoomAt(at, 1.5); }, '-': () => { zoomAt(at, 1 / 1.5); },
    };
    const action = actions[event.key];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    action();
  };

  const size = 7 * metresPerPx;
  const drawing = [...points, ...(cross && tool !== 'select' && points.length > 0 ? [cross.at] : [])];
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
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = null; }} onPointerLeave={() => { if (tool !== 'select') setCross(null); }}
          onDoubleClick={() => { if (tool === 'split' || tool === 'space') onFinish(); }} onKeyDown={keys} onBlur={() => { setCross(null); }}
        >
          <PlanShapes plan={plan} paths={paths} lang={lang} selected={picked} layers={layers} size={(rendered ? NAME_PX + 2 : NAME_PX) * metresPerPx} picture={rendered} />
          {picked.map((id) => {
            const shape = plan.spaces.some((s) => s.id === id) ? null : footprint(plan, id);
            return shape && <path key={id} className="picked" d={ringPath(shape)} />;
          })}
          {outline ? <path className="drawn-area" d={ringPath([outline])} /> : null}
          {mark ? <circle className="mark" cx={mark[0]} cy={-mark[1]} r={size * 1.8} /> : null}
          {drawing.length > 1 ? <path className="drawing" d={tool === 'space' ? ringPath([drawing]) : linePath(drawing)} /> : null}
          {points.map((p, i) => <circle key={i} className="point" cx={p[0]} cy={-p[1]} r={size * 0.6} />)}
          {cross ? <path className={`cross ${cross.to}`} d={`M${String(cross.at[0] - size * 1.6)} ${String(-cross.at[1])}h${String(size * 3.2)}M${String(cross.at[0])} ${String(-cross.at[1] - size * 1.6)}v${String(size * 3.2)}`} /> : null}
        </svg>
      </div>
      <p id="plan-keys" className="keys">{t.toolHint[tool]} {t.keys}</p>
      <output className="hidden">{cross ? `x ${formatNumber(cross.at[0], lang, 2)} m, y ${formatNumber(cross.at[1], lang, 2)} m` : ''}</output>
    </div>
  );
}
