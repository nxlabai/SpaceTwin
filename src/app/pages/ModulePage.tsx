import type { ReactNode } from 'react';
import { DocLinks } from '../components/DocLinks.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import type { Lang } from '../lang.ts';
import type { ModuleInfo } from '../modules.ts';
import { TEXT } from '../text.ts';

interface Props {
  readonly module: ModuleInfo;
  readonly lang: Lang;
  /** Working part of the page, if the menu has one. */
  readonly children?: ReactNode;
}

/** Every menu has the same frame: what it is for, its state, the working part, then what is done and what is to come. */
export function ModulePage({ module: m, lang, children }: Props) {
  const t = TEXT[lang];
  return (
    <>
      <header className="page-head">
        <h1 tabIndex={-1}>{m.name[lang]}</h1>
        <p className="state"><StatusLabel status={m.status} lang={lang} /><span>STEP {m.step}</span></p>
        <p>{m.purpose[lang]}</p>
      </header>
      {children}
      <div className="columns-2">
        {m.now.length === 0 ? null : (
          <section>
            <h2>{t.now}</h2>
            <ul className="rows">{m.now.map((item) => <li key={item.en}>{item[lang]}</li>)}</ul>
          </section>
        )}
        <section>
          <h2>{t.next}</h2>
          <ul className="rows">{m.next.map((item) => <li key={item.en}><span>{item[lang]}</span><span className="step">STEP {item.step}</span></li>)}</ul>
        </section>
        {m.limit === undefined ? null : <section><h2>{t.limit}</h2><p>{m.limit[lang]}</p></section>}
        {m.docs.length === 0 ? null : <section><h2>{t.documents}</h2><DocLinks files={m.docs} lang={lang} /></section>}
      </div>
    </>
  );
}
