import { useEffect, useMemo, useRef } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { Region } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { FINISHES, floorLooks } from '../../scene/finishes.ts';
import { projector } from '../../scene/camera.ts';
import type { Camera } from '../../scene/camera.ts';
import { placeLabels, roomSeen } from '../../scene/labels.ts';
import type { LabelRequest } from '../../scene/labels.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import type { Look } from '../../scene/plan-renderer.ts';
import { LOOKS } from '../../scene/surfaces.ts';
import { nameIn, type Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import type { Engine } from './picture.ts';

interface Props {
  readonly plan: FloorPlan;
  readonly engine: Engine;
  readonly look: Look;
  readonly width: number;
  readonly height: number;
  /** Spaces to emphasise, or null to show all alike. */
  readonly emphasis: readonly string[] | null;
  /** The user is moving the view, so a slow graphics chip may draw it coarser. */
  readonly moving?: boolean;
}

/** Place for the canvas of the picture behind an SVG drawing. */
export function PlanPicture({ plan, engine, look, width, height, emphasis, moving = false }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const { renderer, canvas } = engine;
  useEffect(() => { holder.current?.append(canvas); }, [canvas]);
  useEffect(() => { renderer.setView({ look, width, height, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), moving }); });
  const key = emphasis?.join(' ') ?? null;
  useEffect(() => {
    const chosen = new Set(key === null ? [] : key.split(' '));
    const regions = plan.spaces.filter((s) => chosen.has(s.id)).map((s): Region => [s.outlineM, ...s.holesM ?? []]);
    renderer.setEmphasis(regions.length > 0 ? regions : null);
  }, [renderer, plan, key]);
  return <div className="picture" ref={holder} aria-hidden="true" />;
}

interface NamesProps {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly lang: Lang;
  readonly selected: readonly string[];
  /** Text height, in metres on the plan and in pixels in a view from the side. */
  readonly size: number;
}

/** Names of the spaces, placed so that none covers another. `roomOf` tells where a name may stand and how much room it has. */
const useLabels = ({ plan, paths, lang, selected, size }: NamesProps, roomOf: (space: PlanPaths['spaces'][number]) => Pick<LabelRequest, 'at' | 'widthM' | 'heightM'> | null) => {
  const looks = useMemo(() => floorLooks(plan), [plan]);
  const named = useMemo(() => {
    const spaces = new Map(plan.spaces.map((s) => [s.id, s]));
    return paths.spaces.flatMap((shape) => {
      const space = spaces.get(shape.id);
      return space ? [{ shape, text: nameIn(space.name, lang), area: areaWithHolesM2(space.outlineM, space.holesM), nameless: looks.get(shape.id)?.use === 'unused' }] : [];
    });
  }, [plan, paths, lang, looks]);
  // Spaces nobody named are left out unless they are selected.
  const labels = placeLabels(named.flatMap(({ shape, text, area, nameless }) => {
    const chosen = selected.includes(shape.id);
    const room = nameless && !chosen ? null : roomOf(shape);
    return room ? [{ id: shape.id, text, ...room, weight: area + (chosen ? 1e6 : 0) }] : [];
  }), size);
  return labels.map(({ id, lines, at: [x, y], upright }) => (
    <text key={id} data-space={id} className={looks.get(id)?.finish === 'highlight' ? 'name way' : 'name'} x={x} y={-y + size * (0.35 - (lines.length - 1) * 0.6)} fontSize={size} strokeWidth={size * 0.3} transform={upright ? `rotate(-90 ${String(x)} ${String(-y)})` : undefined}>
      {lines.map((line, i) => <tspan key={line} x={x} dy={i === 0 ? 0 : size * 1.2}>{line}</tspan>)}
    </text>
  ));
};

/** Names over the plan seen from above. */
export function PlanNames(props: NamesProps) {
  return useLabels(props, ({ label, labelWidthM, heightM }) => ({ at: label, widthM: labelWidthM, heightM }));
}

interface SeenProps extends NamesProps {
  readonly camera: Camera;
  readonly width: number;
  readonly height: number;
}
/** Names over the building seen from the side. */
export function SeenNames({ camera, width, height, ...props }: SeenProps) {
  const project = projector(camera, width, height);
  return useLabels(props, ({ label, labelWidthM, heightM }) => {
    const seen = project([label[0], label[1], 0]);
    if (!seen || seen.x < 0 || seen.x > width || seen.y < 0 || seen.y > height) return null;
    const room = roomSeen(camera, seen, labelWidthM, heightM);
    return { at: [seen.x, -seen.y], widthM: room.width, heightM: room.height };
  });
}

/** Materials in the picture. Hardly any drawing names them, so the list says that they are estimates. */
export function FinishLegend({ plan, lang }: { readonly plan: FloorPlan; readonly lang: Lang }) {
  const t = TEXT[lang];
  const looks = useMemo(() => floorLooks({ ...plan, spaces: plan.spaces.filter((s) => s.status !== 'rejected') }), [plan]);
  const found = [...looks.values()];
  return (
    <div className="finishes">
      <ul className="legend">
        {FINISHES.filter((f) => found.some((l) => l.finish === f)).map((f) => (
          <li key={f}><span className="swatch" style={{ background: LOOKS[`floor-${f}`].colour }} />{t.finish[f]}</li>
        ))}
      </ul>
      {found.some((l) => l.basis === 'assumed') ? <p className="keys">{t.finishNote}</p> : null}
    </div>
  );
}
