import type { SubmitEvent } from 'react';
import { OUTDOOR } from '../../core/outline.ts';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { Basis } from '../components/SpacePanel.tsx';
import { formatNumber, nameIn } from '../lang.ts';
import type { Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import { ITEM_CATEGORIES, REVIEW_TEXT, SPACE_TYPES } from './text.ts';

interface Props {
  readonly plan: FloorPlan;
  readonly lang: Lang;
  readonly picked: readonly string[];
  readonly onPick: (id: string) => void;
  readonly onEdit: (command: EditCommand) => void;
}

const lengthOf = (line: readonly (readonly [number, number])[]): number => line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - (line[i]?.[0] ?? 0), p[1] - (line[i]?.[1] ?? 0)), 0);
const areaOf = (s: Space): number => areaWithHolesM2(s.outlineM, s.holesM);

/** What is picked, and everything that can be changed about it. */
export function ElementPanel(props: Props) {
  const { plan, lang, picked } = props;
  const t = REVIEW_TEXT[lang];
  const spaces = plan.spaces.filter((s) => picked.includes(s.id));
  const [space] = spaces;
  return (
    <section className="element" aria-label={t.chosen}>
      {spaces.length > 1 ? <SeveralSpaces {...props} spaces={spaces} /> : space ? <OneSpace key={`${space.id} ${String(plan.edits.length)}`} {...props} space={space} /> : <OtherElement {...props} />}
    </section>
  );
}

function SeveralSpaces({ lang, spaces, onEdit }: Props & { readonly spaces: readonly Space[] }) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const targets = spaces.map((s) => s.id);
  return (
    <>
      <h2>{t.several}: {own.count(spaces.length)}</h2>
      <p>{spaces.map((s) => nameIn(s.name, lang)).join(', ')}</p>
      <p>{t.totalArea} <strong>{formatNumber(spaces.reduce((sum, s) => sum + areaOf(s), 0), lang)} m²</strong></p>
      <div className="pills">
        <button type="button" onClick={() => { onEdit({ type: 'merge', targets }); }}>{t.merge}</button>
        <button type="button" onClick={() => { onEdit({ type: 'group', targets }); }}>{t.group}</button>
        <button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'confirmed' }); }}>{t.confirm}</button>
        <button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'rejected' }); }}>{t.exclude}</button>
      </div>
    </>
  );
}

