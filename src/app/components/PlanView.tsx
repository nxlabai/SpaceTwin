import { useCallback, useMemo, useState } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { planPaths, viewBoxAt } from '../../scene/plan-paths.ts';
import { formatNumber, nameIn, type Lang } from '../lang.ts';
import { TEXT } from '../text.ts';

export interface Layers {
  readonly openings: boolean;
  readonly items: boolean;
  readonly names: boolean;
}
interface Props {
  readonly plan: FloorPlan;
  readonly label: string;
  readonly lang: Lang;
  readonly selected: string;
  readonly onSelect: (id: string) => void;
  readonly layers?: Layers;
  readonly zoom?: number;
}

const ALL: Layers = { openings: true, items: true, names: true };
const MARGIN_M = 0.6;
const NAME_PX = 13;
/** Rough width of a text in units of its size: Korean letters are square, Latin ones about half as wide. */
const textWidth = (text: string): number => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x1100 ? 1 : 0.56), 0);

/**
 * Line plan for choosing spaces. The rendered plan with materials is a later step.
 * Spaces can be clicked here; the list or menu beside the plan does the same for the keyboard.
 */
export function PlanView({ plan, label, lang, selected, onSelect, layers = ALL, zoom = 1 }: Props) {
  const paths = useMemo(() => planPaths(plan), [plan]);
  const [widthPx, setWidthPx] = useState(800);
  const measure = useCallback((svg: SVGSVGElement | null) => {
    if (!svg) return undefined;
    const observer = new ResizeObserver(([entry]) => { if (entry && entry.contentRect.width > 0) setWidthPx(entry.contentRect.width); });
    observer.observe(svg);
    return () => { observer.disconnect(); };
  }, []);
  const view = viewBoxAt(paths.bounds, MARGIN_M, zoom, paths.spaces.find((s) => s.id === selected)?.label);
  const metresPerPx = view.width / widthPx;
  const size = NAME_PX * metresPerPx;

  return (
    <svg className="plan" ref={measure} role="img" aria-label={label} viewBox={`${String(view.x)} ${String(view.y)} ${String(view.width)} ${String(view.height)}`}>
      {paths.spaces.map((s) => (
        <path key={s.id} className={s.id === selected ? 'space selected' : 'space'} d={s.outline} onClick={() => { onSelect(s.id); }} />
      ))}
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
      {layers.names ? paths.spaces.map((s) => {
        const space = plan.spaces.find((p) => p.id === s.id);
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
    </svg>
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
