import { memo, useMemo, useState } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { textWidth } from '../../scene/labels.ts';
import { fitBox, planPaths, viewBoxAt } from '../../scene/plan-paths.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import { formatNumber, nameIn, type Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import { FinishLegend, PlanNames, PlanPicture } from './PlanPicture.tsx';
import { SpaceView } from './SpaceView.tsx';
import { NAME_PX, PLAN_MARGIN_M, frameStyle, useSize } from './frame.ts';
import { usePicture } from './picture.ts';
import type { PictureState } from './picture.ts';
import { ISOMETRIC, WHOLE } from './view.ts';

export interface Layers {
  readonly openings: boolean;
  readonly items: boolean;
  readonly lamps: boolean;
  readonly names: boolean;
}
interface ShapesProps {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly lang: Lang;
  readonly selected: readonly string[];
  readonly onSelect?: (id: string) => void;
  readonly layers: Layers;
  /** Text height in metres. */
  readonly size: number;
  /** A rendered picture lies behind, so only what can be picked and the names are drawn. */
  readonly picture?: boolean;
}

export const ALL_LAYERS: Layers = { openings: true, items: true, lamps: true, names: true };
/** The plan itself, drawn anew only when it changes: a real one has hundreds of spaces and thousands of walls. */
export const PlanShapes = memo(function PlanShapes({ plan, paths, lang, selected, onSelect, layers, size, picture = false }: ShapesProps) {
  const spaces = useMemo(() => new Map(plan.spaces.map((s) => [s.id, s])), [plan]);
  const floors = paths.spaces.map((s) => (
    <path key={s.id} className={selected.includes(s.id) ? 'space selected' : 'space'} d={s.outline} onClick={onSelect && (() => { onSelect(s.id); })} />
  ));
  if (picture) return <>{floors}{layers.names ? <PlanNames plan={plan} paths={paths} lang={lang} selected={selected} size={size} /> : null}</>;
  return (
    <>
      {floors}
      {layers.items ? <path className="items" d={paths.items} /> : null}
      <path className="walls" d={paths.walls} />
      <path className="columns" d={paths.columns} />
      {layers.openings ? (
        <>
          <path className="gaps" d={paths.gaps} />
          <path className="door" d={paths.openings.door} />
          <path className="window" d={paths.openings.window} />
          <path className="shutter" d={paths.openings.shutter} />
        </>
      ) : null}
      <path className="boundary" d={paths.boundaries} />
      {layers.lamps ? <path className="lamps" d={paths.lamps} /> : null}
      {layers.names ? paths.spaces.map((s) => {
        const space = spaces.get(s.id);
        if (!space) return null;
        const name = nameIn(space.name, lang);
        const area = `${formatNumber(areaWithHolesM2(space.outlineM, space.holesM), lang)} m²`;
        // A name that does not fit would cover the neighbouring space. Zooming in brings it back.
        if (textWidth(name) * size > s.labelWidthM * 0.94 || size * 1.4 > s.heightM) return null;
        const both = textWidth(area) * size <= s.labelWidthM * 0.94 && size * 3.2 <= s.heightM;
        return (
          <text key={s.id} x={s.label[0]} y={-s.label[1] + (both ? -0.15 : 0.35) * size} fontSize={size} strokeWidth={size * 0.28}>
            {name}
            {both ? <tspan className="area" x={s.label[0]} dy={size * 1.35}>{area}</tspan> : null}
          </text>
        );
      }) : null}
      {layers.names && layers.items ? plan.items.map((item) => {
        if (!item.name || item.status === 'rejected') return null;
        const name = nameIn(item.name, lang);
        if (textWidth(name) * size > Math.max(item.widthM, item.depthM)) return null;
        return <text key={item.id} className="thing" x={item.positionM[0]} y={-item.positionM[1] + 0.35 * size} fontSize={size} strokeWidth={size * 0.28}>{name}</text>;
      }) : null}
    </>
  );
});

interface Props {
  readonly plan: FloorPlan;
  readonly label: string;
  readonly lang: Lang;
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}

