import { useId } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { floorLook } from '../../scene/finishes.ts';
import { formatNumber, nameIn, type Lang } from '../lang.ts';
import { TEXT } from '../text.ts';

interface Props {
  readonly plan: FloorPlan;
  readonly lang: Lang;
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}

export function SpacePanel({ plan, lang, selected, onSelect }: Props) {
  const t = TEXT[lang];
  const id = useId();
  const space = plan.spaces.find((s) => s.id === selected);
  if (!space) return null;
  const floor = floorLook(space);
  const items = plan.items.filter((i) => i.spaceId === space.id && i.status !== 'rejected' && i.category !== 'lighting').length;
  return (
    <section className="panel">
      <div className="field">
        <label htmlFor={id}>{t.pickSpace}</label>
        <select id={id} value={selected} onChange={(e) => { onSelect(e.currentTarget.value); }}>
          {plan.spaces.filter((s) => s.status !== 'rejected').map((s) => <option key={s.id} value={s.id}>{nameIn(s.name, lang)}</option>)}
        </select>
      </div>
      <dl className="figures">
        <div className="wide"><dt>{t.area}</dt><dd className="big">{formatNumber(areaWithHolesM2(space.outlineM, space.holesM), lang)} <small>m²</small></dd></div>
        <div className="wide"><dt>{t.ceiling}</dt><dd className="big">{formatNumber(space.ceilingHeightM.value, lang)} <small>m</small> <Basis of={space.ceilingHeightM.basis} lang={lang} /></dd></div>
        <div className="wide"><dt>{t.floor}</dt><dd>{t.finish[floor.finish]} <Basis of={floor.basis} lang={lang} /></dd></div>
        <div><dt>{t.itemsInside}</dt><dd>{t.count(items)}</dd></div>
        <div><dt>{t.recognition}</dt><dd>{t.checked[space.status]}</dd></div>
        <div><dt>{t.spaceId}</dt><dd>{space.id}</dd></div>
      </dl>
    </section>
  );
}

/** Where a value comes from. Estimates must never look like values from the drawing. */
export function Basis({ of, lang }: { readonly of: FloorPlan['spaces'][number]['ceilingHeightM']['basis']; readonly lang: Lang }) {
  return <span className={`basis ${of}`}>{TEXT[lang].basis[of]}</span>;
}
