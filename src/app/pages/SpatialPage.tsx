import { useMemo, useRef, useState } from 'react';
import { matchAreas, reviewOf } from '../../cad/edits/review.ts';
import { contains } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import type { EditCommand, FloorPlan } from '../../core/schema/index.ts';
import { linesBounds, planPaths } from '../../scene/plan-paths.ts';
import { FinishLegend } from '../components/PlanPicture.tsx';
import { ALL_LAYERS, PlanLegend, ViewPills, type Layers, type Mode } from '../components/PlanView.tsx';
import { RulerSlider } from '../components/RulerSlider.tsx';
import { SpaceView } from '../components/SpaceView.tsx';
import { usePicture } from '../components/picture.ts';
import { ISOMETRIC, MAX_ZOOM, WHOLE } from '../components/view.ts';
import { formatNumber } from '../lang.ts';
import { ElementPanel } from '../review/ElementPanel.tsx';
import { FileBar } from '../review/FileBar.tsx';
import { Lists } from '../review/Lists.tsx';
import type { Target } from '../review/Lists.tsx';
import { PlanEditor } from '../review/PlanEditor.tsx';
import { OPENING_KINDS, REVIEW_TEXT } from '../review/text.ts';
import type { Tool } from '../review/text.ts';
import { TEXT } from '../text.ts';
import { ModulePage } from './ModulePage.tsx';
import type { PlanPageProps } from './props.ts';

export function SpatialPage(props: PlanPageProps) {
  const { module: m, lang, project } = props;
  return (
    <ModulePage module={m} lang={lang}>
      <FileBar project={project} lang={lang} />
      <Workbench key={project.opened} {...props} />
    </ModulePage>
  );
}

const TOOLS: readonly Tool[] = ['select', 'split', 'wall', 'opening', 'space'];
/** Width of the part of the plan that is shown around an item of a list. */
const FOCUS_M = 16;
/** Two clicks at one place, as a double click makes them, are one point. */
const SAME_POINT_M = 0.02;

const idsIn = (plan: FloorPlan): Set<string> => new Set([plan.spaces, plan.walls, plan.columns, plan.openings, plan.virtualBoundaries, plan.items].flatMap((list) => list.map((e) => e.id)));
/** What to have picked after a change: what it made, or what is left of what was picked. */
const pickedAfter = (plan: FloorPlan, command: EditCommand, before: readonly string[]): string[] => {
  const created = plan.edits.at(-1)?.created.map((c) => c.id) ?? [];
  if (command.type === 'add-wall' || command.type === 'add-opening' || command.type === 'add-space') return created.slice(-1);
  const ids = idsIn(plan);
  return (command.type === 'merge' ? command.targets : before).filter((id) => ids.has(id));
};