/** Rendered plan for choosing spaces, or lines while it is being made and where it cannot be. */
export function PlanView({ plan, label, lang, selected, onSelect }: Props) {
  const t = TEXT[lang];
  const paths = useMemo(() => planPaths(plan), [plan]);
  const [measure, { width, height }] = useSize<SVGSVGElement>();
  const [mode, setMode] = useState<Mode>('picture');
  const [emphasis, setEmphasis] = useState(false);
  const [view, setView] = useState(WHOLE);
  const [stand, setStand] = useState(ISOMETRIC);
  const rendered = usePicture(plan, paths, ALL_LAYERS, mode !== 'lines');
  const box = fitBox(viewBoxAt(paths.bounds, PLAN_MARGIN_M), width, height);
  const chosen = useMemo(() => [selected], [selected]);
  const failed = rendered.state === 'failed';
  const picture = rendered.state === 'ready' && mode === 'picture';
  return (
    <>
      {mode === 'space' && !failed ? (
        <SpaceView
          plan={plan} paths={paths} picture={rendered} label={label} lang={lang} picked={chosen} emphasis={emphasis} names view={view} onView={setView} stand={stand} onStand={setStand}
          onPick={(id) => { if (id !== null && plan.spaces.some((s) => s.id === id)) onSelect(id); }}
        />
      ) : (
        <div className="paper">
          {picture && rendered.engine ? <PlanPicture plan={plan} engine={rendered.engine} look={{ projection: 'top', box }} width={width} height={height} emphasis={emphasis ? chosen : null} /> : null}
          <svg className={picture ? 'plan on-picture' : 'plan'} style={frameStyle(paths)} ref={measure} role="img" aria-label={label} viewBox={`${String(box.x)} ${String(box.y)} ${String(box.width)} ${String(box.height)}`}>
            <PlanShapes plan={plan} paths={paths} lang={lang} selected={chosen} onSelect={onSelect} layers={ALL_LAYERS} size={((picture ? NAME_PX + 2 : NAME_PX) * box.width) / width} picture={picture} />
          </svg>
        </div>
      )}
      <div className="pills view-pills" role="group" aria-label={t.view}>
        <ViewPills lang={lang} mode={mode} onMode={setMode} state={rendered.state} emphasis={emphasis} onEmphasis={setEmphasis} />
      </div>
      {failed ? <p className="keys">{t.noPicture}</p> : null}
      {rendered.state === 'ready' && mode !== 'lines' ? <FinishLegend plan={plan} lang={lang} /> : <PlanLegend plan={plan} lang={lang} />}
    </>
  );
}

/** Lines, the plan with materials, or the building from the side. */
export type Mode = 'lines' | 'picture' | 'space';
interface PillsProps {
  readonly lang: Lang;
  readonly mode: Mode;
  readonly onMode: (mode: Mode) => void;
  readonly state: PictureState;
  readonly emphasis: boolean;
  readonly onEmphasis: (emphasis: boolean) => void;
}
export function ViewPills({ lang, mode, onMode, state, emphasis, onEmphasis }: PillsProps) {
  const t = TEXT[lang];
  const failed = state === 'failed';
  return (
    <>
      {(['picture', 'space'] as const).map((name) => (
        <button key={name} type="button" aria-pressed={mode === name && !failed} disabled={failed} onClick={() => { onMode(mode === name ? 'lines' : name); }}>{t[name]}</button>
      ))}
      <button type="button" aria-pressed={emphasis} disabled={mode === 'lines' || state !== 'ready'} onClick={() => { onEmphasis(!emphasis); }}>{t.emphasis}</button>
    </>
  );
}

/** Names only what the plan contains. */
export function PlanLegend({ plan, lang }: { readonly plan: FloorPlan; readonly lang: Lang }) {
  const t = TEXT[lang].legend;
  const shown = (['door', 'window', 'shutter', 'boundary'] as const).filter((kind) => (
    kind === 'boundary' ? plan.virtualBoundaries.length > 0 : plan.openings.some((o) => o.kind === kind)
  ));
  return (
    <ul className="legend">
      {shown.map((kind) => (
        <li key={kind}><svg viewBox="0 0 28 8" aria-hidden="true"><path className={kind} d="M0 4H28" /></svg>{t[kind]}</li>
      ))}
    </ul>
  );
}
