import { QUANTITY_UNITS } from '../../core/quantities.ts';
import { PlanView } from '../components/PlanView.tsx';
import { SpacePanel } from '../components/SpacePanel.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import { MODULES } from '../modules.ts';
import { hrefOf } from '../router.ts';
import { SHOWN_QUANTITIES, TEXT } from '../text.ts';
import type { PlanPageProps } from './props.ts';

export function OverviewPage({ module: m, lang, project, selected, onSelect }: PlanPageProps) {
  const { plan } = project;
  const t = TEXT[lang];
  return (
    <>
      <header className="page-head">
        <h1 tabIndex={-1}>{m.name[lang]}</h1>
        <p className="state"><StatusLabel status={m.status} lang={lang} /><span>STEP {m.step}</span></p>
        <p>{t.tagline}</p>
        <p className="notice" role="note">{t.notice}</p>
      </header>
      <div className="with-panel">
        <figure>
          <PlanView plan={plan} label={project.name ?? t.planLabel[project.preset ?? 'blank']} lang={lang} selected={selected} onSelect={onSelect} />
          {project.preset === null || project.preset === 'blank' ? null : <figcaption>{t.planCaption[project.preset]}</figcaption>}
        </figure>
        <SpacePanel plan={plan} lang={lang} selected={selected} onSelect={onSelect} />
      </div>
      <section>
        <h2>{t.environment}</h2>
        <p>{t.noValueYet}</p>
        <dl className="tiles">
          {SHOWN_QUANTITIES.map((q) => (
            <div key={q}><dt>{t.quantity[q]}</dt><dd><span aria-hidden="true">–</span><span className="hidden">{t.noValue}</span> <small>{QUANTITY_UNITS[q]}</small></dd></div>
          ))}
        </dl>
      </section>
      <section>
        <h2>{t.statusHeading}</h2>
        <ol className="rows modules">
          {MODULES.map((other) => (
            <li key={other.id}><a href={hrefOf(other.id)}>{other.name[lang]}</a><StatusLabel status={other.status} lang={lang} /><span className="step">STEP {other.step}</span></li>
          ))}
        </ol>
      </section>
    </>
  );
}
