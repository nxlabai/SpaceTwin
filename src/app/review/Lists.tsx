import { useState } from 'react';
import type { ReactNode } from 'react';
import { MATCH } from '../../cad/edits/review.ts';
import type { AreaMatch } from '../../cad/edits/review.ts';
import type { LayerInfo } from '../../cad/underlay.ts';
import type { Category } from '../../cad/profile/profile.ts';
import type { ReviewItem } from '../../cad/recognize/recognize.ts';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import { catalogueItem } from '../../core/catalogue.ts';
import type { Point } from '../../core/geometry.ts';
import type { EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { Basis } from '../components/SpacePanel.tsx';
import { formatNumber, nameIn } from '../lang.ts';
import type { Lang } from '../lang.ts';
import type { ProjectControl } from '../project.ts';
import { TEXT } from '../text.ts';
import { ItemCategory } from './ItemPanel.tsx';
import { CATEGORIES, REVIEW_TEXT } from './text.ts';
import type { ListName } from './text.ts';

/** Where a list wants the plan to go, and what it wants to be picked or shown there. */
export interface Target {
  readonly at: Point;
  readonly pick?: string;
  readonly outline?: readonly Point[];
}

interface Props {
  readonly project: ProjectControl;
  readonly lang: Lang;
  readonly review: readonly ReviewItem[];
  readonly areas: readonly AreaMatch[];
  readonly picked: readonly string[];
  readonly onShow: (target: Target) => void;
  readonly onEdit: (command: EditCommand) => FloorPlan | null;
  readonly layer: number | null;
  readonly onLayer: (layer: number | null) => void;
}

const ORDER: readonly ListName[] = ['review', 'spaces', 'areas', 'layers', 'blocks', 'revision'];

export function Lists(props: Props) {
  const { project, lang, review, areas } = props;
  const t = REVIEW_TEXT[lang];
  const [chosen, setChosen] = useState<ListName>('review');
  const shown = ORDER.filter((name) => name !== 'revision' || project.revision !== null || project.session.aside.length > 0);
  const name = shown.includes(chosen) ? chosen : 'review';
  const amounts: Partial<Record<ListName, string>> = {
    review: String(review.length), spaces: String(project.plan.spaces.filter((s) => s.status !== 'rejected').length),
    ...(areas.length > 0 ? { areas: `${String(areas.filter((a) => a.f1 >= MATCH).length)}/${String(areas.length)}` } : {}),
    revision: String(project.session.aside.length + (project.revision ? project.revision.changed.length + project.revision.changes.length : 0)),
  };
  return (
    <section className="lists" aria-label={t.lists}>
      <div className="pills">
        {shown.map((n) => <button key={n} type="button" aria-pressed={n === name} onClick={() => { setChosen(n); }}>{t.list[n]}{amounts[n] === undefined ? '' : ` ${amounts[n]}`}</button>)}
      </div>
      <div className="scroll">
        {name === 'review' ? <ReviewList {...props} /> : name === 'spaces' ? <SpaceList {...props} /> : name === 'areas' ? <AreaList {...props} />
          : name === 'layers' ? <LayerList {...props} /> : name === 'blocks' ? <BlockList {...props} /> : <RevisionList {...props} />}
      </div>
    </section>
  );
}

/** Accepting an item says that its element is right. What has no element is put aside. */
const accepting = (r: ReviewItem): EditCommand => (
  r.target === undefined || r.code === 'opening-without-two-spaces' || r.code === 'item-without-space' ? { type: 'dismiss', code: r.code, atM: [r.at[0], r.at[1]] } : { type: 'status', targets: [r.target], status: 'confirmed' }
);

function ReviewList({ lang, review, project, picked, onShow, onEdit }: Props) {
  const t = REVIEW_TEXT[lang];
  const { plan } = project;
  const names = new Map(plan.spaces.map((s) => [s.id, nameIn(s.name, lang)]));
  const between = new Map([...plan.virtualBoundaries, ...plan.openings].map((e) => [e.id, e.joins.map((id) => names.get(id) ?? t.outdoor).join(' ↔ ')]));
  const describe = (r: ReviewItem): string => {
    const target = r.target === undefined ? undefined : names.get(r.target) ?? between.get(r.target);
    const parts = [target, r.code === 'shared-space' ? undefined : r.text, r.metres === undefined ? undefined : `${formatNumber(r.metres, lang, 2)} m`].filter(Boolean);
    return parts.join(', ') || `x ${formatNumber(r.at[0], lang)}, y ${formatNumber(r.at[1], lang)}`;
  };
  if (review.length === 0) return <p>{t.reviewDone}</p>;
  const groups = [...new Set(review.map((r) => r.code))].map((code) => ({ code, items: review.filter((r) => r.code === code) }));
  return groups.map(({ code, items }) => (
    <details key={code} open={items.length <= 12}>
      <summary>{t.review[code]} <span>{items.length}</span></summary>
      <ul className="rows">
        {items.map((r) => (
          <li key={`${String(r.at)} ${r.target ?? ''} ${r.text ?? ''}`}>
            <button type="button" className="plain" aria-pressed={r.target !== undefined && picked.includes(r.target)} onClick={() => { onShow({ at: r.at, ...(r.target === undefined ? {} : { pick: r.target }) }); }}>
              {describe(r)}
            </button>
            <button type="button" className="small" onClick={() => { onEdit(accepting(r)); }}>{t.accept}</button>
          </li>
        ))}
      </ul>
    </details>
  ));
}

const middleOf = (s: Space): Point => {
  const [xs, ys] = [s.outlineM.map((p) => p[0]), s.outlineM.map((p) => p[1])];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

function SpaceList({ lang, project, picked, onShow }: Props) {
  const t = TEXT[lang];
  const [filter, setFilter] = useState('');
  const wanted = filter.trim().toLowerCase();
  const list = project.plan.spaces.filter((s) => `${s.number ?? ''} ${s.name.ko} ${s.name.en ?? ''} ${s.id}`.toLowerCase().includes(wanted))
    .sort((a, b) => Number(a.status === 'rejected') - Number(b.status === 'rejected'));
  return (
    <>
      <Filter lang={lang} value={filter} onChange={setFilter} />
      <table>
        <thead><tr><th scope="col">{t.name}</th><th scope="col">{t.area}</th><th scope="col">{t.ceiling}</th></tr></thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.id} className={picked.includes(s.id) ? 'selected' : undefined}>
              <th scope="row"><button type="button" className="plain" aria-pressed={picked.includes(s.id)} onClick={() => { onShow({ at: middleOf(s), pick: s.id }); }}>{[s.number, nameIn(s.name, lang)].filter(Boolean).join(' ')}</button>{s.status === 'rejected' ? ` (${t.checked.rejected})` : ''}</th>
              <td>{formatNumber(areaWithHolesM2(s.outlineM, s.holesM), lang)} m²</td>
              <td>{formatNumber(s.ceilingHeightM.value, lang)} m <Basis of={s.ceilingHeightM.basis} lang={lang} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function AreaList({ lang, project, areas, onShow, onEdit }: Props) {
  const t = REVIEW_TEXT[lang];
  const drawn = project.session.findings.areas;
  const names = new Map(project.plan.spaces.map((s) => [s.id, nameIn(s.name, lang)]));
  if (drawn.length === 0) return <p>{t.noAreas}</p>;
  const matched = areas.filter((a) => a.f1 >= MATCH).length;
  return (
    <>
      <p>{t.areasHint}</p>
      <p><strong>{t.matched(matched, drawn.length)}</strong></p>
      {matched < drawn.length ? <button type="button" onClick={project.fitAll}>{t.fitAll}</button> : null}
      <table>
        <thead><tr><th scope="col">{TEXT[lang].area}</th><th scope="col">{t.match}</th><th scope="col"><span className="hidden">{t.fit}</span></th></tr></thead>
        <tbody>
          {drawn.map((a, i) => {
            const { spaceId, f1 } = areas[i] ?? { spaceId: null, f1: 0 };
            const xs = a.outlineM.map((p) => p[0]);
            const ys = a.outlineM.map((p) => p[1]);
            const at: Point = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
            const outlineM = a.outlineM.map(([x, y]): [number, number] => [x, y]);
            return (
              <tr key={i}>
                <th scope="row"><button type="button" className="plain" onClick={() => { onShow({ at, outline: a.outlineM, ...(spaceId === null ? {} : { pick: spaceId }) }); }}>{formatNumber(a.areaM2, lang)} m² {spaceId === null ? '' : names.get(spaceId) ?? ''}</button></th>
                <td>{f1 >= MATCH ? '✓ ' : ''}{formatNumber(f1, lang, 2)}</td>
                <td>{f1 >= MATCH ? null : <button type="button" className="small" onClick={() => { if (onEdit({ type: f1 === 0 ? 'add-space' : 'fit', outlineM })) onShow({ at, outline: a.outlineM }); }}>{f1 === 0 ? t.makeSpace : t.fit}</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function LayerList({ lang, project, layer, onLayer }: Props) {
  const t = REVIEW_TEXT[lang];
  const [filter, setFilter] = useState('');
  const { underlay } = project;
  if (!underlay) return <p>{t.noLayers}</p>;
  const wanted = filter.trim().toLowerCase();
  const list = underlay.layers.map((info, index) => ({ info, index })).filter(({ info }) => info.objects > 0 && info.name.toLowerCase().includes(wanted)).sort((a, b) => b.info.objects - a.info.objects);
  return (
    <>
      <p>{t.layersHint}</p>
      {project.rulesChanged ? <div className="message" role="status"><p>{t.rulesChanged}</p><button type="button" disabled={project.reading !== null} onClick={project.readAgain}>{t.readAgain}</button></div> : null}
      <Filter lang={lang} value={filter} onChange={setFilter} />
      <table className="layers">
        <thead><tr><th scope="col">{t.layer}</th><th scope="col">{t.objects}</th><th scope="col">{t.meaning}</th></tr></thead>
        <tbody>
          {list.map(({ info, index }) => (
            <tr key={index} className={index === layer ? 'selected' : undefined}>
              <th scope="row"><button type="button" className="plain" title={info.name} aria-pressed={index === layer} onClick={() => { onLayer(index === layer ? null : index); }}>{info.shortName}</button></th>
              <td>{formatNumber(info.objects, lang, 0)}</td>
              <td><LayerCategory lang={lang} info={info} onChange={(category) => { project.setLayer(info, category); }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function LayerCategory({ lang, info, onChange }: { readonly lang: Lang; readonly info: LayerInfo; readonly onChange: (category: Category) => void }) {
  const t = REVIEW_TEXT[lang];
  return (
    <select aria-label={`${t.meaning}: ${info.shortName}`} value={info.category ?? ''} onChange={(e) => {
      const category = CATEGORIES.find((c) => c === e.currentTarget.value);
      if (category) onChange(category);
    }}>
      {info.category === null ? <option value="">{t.noCategory}</option> : null}
      {CATEGORIES.map((c) => <option key={c} value={c}>{t.category[c]}</option>)}
    </select>
  );
}

function BlockList({ lang, project, onShow, onEdit }: Props) {
  const t = REVIEW_TEXT[lang];
  const { plan } = project;
  const [shown, setShown] = useState<Readonly<Record<string, number>>>({});
  const blocks = new Map<string, FloorPlan['items'][number][]>();
  for (const item of plan.items) blocks.set(item.definitionId, [...blocks.get(item.definitionId) ?? [], item]);
  if (blocks.size === 0) return <p>{t.noBlocks}</p>;
  return (
    <ul className="rows blocks">
      {[...blocks].sort((a, b) => b[1].length - a[1].length).map(([id, items]) => {
        const next = (shown[id] ?? -1) + 1;
        const item = items[next % items.length] ?? items[0];
        const [first] = items;
        if (!first || !item) return null;
        return (
          <li key={id}>
            <button type="button" className="plain" onClick={() => { setShown({ ...shown, [id]: next }); onShow({ at: [item.positionM[0], item.positionM[1]], pick: item.id }); }}>
              {catalogueItem(first.model)?.name[lang] ?? t.block} {formatNumber(first.widthM, lang, 2)} × {formatNumber(first.depthM, lang, 2)} m
            </button>
            <ItemCategory plan={plan} lang={lang} item={first} onEdit={onEdit} />
          </li>
        );
      })}
    </ul>
  );
}

function RevisionList({ lang, project, onShow }: Props) {
  const t = REVIEW_TEXT[lang];
  const { changed, changes } = project.revision ?? { changed: [], changes: [] };
  const { aside } = project.session;
  const area = (s: Space | undefined) => (s ? `${formatNumber(areaWithHolesM2(s.outlineM, s.holesM), lang)} m²` : '–');
  return (
    <>
      {aside.length > 0 ? (
        <>
          <p>{t.asideHint}</p>
          <ul className="rows">
            {aside.map(({ edit, problem }) => (
              <li key={edit.id}><span>{edit.id} {t.command[edit.command.type]}: {t.problem[problem]}</span><button type="button" className="small" onClick={() => { project.discard(edit.id); }}>{t.discard}</button></li>
            ))}
          </ul>
        </>
      ) : null}
      {changed.length > 0 ? (
        <>
          <p>{t.changedHint}</p>
          <ul className="rows">{changed.map((edit) => <li key={edit.id}>{edit.id} {t.command[edit.command.type]}</li>)}</ul>
        </>
      ) : null}
      {changes.length === 0 ? <p>{t.revisionSame}</p> : (
        <table>
          <tbody>
            {changes.map(({ id, kind, before, after }) => {
              const space = after ?? before;
              return space ? (
                <tr key={id}>
                  <th scope="row"><button type="button" className="plain" onClick={() => { onShow({ at: middleOf(space), ...(after ? { pick: id } : { outline: space.outlineM }) }); }}>{nameIn(space.name, lang)}</button></th>
                  <td>{t.changeKind[kind]}</td><td>{area(before)} → {area(after)}</td>
                </tr>
              ) : null;
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

function Filter({ lang, value, onChange }: { readonly lang: Lang; readonly value: string; readonly onChange: (value: string) => void }): ReactNode {
  return <label className="filter">{REVIEW_TEXT[lang].filter}<input type="search" value={value} onChange={(e) => { onChange(e.currentTarget.value); }} /></label>;
}
