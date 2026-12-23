import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { matchAreas, reviewOf } from '../../cad/edits/review.ts';
import { CATALOGUE, catalogueItem } from '../../core/catalogue.ts';
import { contains } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import type { EditCommand, FloorPlan } from '../../core/schema/index.ts';
import { lampRows } from '../../scene/place.ts';
import { linesBounds, planPaths } from '../../scene/plan-paths.ts';
import type { Bounds } from '../../scene/plan-paths.ts';
import { FinishLegend } from '../components/PlanPicture.tsx';
import { ALL_LAYERS, PlanLegend, ViewPills, type Layers, type Mode } from '../components/PlanView.tsx';
import { RulerSlider } from '../components/RulerSlider.tsx';
import { SpaceView } from '../components/SpaceView.tsx';
import { usePicture } from '../components/picture.ts';
import { ISOMETRIC, MAX_ZOOM, WHOLE } from '../components/view.ts';
import { formatNumber, nameIn } from '../lang.ts';
import { ElementPanel } from '../review/ElementPanel.tsx';
import { FileBar } from '../review/FileBar.tsx';
import { Lists } from '../review/Lists.tsx';
import type { Target } from '../review/Lists.tsx';
import { PlanEditor } from '../review/PlanEditor.tsx';
import { ITEM_CATEGORIES, OPENING_KINDS, REVIEW_TEXT } from '../review/text.ts';
import type { Tool } from '../review/text.ts';
import { TEXT } from '../text.ts';
import { ModulePage } from './ModulePage.tsx';
import type { PlanPageProps } from './props.ts';

export function SpatialPage(props: PlanPageProps) {
  const { module: m, lang, project } = props;
  const keys = useEffectEvent((event: KeyboardEvent) => {
    // Fields undo what was typed in them.
    if (!(event.ctrlKey || event.metaKey) || event.altKey || (event.target instanceof Element && event.target.closest('input:not([type="range"]), textarea'))) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) project.redo();
    else project.undo();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => { keys(event); };
    window.addEventListener('keydown', listen);
    return () => { window.removeEventListener('keydown', listen); };
  }, []);
  return (
    <ModulePage module={m} lang={lang}>
      <FileBar project={project} lang={lang} />
      <Workbench key={project.opened} {...props} />
    </ModulePage>
  );
}

const TOOLS: readonly Tool[] = ['select', 'item', 'room', 'split', 'wall', 'opening', 'space'];
const LAYERS = ['openings', 'items', 'lamps', 'names'] as const;
/** Sheet to draw on when there is no plan yet, and free floor around a plan that rooms are added to. */
const SHEET: Bounds = { minX: -4, minY: -4, maxX: 22, maxY: 14 };
const AROUND_M = 3;
/** New rooms get even sizes. */
const GRID_M = 0.1;
/** Width of the part of the plan that is shown around an item of a list. */
const FOCUS_M = 16;
/** Two clicks at one place, as a double click makes them, are one point. */
const SAME_POINT_M = 0.02;
const round = (v: number): number => Math.round(v * 1000) / 1000;

