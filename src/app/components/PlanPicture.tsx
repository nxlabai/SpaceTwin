import { useEffect, useMemo, useRef, useState } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { Region } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { FINISHES, floorLooks } from '../../scene/finishes.ts';
import { placeLabels } from '../../scene/labels.ts';
import type { PlanPaths, ViewBox } from '../../scene/plan-paths.ts';
import type { PlanRenderer, Projection } from '../../scene/plan-renderer.ts';
import { LOOKS } from '../../scene/surfaces.ts';
import { nameIn, type Lang } from '../lang.ts';
import { TEXT } from '../text.ts';

/** `lines`: the picture is not ready, so the line plan has to stand in. `failed`: this browser cannot draw it. */
export type PictureState = 'lines' | 'ready' | 'failed';

interface Props {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly box: ViewBox;
  readonly width: number;
  readonly height: number;
  readonly projection: Projection;
  /** Spaces to emphasise, or null to show all alike. */
  readonly emphasis: readonly string[] | null;
  readonly items: boolean;
  readonly onState: (state: PictureState) => void;
}

/** Light map of phones and tablets, whose graphics chips are slower. */
const SMALL_MAP = 2_000_000;

/** Rendered plan behind the SVG. Three.js is only loaded when a picture is wanted. */
export function PlanPicture({ plan, paths, box, width, height, projection, emphasis, items, onState }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [made, setMade] = useState<{ readonly renderer: PlanRenderer; readonly meshesOf: (plan: FloorPlan) => Parameters<PlanRenderer['setPlan']>[0] } | null>(null);
  const report = useRef(onState);
  useEffect(() => { report.current = onState; }, [onState]);

  useEffect(() => {
    // A canvas of its own for each renderer, because a context that was given back cannot be used again.
    const canvas = document.createElement('canvas');
    let renderer: PlanRenderer | null = null;
    let gone = false;
    const fail = () => { if (!gone) report.current('failed'); };
    canvas.addEventListener('webglcontextlost', fail);
    void (async () => {
      try {
        const [{ PlanRenderer: Renderer }, { planMeshes }] = await Promise.all([import('../../scene/plan-renderer.ts'), import('../../scene/plan-mesh.ts')]);
        if (gone) return;
        renderer = new Renderer(canvas, window.matchMedia('(pointer: coarse)').matches ? { mapTexels: SMALL_MAP } : {});
        holder.current?.append(canvas);
        setMade({ renderer, meshesOf: planMeshes });
      } catch {
        // No WebGL2, or none left: the page then says so and keeps the lines.
        fail();
      }
    })();
    return () => {
      gone = true;
      setMade(null);
      renderer?.dispose();
      canvas.remove();
    };
  }, []);

  const shown = useMemo(() => (items ? plan : { ...plan, items: [] }), [plan, items]);
  // The first picture needs to know its size, but a new size needs no new light.
  useEffect(() => { made?.renderer.setView({ box, projection, width, height, pixelRatio: Math.min(window.devicePixelRatio || 1, 2) }); });
  useEffect(() => {
    if (!made) return undefined;
    let current = true;
    void made.renderer.setPlan(made.meshesOf(shown), paths.bounds).then(() => { if (current) report.current('ready'); });
    return () => { current = false; };
  }, [made, shown, paths.bounds]);
  const key = emphasis?.join(' ') ?? null;
  useEffect(() => {
    if (!made) return;
    const chosen = new Set(key === null ? [] : key.split(' '));
    const regions = shown.spaces.filter((s) => chosen.has(s.id)).map((s): Region => [s.outlineM, ...s.holesM ?? []]);
    made.renderer.setEmphasis(regions.length > 0 ? regions : null);
  }, [made, shown, key]);

  return <div className="picture" ref={holder} aria-hidden="true" />;
}

interface NamesProps {
  readonly plan: FloorPlan;
  readonly paths: PlanPaths;
  readonly lang: Lang;
  readonly selected: readonly string[];
  /** Text height in metres. */
  readonly size: number;
}

/** Names of the spaces over the picture. Spaces nobody named are left out unless they are selected. */
export function PlanNames({ plan, paths, lang, selected, size }: NamesProps) {
  const looks = useMemo(() => floorLooks(plan), [plan]);
  const labels = useMemo(() => {
    const spaces = new Map(plan.spaces.map((s) => [s.id, s]));
    return placeLabels(paths.spaces.flatMap(({ id, label, labelWidthM, heightM }) => {
      const space = spaces.get(id);
      const chosen = selected.includes(id);
      if (!space || (looks.get(id)?.use === 'unused' && !chosen)) return [];
      return [{ id, text: nameIn(space.name, lang), at: label, widthM: labelWidthM, heightM, weight: areaWithHolesM2(space.outlineM, space.holesM) + (chosen ? 1e6 : 0) }];
    }), size);
  }, [plan, paths, lang, selected, size, looks]);
  return labels.map(({ id, lines, at: [x, y], upright }) => (
    <text key={id} className={looks.get(id)?.finish === 'highlight' ? 'name way' : 'name'} x={x} y={-y + size * (0.35 - (lines.length - 1) * 0.6)} fontSize={size} strokeWidth={size * 0.3} transform={upright ? `rotate(-90 ${String(x)} ${String(-y)})` : undefined}>
      {lines.map((line, i) => <tspan key={line} x={x} dy={i === 0 ? 0 : size * 1.2}>{line}</tspan>)}
    </text>
  ));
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
