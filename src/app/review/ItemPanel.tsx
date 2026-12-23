import type { SubmitEvent } from 'react';
import { catalogueItem } from '../../core/catalogue.ts';
import { USUAL_LIGHT, mountM } from '../../core/item-model.ts';
import type { EditCommand, FloorPlan } from '../../core/schema/index.ts';
import { besideItem } from '../../scene/place.ts';
import { Basis } from '../components/SpacePanel.tsx';
import { formatNumber, nameIn } from '../lang.ts';
import type { Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import { ITEM_CATEGORIES, REVIEW_TEXT } from './text.ts';

type Item = FloorPlan['items'][number];
interface Props {
  readonly plan: FloorPlan;
  readonly lang: Lang;
  readonly items: readonly Item[];
  readonly onPick: (ids: readonly string[]) => void;
  readonly onEdit: (command: EditCommand) => void;
}

/** What an item is called: its own name, what it is in the catalogue, or only its category. */
export const itemTitle = (item: Item, lang: Lang): string => (item.name ? nameIn(item.name, lang) : catalogueItem(item.model)?.name[lang] ?? REVIEW_TEXT[lang].category[item.category]);

const round = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;
const full = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** Furniture, equipment and lamps that are picked. What changes here changes for all of them. */
export function ItemPanel({ plan, lang, items, onPick, onEdit }: Props) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const [item] = items;
  if (!item) return null;
  const targets = items.map((i) => i.id);
  const one = items.length === 1;
  const lamps = items.every((i) => i.category === 'lighting');
  const [added, drawn] = [items.filter((i) => i.sourceRef === undefined), items.filter((i) => i.sourceRef !== undefined)];
  const excluded = items.every((i) => i.status === 'rejected');
  const space = plan.spaces.find((s) => s.id === item.spaceId);
  const light = item.light ?? { fluxLm: { basis: 'assumed' as const, value: USUAL_LIGHT.fluxLm }, colourK: { basis: 'assumed' as const, value: USUAL_LIGHT.colourK } };
  const alike = plan.items.filter((i) => i.definitionId === item.definitionId);
  const here = alike.filter((i) => i.spaceId === item.spaceId && i.status !== 'rejected');
  // Values as they are shown. Only a field the user changed counts as entered, so an estimate that was left alone stays one.
  const shown = {
    x: round(item.positionM[0], 3), y: round(item.positionM[1], 3), rotationDeg: round(full(item.rotationDeg), 1), widthM: round(item.widthM, 3), depthM: round(item.depthM, 3),
    heightM: round(item.heightM.value, 3), baseM: round(mountM(item, space), 3), fluxLm: round(light.fluxLm.value, 0), colourK: round(light.colourK.value, 0), name: item.name?.ko ?? '',
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget, event.nativeEvent instanceof globalThis.SubmitEvent ? event.nativeEvent.submitter : null);
    const read = (key: Exclude<keyof typeof shown, 'name'>): number | undefined => {
      const text = form.get(key);
      const value = typeof text === 'string' && text !== '' ? Number(text) : NaN;
      return Number.isFinite(value) && value !== shown[key] ? value : undefined;
    };
    if (form.get('all') !== null) {
      onEdit({ type: 'block-height', definitionId: item.definitionId, heightM: read('heightM') ?? shown.heightM });
      return;
    }
    const [x, y] = [read('x'), read('y')];
    const typed = form.get('name');
    const name = typeof typed === 'string' ? typed.trim() : shown.name;
    const values = { rotationDeg: read('rotationDeg'), widthM: read('widthM'), depthM: read('depthM'), heightM: read('heightM'), baseM: read('baseM'), fluxLm: read('fluxLm'), colourK: read('colourK') };
    onEdit({
      type: 'edit-item', targets, ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
      ...(x === undefined && y === undefined ? {} : { atM: [x ?? item.positionM[0], y ?? item.positionM[1]] }),
      ...(name === shown.name ? {} : { name: name === '' ? null : { ko: name } }),
    });
  };
  const field = (key: Exclude<keyof typeof shown, 'name'>, label: string, more: { readonly min?: number; readonly max?: number }, basis?: Item['heightM']['basis']) => (
    <label>{label} {basis ? <Basis of={basis} lang={lang} /> : null}<input name={key} type="number" step="any" {...more} defaultValue={shown[key]} required /></label>
  );
  const turn = (byDeg: number) => { onEdit({ type: 'edit-item', targets, rotationDeg: full(item.rotationDeg + byDeg) }); };
  return (
    <>
      <h2>{one ? itemTitle(item, lang) : `${t.severalItems}: ${own.count(items.length)}`} <small>{one ? `${item.id} · ${own.checked[item.status]}` : [...new Set(items.map((i) => itemTitle(i, lang)))].slice(0, 5).join(', ')}</small></h2>
      {space ? <p>{nameIn(space.name, lang)}, {formatNumber(item.widthM, lang, 2)} × {formatNumber(item.depthM, lang, 2)} m</p> : null}
      {excluded ? <div className="pills"><button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'auto' }); }}>{t.restore}</button></div> : (
        <>
          <div className="pills">
            <button type="button" onClick={() => { turn(90); }}>{t.turnBy(90)}</button>
            <button type="button" onClick={() => { turn(15); }}>{t.turnBy(15)}</button>
            {one ? <button type="button" onClick={() => { const [x, y] = besideItem(plan, item); onEdit({ type: 'copy-item', target: item.id, atM: [x, y] }); }}>{t.copy}</button> : null}
            {drawn.length > 0 ? <button type="button" aria-pressed={items.every((i) => i.status === 'confirmed')} onClick={() => { onEdit({ type: 'status', targets, status: 'confirmed' }); }}>{t.confirm}</button> : null}
            {/* What the drawing holds is only excluded, so that it can come back. */}
            {drawn.length > 0 ? <button type="button" onClick={() => { onEdit({ type: 'status', targets: drawn.map((i) => i.id), status: 'rejected' }); }}>{t.exclude}</button> : null}
            {added.length > 0 ? <button type="button" onClick={() => { onEdit({ type: 'remove-item', targets: added.map((i) => i.id) }); }}>{t.remove}</button> : null}
            {one && here.length > 1 ? <button type="button" onClick={() => { onPick([item.id, ...here.filter((i) => i !== item).map((i) => i.id)]); }}>{t.sameHere(here.length)}</button> : null}
          </div>
          <form className="fields" onSubmit={submit}>
            {one ? (
              <>
                <label>{t.itemName}<input name="name" defaultValue={shown.name} autoComplete="off" /></label>
                {field('x', 'X(m)', {})}
                {field('y', 'Y(m)', {})}
              </>
            ) : null}
            {field('rotationDeg', t.rotation, { min: -360, max: 360 })}
            {field('widthM', t.width, { min: 0.01, max: 200 })}
            {field('depthM', t.depth, { min: 0.01, max: 200 })}
            {field('heightM', t.height, { min: 0.01, max: 50 }, item.heightM.basis)}
            {field('baseM', t.base, { min: 0, max: 50 })}
            {lamps ? field('fluxLm', t.flux, { min: 1, max: 1_000_000 }, light.fluxLm.basis) : null}
            {lamps ? field('colourK', t.colour, { min: 1000, max: 20_000 }, light.colourK.basis) : null}
            <button type="submit">{t.apply}</button>
            {one && alike.length > 1 ? <button type="submit" name="all" value="1">{t.heightForAll(alike.length)}</button> : null}
          </form>
          {lamps ? <p>{t.lampNote}</p> : null}
        </>
      )}
      {one ? <ItemCategory plan={plan} lang={lang} item={item} onEdit={onEdit} /> : null}
    </>
  );
}

/** One decision for every placement of a block. What came from the catalogue is known. */
export function ItemCategory({ plan, lang, item, onEdit }: Pick<Props, 'plan' | 'lang' | 'onEdit'> & { readonly item: Item }) {
  const t = REVIEW_TEXT[lang];
  const { definitionId, model } = item;
  if (catalogueItem(model)) return null;
  return (
    <div className="fields">
      <label>{t.meaning}
        <select value={item.category} onChange={(e) => {
          const category = ITEM_CATEGORIES.find((c) => c === e.currentTarget.value) ?? null;
          onEdit({ type: 'classify', definitionId, category });
        }}>
          {ITEM_CATEGORIES.map((c) => <option key={c} value={c}>{t.category[c]}</option>)}
          <option value="">{t.notAnItem}</option>
        </select>
      </label>
      <p>{t.allPlacements(plan.items.filter((i) => i.definitionId === definitionId).length)}</p>
    </div>
  );
}