const idsIn = (plan: FloorPlan): Set<string> => new Set([plan.spaces, plan.walls, plan.columns, plan.openings, plan.virtualBoundaries, plan.items].flatMap((list) => list.map((e) => e.id)));
/** What to have picked after a change: what it made, or what is left of what was picked. */
const pickedAfter = (plan: FloorPlan, command: EditCommand, before: readonly string[]): string[] => {
  const created = plan.edits.at(-1)?.created.map((c) => c.id) ?? [];
  if (command.type === 'add-wall' || command.type === 'add-opening' || command.type === 'add-space') return created.slice(-1);
  if (command.type === 'add-item' || command.type === 'copy-item') return created;
  if (command.type === 'add-room') return created.filter((id) => plan.spaces.some((s) => s.id === id));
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
  // On an empty plan there is nothing else to do than to draw.
  const [tool, setTool] = useState<Tool>(plan.source === undefined && plan.spaces.length === 0 ? 'room' : 'select');
  const [points, setPoints] = useState<readonly Point[]>([]);
  const [shown, setShown] = useState<Target | null>(null);
  const [layer, setLayer] = useState<number | null>(null);
  const [thickness, setThickness] = useState(0.1);
  const [width, setWidth] = useState(0.9);
  const [kind, setKind] = useState<FloorPlan['openings'][number]['kind']>('door');
  const [rectangle, setRectangle] = useState(true);
  const [model, setModel] = useState('desk');
  const [turnedDeg, setTurnedDeg] = useState(0);
  const figure = useRef<HTMLElement>(null);
  // Without walls, because the rules do not know the layers yet, the drawing itself has to be seen.
  const whole = useMemo(() => (underlay && plan.walls.length === 0 && plan.spaces.length === 0 ? linesBounds(underlay.lines) : null), [underlay, plan]);
  const paths = useMemo(() => ({ ...planPaths(plan), ...(whole ? { bounds: whole } : {}) }), [plan, whole]);
  const empty = whole === null && plan.spaces.length === 0 && plan.walls.length === 0;
  const undrawn = plan.source === undefined;
  /** While rooms are drawn, the sheet reaches beyond the plan. */
  const sheet = useMemo(() => {
    if (!empty && tool !== 'room') return paths;
    const { minX, minY, maxX, maxY } = paths.bounds;
    const around = empty ? SHEET : { minX: Math.floor(minX - AROUND_M), minY: Math.floor(minY - AROUND_M), maxX: Math.ceil(maxX + AROUND_M), maxY: Math.ceil(maxY + AROUND_M) };
    const least = undrawn ? SHEET : around;
    return { ...paths, bounds: { minX: Math.min(around.minX, least.minX), minY: Math.min(around.minY, least.minY), maxX: Math.max(around.maxX, least.maxX), maxY: Math.max(around.maxY, least.maxY) } };
  }, [paths, empty, undrawn, tool]);
  const picture = usePicture(plan, empty ? sheet : paths, layers, mode !== 'lines');
  const thing = catalogueItem(model);
  const items = plan.items.filter((i) => picked.includes(i.id) && i.status !== 'rejected');
  /** Room that lamps can be spread in: the picked one, or the one of the picked item. */
  const room = plan.spaces.find((s) => s.status !== 'rejected' && (picked.includes(s.id) || s.id === items[0]?.spaceId));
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
    else if (tool === 'item' && a) edit({ type: 'add-item', model, placesM: [[round(a[0]), round(a[1])]], rotationDeg: turnedDeg });
    else if (tool === 'room' && rectangle && a && b) {
      const [low, high] = [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]] as const;
      // A second click in the same place, as a double click makes it, is no room.
      if (high[0] - low[0] > SAME_POINT_M && high[1] - low[1] > SAME_POINT_M) edit({ type: 'add-room', outlineM: [[...low], [high[0], low[1]], [...high], [low[0], high[1]]].map(([x = 0, y = 0]) => [round(x), round(y)]), thicknessM: thickness });
    } else setPoints(list);
  };
  const pickAt = (id: string | null, more: boolean) => {
    setShown(null);
    const isSpace = plan.spaces.some((s) => s.id === id);
    const list = isSpace ? plan.spaces : plan.items.some((i) => i.id === id) ? plan.items : null;
    // Several spaces or several things can be picked together, but not one with the other: no change is meant for both.
    if (id !== null && more && list) choose(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked.filter((p) => list.some((e) => e.id === p)), id]);
    else choose(id === null ? [] : [id]);
  };
  const drawn = points.filter((p, i) => i === 0 || Math.hypot(p[0] - (points[i - 1]?.[0] ?? 0), p[1] - (points[i - 1]?.[1] ?? 0)) > SAME_POINT_M).map(([x, y]): [number, number] => [x, y]);
  const complete = (tool === 'split' && drawn.length >= 2) || ((tool === 'space' || (tool === 'room' && !rectangle)) && drawn.length >= 3);
  const finish = () => {
    if (!complete) return;
    if (tool === 'room') {
      edit({ type: 'add-room', outlineM: drawn.map(([x, y]) => [round(x), round(y)]), thicknessM: thickness });
      return;
    }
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
  const turn = () => {
    const [first] = items;
    if (tool === 'item') setTurnedDeg((turnedDeg + 90) % 360);
    else if (first) edit({ type: 'edit-item', targets: items.map((i) => i.id), rotationDeg: (((first.rotationDeg + 90) % 360) + 360) % 360 });
  };
  const remove = () => {
    if (tool !== 'select' || items.length === 0) return;
    const targets = items.map((i) => i.id);
    // What the drawing holds is only excluded, so that it can come back.
    edit(items.every((i) => i.sourceRef === undefined) ? { type: 'remove-item', targets } : { type: 'status', targets, status: 'rejected' });
  };
  const spread = tool === 'item' && thing?.light && room ? lampRows(room, thing.light.spacingM) : null;
  const metres = (value: number, set: (value: number) => void, label: string, max: number) => (
    <label>{label}<input type="number" min="0.02" max={max} step="0.01" value={value} onChange={(e) => { const next = e.currentTarget.valueAsNumber; if (next > 0 && next <= max) set(next); }} /></label>
  );

  const label = project.name ?? own.planLabel[project.preset ?? 'blank'];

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
            {tool === 'wall' || tool === 'room' ? metres(thickness, setThickness, t.thickness, 2) : null}
            {tool === 'room' ? (
              <label>{t.shape}<select value={rectangle ? 'rectangle' : 'corners'} onChange={(e) => { setRectangle(e.currentTarget.value === 'rectangle'); setPoints([]); }}>{(['rectangle', 'corners'] as const).map((s) => <option key={s} value={s}>{t[s]}</option>)}</select></label>
            ) : null}
            {tool === 'item' ? (
              <>
                <label>{t.item}
                  <select value={model} onChange={(e) => { setModel(e.currentTarget.value); }}>
                    {ITEM_CATEGORIES.map((c) => <optgroup key={c} label={t.category[c]}>{CATALOGUE.filter((i) => i.category === c).map((i) => <option key={i.id} value={i.id}>{i.name[lang]}</option>)}</optgroup>)}
                  </select>
                </label>
                <button type="button" onClick={turn}>{t.turn}</button>
                {spread && room ? <button type="button" onClick={() => { edit({ type: 'add-item', model, placesM: spread.placesM.map(([x, y]) => [round(x), round(y)]), rotationDeg: spread.rotationDeg }); }}>{t.spread(nameIn(room.name, lang), spread.placesM.length)}</button> : null}
              </>
            ) : null}
            {tool === 'opening' ? (
              <>
                <label>{t.kind}<select value={kind} onChange={(e) => { setKind(OPENING_KINDS.find((k) => k === e.currentTarget.value) ?? 'door'); }}>{OPENING_KINDS.map((k) => <option key={k} value={k}>{t.openingKind[k]}</option>)}</select></label>
                {metres(width, setWidth, t.width, 30)}
              </>
            ) : null}
            {tool === 'split' || tool === 'space' || (tool === 'room' && !rectangle) ? <button type="button" disabled={!complete} onClick={finish}>{t.finish}</button> : null}
            {tool === 'opening' || tool === 'item' ? null : <button type="button" disabled={points.length === 0} onClick={() => { setPoints(points.slice(0, -1)); }}>{t.removePoint}</button>}
            <button type="button" onClick={() => { change('select'); }}>{t.cancel}</button>
          </div>
        )}
        <figure ref={figure}>
          {aside ? (
            <SpaceView
              plan={plan} paths={sheet} picture={picture} label={label} lang={lang} picked={picked} onPick={pickAt} onTurn={turn} onRemove={remove} emphasis={emphasis} names={layers.names} view={view} onView={setView} stand={stand} onStand={setStand}
              outline={shown?.outline ?? null} mark={shown && shown.pick === undefined && !shown.outline ? shown.at : null}
            />
          ) : (
          <PlanEditor
            plan={plan} paths={sheet} underlay={lines ? underlay : null} layer={layer} label={label} lang={lang} layers={layers} view={view} onView={setView}
            picked={picked} tool={tool} points={points} onPoints={draw} onFinish={finish} onCancel={cancel} outline={shown?.outline ?? null} mark={shown && shown.pick === undefined && !shown.outline ? shown.at : null}
            picture={mode === 'picture' ? picture : null} emphasis={emphasis} onPick={pickAt}
            ghost={tool === 'item' && thing ? { widthM: thing.widthM, depthM: thing.depthM, rotationDeg: turnedDeg, lamp: thing.light !== undefined } : null}
            onArrange={(targets, changed) => { edit({ type: 'edit-item', targets: [...targets], ...changed }); }} onTurn={turn} onRemove={remove}
            rectangle={tool === 'room' && rectangle} gridM={tool === 'room' || (tool === 'wall' && undrawn) ? GRID_M : null}
          />
          )}
          {project.preset === null || project.preset === 'blank' ? null : <figcaption>{own.planCaption[project.preset]}</figcaption>}
          {picture.state === 'failed' ? <p className="keys">{own.noPicture}</p> : null}
          {rendered ? <FinishLegend plan={plan} lang={lang} /> : <PlanLegend plan={plan} lang={lang} />}
        </figure>
        <div className="view-tools">
          {aside ? null : <RulerSlider label={own.zoom} value={Math.log2(view.zoom)} min={0} max={Math.log2(MAX_ZOOM)} step={0.25} shown={`${formatNumber(view.zoom, lang)}×`} onChange={(v) => { setView({ zoom: 2 ** v, centre: view.centre }); }} />}
          <div className="pills" role="group" aria-label={own.layers}>
            {aside ? null : <button type="button" onClick={() => { setView(WHOLE); }}>{t.showAll}</button>}
            {LAYERS.filter((key) => key !== 'openings' || !rendered).map((key) => (
              <button key={key} type="button" aria-pressed={layers[key]} onClick={() => { setLayers({ ...layers, [key]: !layers[key] }); }}>{own.layer[key]}</button>
            ))}
            {underlay && !rendered && !aside ? <button type="button" aria-pressed={lines} onClick={() => { setLines(!lines); }}>{t.drawingLines}</button> : null}
          </div>
        </div>
        <ElementPanel plan={plan} lang={lang} picked={picked} onPick={(ids) => { setShown(null); choose(ids); }} onEdit={edit} />
      </div>
      <Lists project={project} lang={lang} review={review} areas={areas} picked={picked} onShow={show} onEdit={edit} layer={layer} onLayer={setLayer} />
    </div>
  );
}