/** Plan with its tools, what is picked, and the lists beside them. */
function Workbench({ lang, project, selected, onSelect }: PlanPageProps) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const { plan, session: { findings }, underlay } = project;
  const [layers, setLayers] = useState<Layers>(ALL_LAYERS);
  const [lines, setLines] = useState(true);
  const [mode, setMode] = useState<Mode>('lines');
  const [stand, setStand] = useState(ISOMETRIC);
  const [emphasis, setEmphasis] = useState(false);
  const [view, setView] = useState(WHOLE);
  const [picked, setPicked] = useState<readonly string[]>([selected]);
  const [tool, setTool] = useState<Tool>('select');
  const [points, setPoints] = useState<readonly Point[]>([]);
  const [shown, setShown] = useState<Target | null>(null);
  const [layer, setLayer] = useState<number | null>(null);
  const [thickness, setThickness] = useState(0.1);
  const [width, setWidth] = useState(0.9);
  const [kind, setKind] = useState<FloorPlan['openings'][number]['kind']>('door');
  const figure = useRef<HTMLElement>(null);
  // Without walls, because the rules do not know the layers yet, the drawing itself has to be seen.
  const whole = useMemo(() => (underlay && plan.walls.length === 0 && plan.spaces.length === 0 ? linesBounds(underlay.lines) : null), [underlay, plan]);
  const paths = useMemo(() => ({ ...planPaths(plan), ...(whole ? { bounds: whole } : {}) }), [plan, whole]);
  const picture = usePicture(plan, paths, layers.items, mode !== 'lines');
  const aside = mode === 'space' && picture.state !== 'failed';
  const rendered = mode !== 'lines' && picture.state === 'ready';
  const review = useMemo(() => reviewOf(plan, findings.tags, findings.notes), [plan, findings]);
  const areas = useMemo(() => matchAreas(plan, findings.areas), [plan, findings]);

  const choose = (ids: readonly string[]) => {
    setPicked(ids);
    const [only] = ids;
    if (ids.length === 1 && plan.spaces.some((s) => s.id === only && s.status !== 'rejected')) onSelect(only ?? '');
  };
  const edit = (command: EditCommand): FloorPlan | null => {
    const next = project.apply(command);
    setPoints([]);
    if (next) {
      setPicked(pickedAfter(next, command, picked));
      setShown(null);
    }
    return next;
  };
  const show = (target: Target) => {
    setView({ zoom: Math.min(MAX_ZOOM, Math.max(view.zoom, (paths.bounds.maxX - paths.bounds.minX) / FOCUS_M, 1)), centre: target.at });
    setShown(target);
    choose(target.pick === undefined ? [] : [target.pick]);
    // On a phone the lists stand below the plan.
    figure.current?.scrollIntoView({ block: 'nearest' });
  };
  const change = (next: Tool) => {
    setTool(next);
    setPoints([]);
    // Shapes are drawn on the plan, where a place is exact.
    if (next !== 'select' && mode === 'space') setMode('picture');
  };
  const look = (next: Mode) => {
    if (next === 'space') change('select');
    setMode(next);
  };
  const draw = (list: readonly Point[]) => {
    const [a, b] = list;
    if (tool === 'opening' && a) edit({ type: 'add-opening', kind, atM: [a[0], a[1]], widthM: width });
    else if (tool === 'wall' && a && b) edit({ type: 'add-wall', lineM: [[a[0], a[1]], [b[0], b[1]]], thicknessM: thickness });
    else setPoints(list);
  };
  const pickAt = (id: string | null, more: boolean) => {
    setShown(null);
    const isSpace = plan.spaces.some((s) => s.id === id);
    // Only spaces can be picked together: joining and grouping are the changes that need several.
    if (id !== null && more && isSpace) choose(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked.filter((p) => plan.spaces.some((s) => s.id === p)), id]);
    else choose(id === null ? [] : [id]);
  };
  const drawn = points.filter((p, i) => i === 0 || Math.hypot(p[0] - (points[i - 1]?.[0] ?? 0), p[1] - (points[i - 1]?.[1] ?? 0)) > SAME_POINT_M).map(([x, y]): [number, number] => [x, y]);
  const complete = (tool === 'split' && drawn.length >= 2) || (tool === 'space' && drawn.length >= 3);
  const finish = () => {
    if (!complete) return;
    if (tool === 'space') {
      if (edit({ type: 'add-space', outlineM: drawn })) setTool('select');
      return;
    }
    const [a = [0, 0], b = [0, 0]] = drawn;
    const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const target = picked.find((id) => plan.spaces.some((s) => s.id === id)) ?? plan.spaces.find((s) => s.status !== 'rejected' && contains([s.outlineM, ...s.holesM ?? []], middle))?.id ?? '';
    if (edit({ type: 'split', target, lineM: drawn })) setTool('select');
  };
  const cancel = () => {
    if (points.length > 0) setPoints([]);
    else if (tool !== 'select') setTool('select');
    else setPicked([]);
  };
  const metres = (value: number, set: (value: number) => void, label: string, max: number) => (
    <label>{label}<input type="number" min="0.02" max={max} step="0.01" value={value} onChange={(e) => { const next = e.currentTarget.valueAsNumber; if (next > 0 && next <= max) set(next); }} /></label>
  );

  return (
    <div className="workbench">
      <div className="stage">
        <div className="tool-bar">
          <fieldset>
            <legend>{t.tools}</legend>
            <div className="pills">
              {TOOLS.map((name) => <button key={name} type="button" aria-pressed={tool === name} onClick={() => { change(name); }}>{t.tool[name]}</button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>{own.view}</legend>
            <div className="pills">
              <ViewPills lang={lang} mode={mode} onMode={look} state={picture.state} emphasis={emphasis} onEmphasis={setEmphasis} />
            </div>
          </fieldset>
        </div>
        {tool === 'select' ? null : (
          <div className="fields drawing-fields">
            {tool === 'wall' ? metres(thickness, setThickness, t.thickness, 2) : null}
            {tool === 'opening' ? (
              <>
                <label>{t.kind}<select value={kind} onChange={(e) => { setKind(OPENING_KINDS.find((k) => k === e.currentTarget.value) ?? 'door'); }}>{OPENING_KINDS.map((k) => <option key={k} value={k}>{t.openingKind[k]}</option>)}</select></label>
                {metres(width, setWidth, t.width, 30)}
              </>
            ) : null}
            {tool === 'split' || tool === 'space' ? <button type="button" disabled={!complete} onClick={finish}>{t.finish}</button> : null}
            {tool === 'opening' ? null : <button type="button" disabled={points.length === 0} onClick={() => { setPoints(points.slice(0, -1)); }}>{t.removePoint}</button>}
            <button type="button" onClick={() => { change('select'); }}>{t.cancel}</button>
          </div>
        )}
        <figure ref={figure}>
          {aside ? (
            <SpaceView
              plan={plan} paths={paths} picture={picture} label={project.name ?? own.planLabel} lang={lang} picked={picked} onPick={pickAt} emphasis={emphasis} names={layers.names} view={view} onView={setView} stand={stand} onStand={setStand}
              outline={shown?.outline ?? null} mark={shown && shown.pick === undefined && !shown.outline ? shown.at : null}
            />
          ) : (
          <PlanEditor
            plan={plan} paths={paths} underlay={lines ? underlay : null} layer={layer} label={project.name ?? own.planLabel} lang={lang} layers={layers} view={view} onView={setView}
            picked={picked} tool={tool} points={points} onPoints={draw} onFinish={finish} onCancel={cancel} outline={shown?.outline ?? null} mark={shown && shown.pick === undefined && !shown.outline ? shown.at : null}
            picture={mode === 'picture' ? picture : null} emphasis={emphasis} onPick={pickAt}
          />
          )}
          {project.name === null ? <figcaption>{own.planCaption}</figcaption> : null}
          {picture.state === 'failed' ? <p className="keys">{own.noPicture}</p> : null}
          {rendered ? <FinishLegend plan={plan} lang={lang} /> : <PlanLegend plan={plan} lang={lang} />}
        </figure>
        <div className="view-tools">
          {aside ? null : <RulerSlider label={own.zoom} value={Math.log2(view.zoom)} min={0} max={Math.log2(MAX_ZOOM)} step={0.25} shown={`${formatNumber(view.zoom, lang)}×`} onChange={(v) => { setView({ zoom: 2 ** v, centre: view.centre }); }} />}
          <div className="pills" role="group" aria-label={own.layers}>
            {aside ? null : <button type="button" onClick={() => { setView(WHOLE); }}>{t.showAll}</button>}
            {(['openings', 'items', 'names'] as const).filter((key) => key !== 'openings' || !rendered).map((key) => (
              <button key={key} type="button" aria-pressed={layers[key]} onClick={() => { setLayers({ ...layers, [key]: !layers[key] }); }}>{own.layer[key]}</button>
            ))}
            {underlay && !rendered && !aside ? <button type="button" aria-pressed={lines} onClick={() => { setLines(!lines); }}>{t.drawingLines}</button> : null}
          </div>
        </div>
        <ElementPanel plan={plan} lang={lang} picked={picked} onPick={(id) => { setShown(null); choose([id]); }} onEdit={edit} />
      </div>
      <Lists project={project} lang={lang} review={review} areas={areas} picked={picked} onShow={show} onEdit={edit} layer={layer} onLayer={setLayer} />
    </div>
  );
}