function OneSpace({ plan, lang, space, onPick, onEdit }: Props & { readonly space: Space }) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const targets = [space.id];
  const zone = space.zoneId ?? space.id;
  const zoneMates = plan.spaces.filter((s) => s !== space && (s.zoneId ?? s.id) === zone);
  const around = [
    ...plan.openings.filter((o) => o.status !== 'rejected' && o.joins.includes(space.id)).map((o) => ({ id: o.id, joins: o.joins, text: t.openingKind[o.kind] })),
    ...plan.virtualBoundaries.filter((v) => v.status !== 'rejected' && v.joins.includes(space.id)).map((v) => ({ id: v.id, joins: v.joins, text: v.joins.includes(OUTDOOR) ? t.element.leak : t.element.boundary })),
  ];
  const known: readonly string[] = SPACE_TYPES;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (key: string) => { const value = form.get(key); return typeof value === 'string' ? value.trim() : ''; };
    const [number, ko, en, type, height] = [read('number'), read('ko'), read('en'), read('type'), Number(read('height'))];
    const name = { ko: ko || space.name.ko, ...(en ? { en } : {}) };
    // Only what the user really changed counts as entered. An estimate that was left alone stays one.
    onEdit({
      type: 'describe', target: space.id,
      ...(number === (space.number ?? '') ? {} : { number: number || null }),
      ...(name.ko === space.name.ko && name.en === space.name.en ? {} : { name }),
      ...(type === space.spaceType ? {} : { spaceType: type }),
      ...(height > 0 && height !== space.ceilingHeightM.value ? { ceilingHeightM: height } : {}),
    });
  };
  return (
    <>
      <h2>{nameIn(space.name, lang)} <small>{space.id} · {own.checked[space.status]}</small></h2>
      <p>
        <strong className="figure">{formatNumber(areaOf(space), lang)} m²</strong>{' '}
        {space.statedAreaM2 === undefined ? null : <>{t.statedArea} {formatNumber(space.statedAreaM2, lang)} m² </>}
        {own.ceiling} {formatNumber(space.ceilingHeightM.value, lang, 2)} m <Basis of={space.ceilingHeightM.basis} lang={lang} />
      </p>
      {space.status === 'rejected' ? <div className="pills"><button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'auto' }); }}>{t.restore}</button></div> : (
        <>
          <div className="pills">
            <button type="button" aria-pressed={space.status === 'confirmed'} onClick={() => { onEdit({ type: 'status', targets, status: 'confirmed' }); }}>{t.confirm}</button>
            <button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'rejected' }); }}>{t.exclude}</button>
            {zoneMates.length > 0 ? <button type="button" onClick={() => { onEdit({ type: 'ungroup', targets }); }}>{t.ungroup}</button> : null}
          </div>
          {zoneMates.length > 0 ? <p>{t.groupedWith}: {zoneMates.map((s) => nameIn(s.name, lang)).join(', ')}</p> : null}
          <form className="fields" onSubmit={submit}>
            <label>{t.number}<input name="number" defaultValue={space.number ?? ''} autoComplete="off" /></label>
            <label>{t.nameKo}<input name="ko" defaultValue={space.name.ko} required autoComplete="off" /></label>
            <label>{t.nameEn}<input name="en" defaultValue={space.name.en ?? ''} autoComplete="off" /></label>
            <label>{t.spaceType}
              <select name="type" defaultValue={space.spaceType}>
                {known.includes(space.spaceType) ? null : <option value={space.spaceType}>{space.spaceType}</option>}
                {SPACE_TYPES.map((type) => <option key={type} value={type}>{t.type[type]}</option>)}
              </select>
            </label>
            <label>{own.ceiling} (m)<input name="height" type="number" min="0.1" max="100" step="any" defaultValue={space.ceilingHeightM.value} required /></label>
            <button type="submit">{t.apply}</button>
          </form>
        </>
      )}
      {around.length > 0 ? (
        <>
          <h3>{t.around}</h3>
          <ul className="links">
            {around.map(({ id, joins, text }) => (
              <li key={id}><button type="button" className="plain" onClick={() => { onPick(id); }}>{text} → {nameOf(plan, joins[0] === space.id ? joins[1] : joins[0], lang)}</button></li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

const nameOf = (plan: FloorPlan, id: string, lang: Lang): string => {
  const space = plan.spaces.find((s) => s.id === id);
  return space ? nameIn(space.name, lang) : REVIEW_TEXT[lang].outdoor;
};

/** Walls, columns, openings, boundaries and items. */
function OtherElement({ plan, lang, picked, onEdit }: Props) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const [id] = picked;
  const wall = plan.walls.find((w) => w.id === id);
  const column = plan.columns.find((c) => c.id === id);
  const opening = plan.openings.find((o) => o.id === id);
  const boundary = plan.virtualBoundaries.find((v) => v.id === id);
  const item = plan.items.find((i) => i.id === id);
  const element = wall ?? column ?? opening ?? boundary ?? item;
  if (!element) return <p>{t.nothingChosen}</p>;
  const targets = [element.id];
  const metres = (value: number) => `${formatNumber(value, lang, 2)} m`;
  const joins = opening?.joins ?? boundary?.joins;
  const title = wall ? t.element.wall : column ? t.element.column : opening ? t.openingKind[opening.kind] : boundary ? (boundary.joins.includes(OUTDOOR) ? t.element.leak : t.element.boundary) : t.element.item;
  return (
    <>
      <h2>{title} <small>{element.id} · {own.checked[element.status]}</small></h2>
      {joins ? <p>{t.between}: {nameOf(plan, joins[0], lang)} – {nameOf(plan, joins[1], lang)}</p> : null}
      {wall ? <p>{t.length} {metres(lengthOf(wall.axisM))}, {t.thickness.replace(/ \(m\)|\(m\)/, '')} {metres(wall.thicknessM.value)} <Basis of={wall.thicknessM.basis} lang={lang} /></p> : null}
      {opening ? <p>{t.width.replace(/ \(m\)|\(m\)/, '')} {metres(lengthOf(opening.spanM))}</p> : null}
      {boundary ? <p>{t.length} {metres(lengthOf(boundary.lineM))}</p> : null}
      {item ? <p>{t.size} {metres(item.widthM)} × {metres(item.depthM)}, {nameOf(plan, item.spaceId, lang)}</p> : null}
      {item ? <ItemCategory plan={plan} lang={lang} item={item} onEdit={onEdit} /> : null}
      <div className="pills">
        {element.status === 'rejected' ? <button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'auto' }); }}>{t.restore}</button> : (
          <button type="button" aria-pressed={element.status === 'confirmed'} onClick={() => { onEdit({ type: 'status', targets, status: 'confirmed' }); }}>{t.confirm}</button>
        )}
        {boundary && !boundary.joins.includes(OUTDOOR) ? <button type="button" onClick={() => { onEdit({ type: 'merge', targets: [...boundary.joins] }); }}>{t.mergeAcross}</button> : null}
        {wall ? <button type="button" onClick={() => { onEdit({ type: 'remove-wall', target: wall.id }); }}>{t.remove}</button> : null}
        {opening ? <button type="button" onClick={() => { onEdit({ type: 'remove-opening', target: opening.id }); }}>{t.remove}</button> : null}
        {(item ?? column) && element.status !== 'rejected' ? <button type="button" onClick={() => { onEdit({ type: 'status', targets, status: 'rejected' }); }}>{t.exclude}</button> : null}
      </div>
    </>
  );
}

/** One decision for every placement of a block. */
export function ItemCategory({ plan, lang, item, onEdit }: Pick<Props, 'plan' | 'lang' | 'onEdit'> & { readonly item: FloorPlan['items'][number] }) {
  const t = REVIEW_TEXT[lang];
  const { definitionId } = item;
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
