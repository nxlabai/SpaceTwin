import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Point } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { HIGHEST_DEG, LOWEST_DEG, floorAt, projector } from '../../scene/camera.ts';
import { footprint } from '../../scene/footprint.ts';
import { pickSeen } from '../../scene/pick.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import { formatNumber } from '../lang.ts';
import type { Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import type { Picture } from './picture.ts';
import { PlanPicture, SeenNames } from './PlanPicture.tsx';
import { NAME_PX, frameStyle, useSize } from './frame.ts';
import { RulerSlider } from './RulerSlider.tsx';
import { ISOMETRIC, MAX_ZOOM, WHOLE, cameraOf } from './view.ts';
import type { Stand, View } from './view.ts';

interface Props {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly picture: Picture;
  readonly label: string;
  readonly lang: Lang;
  readonly picked: readonly string[];
  readonly onPick: (id: string | null, more: boolean) => void;
  /** Turns the picked items by a quarter, or removes them. */
  readonly onTurn?: () => void;
  readonly onRemove?: () => void;
  readonly emphasis: boolean;
  readonly names: boolean;
  readonly view: View;
  readonly onView: (view: View) => void;
  readonly stand: Stand;
  readonly onStand: (stand: Stand) => void;
  /** Outline to show, such as an area of the designer. */
  readonly outline?: readonly Point[] | null;
  /** Place an item of a list speaks of. */
  readonly mark?: Point | null;
}
interface Spot { readonly x: number; readonly y: number }
interface Live { readonly view: View; readonly stand: Stand }
interface Press {
  readonly mode: 'turn' | 'move' | 'pinch' | 'over';
  /** Where the pointer was, or the middle between two fingers and how far they were apart. */
  readonly from: Spot;
  readonly apart: number;
  readonly live: Live;
  /** Space whose name was pressed. */
  readonly name: string | null;
  /** View so far, which may be newer than the one drawn last. */
  last: Live;
  moved: boolean;
}

/** Highest height walls are cut at. Above it they are whole. */
const WHOLE_WALLS_M = 2.7;
const TURN_PER_PX = 0.4;
const TILT_PER_PX = 0.25;
/** A press that moves less than this is a click. Fingers are less steady. */
const STILL_PX = { mouse: 4, touch: 10 } as const;
const REACH_PX = 6;
const STEP_DEG = 45;
const TURN_MS = 350;
const SPIN_MS = 12_000;

const nothing = () => undefined;
const between = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const middleOf = ([a, b]: readonly Spot[]): Spot => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? { x: 0, y: 0 });
const apartOf = ([a, b]: readonly Spot[]): number => (a && b ? Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) : 1);

