import { useState } from 'react';
import { EXAMPLE_PLAN } from '../presets/index.ts';
import { REPOSITORY } from './components/DocLinks.tsx';
import { StatusLabel } from './components/StatusLabel.tsx';
import type { Lang } from './lang.ts';
import { MODULES, type ModuleId } from './modules.ts';
import { ModulePage } from './pages/ModulePage.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { SpatialPage } from './pages/SpatialPage.tsx';
import { hrefOf } from './router.ts';
import { TEXT } from './text.ts';

const focusTitle = () => { document.querySelector('h1')?.focus(); };
const LARGEST = EXAMPLE_PLAN.spaces.find((s) => s.name.en === 'Production hall') ?? EXAMPLE_PLAN.spaces[0];

interface Props {
  readonly page: ModuleId | null;
  readonly lang: Lang;
  readonly onLang: (lang: Lang) => void;
}

/** Menu, language and footer around the current page. */
export function Frame({ page, lang, onLang }: Props) {
  const t = TEXT[lang];
  const other: Lang = lang === 'ko' ? 'en' : 'ko';
  // Holds the page on which the menu was opened: going to another page closes it.
  const [menuOn, setMenuOn] = useState<ModuleId | null | undefined>(undefined);
  const open = menuOn !== undefined && menuOn === page;
  const [selected, setSelected] = useState(LARGEST?.id ?? '');
  const module = MODULES.find((m) => m.id === page);
  const planProps = { lang, plan: EXAMPLE_PLAN, selected, onSelect: setSelected };

  return (
    <div className="frame" onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open) return;
      setMenuOn(undefined);
      document.getElementById('menu-button')?.focus();
    }}>
      {/* A link to "#main" would change the page, because the page is named after "#". */}
      <button type="button" className="skip" onClick={focusTitle}>{t.skip}</button>
      <div className="side">
        <div className="bar">
          <a className="brand" href={hrefOf('overview')}>SpaceTwin</a>
          <button type="button" id="menu-button" aria-expanded={open} aria-controls="menu" onClick={() => { setMenuOn(open ? undefined : page); }}>{t.menu}</button>
          <button type="button" lang={other} onClick={() => { onLang(other); }}>{t.switchTo}</button>
        </div>
        <nav id="menu" className={open ? 'open' : undefined} aria-label={t.menu}>
          <ul>
            {MODULES.map((m) => (
              <li key={m.id}>
                <a href={hrefOf(m.id)} aria-current={m.id === page ? 'page' : undefined} onClick={() => { setMenuOn(undefined); }}>
                  <span>{m.name[lang]}</span><StatusLabel status={m.status} lang={lang} />
                </a>
              </li>
            ))}
          </ul>
          <ul className="key" aria-label={t.statusHeading}>
            {(['planned', 'prototype', 'available'] as const).map((status) => <li key={status}><StatusLabel status={status} lang={lang} /></li>)}
          </ul>
        </nav>
      </div>
      <div className="content">
        <main>
          {module === undefined ? (
            <header className="page-head">
              <h1 tabIndex={-1}>{t.missingTitle}</h1>
              <p>{t.missing}</p>
              <p><a href={hrefOf('overview')}>{t.toOverview}</a></p>
            </header>
          ) : module.id === 'overview' ? <OverviewPage module={module} {...planProps} />
            : module.id === 'spatial' ? <SpatialPage module={module} {...planProps} />
              : <ModulePage module={module} lang={lang} />}
        </main>
        <footer>
          <p>{t.researchOnly}</p>
          <a href="https://nxlabai.github.io/HumanTwin/">{t.humanTwin}</a>
          <a href={REPOSITORY}>{t.source}</a>
        </footer>
      </div>
    </div>
  );
}
