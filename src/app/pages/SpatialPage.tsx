import { useState } from 'react';
import { areaWithHolesM2 } from '../../core/geometry.ts';
import { PlanLegend, PlanView, type Layers } from '../components/PlanView.tsx';
import { RulerSlider } from '../components/RulerSlider.tsx';
import { Basis } from '../components/SpacePanel.tsx';
import { formatNumber, nameIn } from '../lang.ts';
import { TEXT } from '../text.ts';
import { ModulePage } from './ModulePage.tsx';
import type { PlanPageProps } from './props.ts';

export function SpatialPage({ module: m, lang, plan, selected, onSelect }: PlanPageProps) {
  const t = TEXT[lang];
  const [layers, setLayers] = useState<Layers>({ openings: true, items: true, names: true });
  const [zoom, setZoom] = useState(1);
  return (
    <ModulePage module={m} lang={lang}>
      <div className="with-panel">
        <figure>
          <PlanView plan={plan} label={t.planLabel} lang={lang} selected={selected} onSelect={onSelect} layers={layers} zoom={zoom} />
          <figcaption>{t.planCaption}</figcaption>
          <PlanLegend plan={plan} lang={lang} />
        </figure>
        <section className="panel">
          <fieldset>
            <legend>{t.layers}</legend>
            <div className="pills">
              {(['openings', 'items', 'names'] as const).map((key) => (
                <button key={key} type="button" aria-pressed={layers[key]} onClick={() => { setLayers({ ...layers, [key]: !layers[key] }); }}>{t.layer[key]}</button>
              ))}
            </div>
          </fieldset>
          <RulerSlider label={t.zoom} hint={t.zoomHint} value={zoom} min={1} max={6} step={0.5} shown={`${formatNumber(zoom, lang)}×`} onChange={setZoom} />
        </section>
      </div>
      <section>
        <h2 id="spaces">{t.spaces}</h2>
        <table aria-labelledby="spaces">
          <thead><tr><th scope="col">{t.name}</th><th scope="col">{t.area}</th><th scope="col">{t.ceiling}</th></tr></thead>
          <tbody>
            {plan.spaces.map((s) => (
              <tr key={s.id} className={s.id === selected ? 'selected' : undefined}>
                <th scope="row"><button type="button" className="plain" aria-pressed={s.id === selected} onClick={() => { onSelect(s.id); }}>{nameIn(s.name, lang)}</button></th>
                <td>{formatNumber(areaWithHolesM2(s.outlineM, s.holesM), lang)} m²</td>
                <td>{formatNumber(s.ceilingHeightM.value, lang)} m <Basis of={s.ceilingHeightM.basis} lang={lang} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </ModulePage>
  );
}