/** The building from the side. It can be turned, moved, enlarged and picked from, with mouse, touch or keyboard. */
export function SpaceView({ plan, paths, picture, label, lang, picked, onPick, onTurn = nothing, onRemove = nothing, emphasis, names, view, onView, stand, onStand, outline = null, mark = null }: Props) {
  const t = TEXT[lang].aside;
  const keysId = useId();
  const [measure, { width, height }] = useSize<SVGSVGElement>();
  const frame = useRef<SVGSVGElement | null>(null);
  /** View during a movement. The page around learns of it at the end, so that only the picture is drawn anew. */
  const [live, setLive] = useState<Live | null>(null);
  const [motion, setMotion] = useState<{ readonly byDeg: number; readonly ms: number } | null>(null);
  const [pace, setPace] = useState<number | null>(null);
  const pointers = useRef(new Map<number, Spot>());
  const press = useRef<Press | null>(null);
  const now = live ?? { view, stand };
  const camera = cameraOf(now.view, now.stand, paths.bounds, width / height);
  const renderer = picture.state === 'ready' ? picture.engine?.renderer ?? null : null;

  const settle = (next: Live) => {
    setLive(null);
    onView(next.view);
    onStand(next.stand);
  };
  /** View in which the floor that was at a pixel is at another one, and larger or smaller. */
  const carried = (from: Live, start: Spot, end: Spot, factor: number): View => {
    const zoom = between(from.view.zoom * factor, 1, MAX_ZOOM);
    const before = cameraOf(from.view, from.stand, paths.bounds, width / height);
    const after = { ...before, spanM: (before.spanM * from.view.zoom) / zoom };
    const [a, b] = [floorAt(before, width, height, start.x, start.y), floorAt(after, width, height, end.x, end.y)];
    if (!a || !b) return { zoom, centre: before.target };
    const { minX, minY, maxX, maxY } = paths.bounds;
    return { zoom, centre: [between(before.target[0] + a[0] - b[0], minX, maxX), between(before.target[1] + a[1] - b[1], minY, maxY)] };
  };
  const zoomAt = (at: Spot, factor: number) => { onView(carried(now, at, at, factor)); };

  useEffect(() => {
    if (!motion) return undefined;
    const from: Live = { view, stand };
    const still = motion.ms === TURN_MS && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let [begun, frames, id] = [0, 0, 0];
    const step = (time: number) => {
      begun ||= time;
      frames += 1;
      const share = still ? 1 : Math.min(1, (time - begun) / motion.ms);
      const eased = motion.ms === TURN_MS ? 1 - (1 - share) ** 3 : share;
      const next: Live = { view: from.view, stand: { ...from.stand, azimuthDeg: (from.stand.azimuthDeg + motion.byDeg * eased + 360) % 360 } };
      if (share < 1) {
        setLive(next);
        id = requestAnimationFrame(step);
        return;
      }
      if (motion.ms === SPIN_MS) setPace(((frames - 1) * 1000) / (time - begun));
      setMotion(null);
      setLive(null);
      onStand(next.stand);
    };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(id); };
    // It runs from the view it starts in to its end.
  }, [motion]);
  const stop = () => {
    if (!motion) return;
    setMotion(null);
    settle(now);
  };

  const shape = picked.join(' ');
  useEffect(() => {
    renderer?.setOutlines([...shape.split(' ').flatMap((id) => { const region = footprint(plan, id); return region ? [region] : []; }), ...(outline ? [[outline]] : [])]);
  }, [renderer, plan, shape, outline]);

  const wheel = useRef<(event: WheelEvent) => void>(() => undefined);
  const spotOf = (event: { readonly clientX: number; readonly clientY: number }): Spot => {
    const { left, top } = frame.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return { x: event.clientX - left, y: event.clientY - top };
  };
  useEffect(() => {
    wheel.current = (event) => {
      // Without the key, the wheel scrolls the page as everywhere else.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      stop();
      zoomAt(spotOf(event), Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0025)));
    };
  });
  useEffect(() => {
    const element = frame.current;
    if (!element) return undefined;
    // React listens passively, which would let the browser zoom or scroll the page.
    const turned = (event: WheelEvent) => { wheel.current(event); };
    const touched = (event: TouchEvent) => { if (event.touches.length > 1) event.preventDefault(); };
    element.addEventListener('wheel', turned, { passive: false });
    element.addEventListener('touchstart', touched, { passive: false });
    element.addEventListener('touchmove', touched, { passive: false });
    return () => {
      element.removeEventListener('wheel', turned);
      element.removeEventListener('touchstart', touched);
      element.removeEventListener('touchmove', touched);
    };
  }, []);

  const down = (event: PointerEvent<SVGSVGElement>) => {
    stop();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, spotOf(event));
    const spots = [...pointers.current.values()];
    const mode = spots.length === 2 ? 'pinch' : spots.length > 2 ? 'over' : event.button !== 0 || event.shiftKey ? 'move' : 'turn';
    press.current = { mode, from: middleOf(spots), apart: apartOf(spots), live: press.current?.last ?? now, last: press.current?.last ?? now, name: event.target instanceof Element ? event.target.closest('[data-space]')?.getAttribute('data-space') ?? null : null, moved: spots.length > 1 };
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const begun = press.current;
    if (!begun || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, spotOf(event));
    const spots = [...pointers.current.values()];
    const at = middleOf(spots);
    const [dx, dy] = [at.x - begun.from.x, at.y - begun.from.y];
    if (!begun.moved && Math.hypot(dx, dy) <= (event.pointerType === 'mouse' ? STILL_PX.mouse : STILL_PX.touch)) return;
    begun.moved = true;
    const from = begun.live;
    if (begun.mode === 'turn') {
      const elevationDeg = between(from.stand.elevationDeg + dy * TILT_PER_PX, LOWEST_DEG, HIGHEST_DEG);
      begun.last = { view: from.view, stand: { ...from.stand, azimuthDeg: (((from.stand.azimuthDeg + dx * TURN_PER_PX) % 360) + 360) % 360, elevationDeg } };
    } else if (begun.mode !== 'over') begun.last = { view: carried(from, begun.from, at, begun.mode === 'pinch' ? apartOf(spots) / begun.apart : 1), stand: from.stand };
    setLive(begun.last);
  };
  const up = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    const begun = press.current;
    if (!begun) return;
    if (begun.moved) {
      settle(begun.last);
      // The finger that is left must not turn the building.
      press.current = pointers.current.size > 0 ? { ...begun, mode: 'over', live: begun.last } : null;
      return;
    }
    press.current = null;
    if (event.type === 'pointercancel' || event.button !== 0 || !renderer) return;
    // The wall in front often hides the floor of a space, but never its name.
    if (begun.name !== null) {
      onPick(begun.name, event.shiftKey);
      return;
    }
    const { x, y } = spotOf(event);
    const hit = renderer.hitAt(x, y);
    onPick(hit && pickSeen(plan, hit, (REACH_PX * camera.spanM) / height), event.shiftKey);
  };

  const keys = (event: KeyboardEvent<SVGSVGElement>) => {
    const centre: Spot = { x: width / 2, y: height / 2 };
    const step = height / 8;
    const go = (x: number, y: number) => { onView(carried(now, { x: centre.x + x * step, y: centre.y + y * step }, centre, 1)); };
    const turn = (byDeg: number, tiltDeg: number) => {
      onStand({ ...now.stand, azimuthDeg: (now.stand.azimuthDeg + byDeg + 360) % 360, elevationDeg: between(now.stand.elevationDeg + tiltDeg, LOWEST_DEG, HIGHEST_DEG) });
    };
    const shift = event.shiftKey;
    const actions: Readonly<Record<string, () => void>> = {
      ArrowLeft: () => { if (shift) go(-1, 0); else turn(-15, 0); }, ArrowRight: () => { if (shift) go(1, 0); else turn(15, 0); },
      ArrowUp: () => { if (shift) go(0, -1); else turn(0, 5); }, ArrowDown: () => { if (shift) go(0, 1); else turn(0, -5); },
      '+': () => { zoomAt(centre, 1.5); }, '=': () => { zoomAt(centre, 1.5); }, '-': () => { zoomAt(centre, 1 / 1.5); },
      Escape: () => { onPick(null, false); }, r: onTurn, R: onTurn, Delete: onRemove, Backspace: onRemove,
    };
    const action = actions[event.key];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    stop();
    action();
  };

  const seen = mark && projector(camera, width, height)([mark[0], mark[1], 0]);
  const attach = useMemo(() => (element: SVGSVGElement | null) => {
    frame.current = element;
    return measure(element);
  }, [measure]);
  return (
    <div className="editor">
      <div className="paper">
        {picture.engine && renderer ? (
          <PlanPicture plan={plan} engine={picture.engine} look={{ projection: 'space', camera, cutM: now.stand.cutM }} width={width} height={height} emphasis={emphasis ? picked : null} moving={live !== null && !motion} />
        ) : null}
        <svg
          ref={attach} className={renderer ? 'plan on-picture aside' : 'plan aside'} data-moving={live !== null && !motion} role="application" tabIndex={0} aria-label={t.label(label)} aria-describedby={keysId}
          viewBox={`0 0 ${String(width)} ${String(height)}`} style={{ ...frameStyle(paths), touchAction: 'pan-y' }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(event) => { event.preventDefault(); }} onKeyDown={keys}
        >
          {renderer ? null : <text x={width / 2} y={height / 2} fontSize={16}>{t.making}</text>}
          {renderer && names ? <SeenNames plan={plan} paths={paths} lang={lang} selected={picked} camera={camera} cutM={now.stand.cutM} width={width} height={height} size={NAME_PX + 2} /> : null}
          {seen ? <circle className="mark" cx={seen.x} cy={seen.y} r={13} /> : null}
        </svg>
      </div>
      <p id={keysId} className="keys">{t.keys}</p>
      <div className="aside-tools">
        <RulerSlider label={TEXT[lang].zoom} value={Math.log2(now.view.zoom)} min={0} max={Math.log2(MAX_ZOOM)} step={0.25} shown={`${formatNumber(now.view.zoom, lang)}×`} onChange={(v) => { stop(); onView({ zoom: 2 ** v, centre: now.view.centre }); }} />
        <RulerSlider label={t.tilt} value={now.stand.elevationDeg} min={LOWEST_DEG} max={HIGHEST_DEG} step={1} shown={`${formatNumber(now.stand.elevationDeg, lang, 0)}°`} onChange={(elevationDeg) => { stop(); onStand({ ...now.stand, elevationDeg }); }} />
        <RulerSlider label={t.cut} value={now.stand.cutM} min={0.3} max={WHOLE_WALLS_M} step={0.1} shown={now.stand.cutM >= WHOLE_WALLS_M ? t.uncut : `${formatNumber(now.stand.cutM, lang, 1)} m`} onChange={(cutM) => { stop(); onStand({ ...now.stand, cutM }); }} />
      </div>
      <div className="pills" role="group" aria-label={t.stand}>
        <button type="button" aria-pressed={now.stand.parallel} onClick={() => { stop(); onStand({ ...ISOMETRIC, cutM: now.stand.cutM }); }}>{t.isometric}</button>
        <button type="button" aria-pressed={!now.stand.parallel} onClick={() => { stop(); onStand({ ...now.stand, parallel: false }); }}>{t.perspective}</button>
        <button type="button" disabled={motion !== null} onClick={() => { setMotion({ byDeg: -STEP_DEG, ms: TURN_MS }); }}>{t.left}</button>
        <button type="button" disabled={motion !== null} onClick={() => { setMotion({ byDeg: STEP_DEG, ms: TURN_MS }); }}>{t.right}</button>
        <button type="button" onClick={() => { stop(); onView(WHOLE); }}>{t.whole}</button>
        <button type="button" disabled={!renderer} onClick={() => { if (motion?.ms === SPIN_MS) stop(); else { stop(); setPace(null); setMotion({ byDeg: 360, ms: SPIN_MS }); } }}>{motion?.ms === SPIN_MS ? t.stop : t.spin}</button>
      </div>
      <p className="keys" role="status">{pace === null ? '' : t.pace(formatNumber(pace, lang, 0), Math.round(width * Math.min(window.devicePixelRatio || 1, 2)), Math.round(height * Math.min(window.devicePixelRatio || 1, 2)))}</p>
    </div>
  );
}
