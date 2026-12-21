import { useEffect, useState } from 'react';
import { MODULES } from './modules.ts';
import { TEXT, type Lang } from './text.ts';

export function App() {
  const [lang, setLang] = useState<Lang>('ko');
  const t = TEXT[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <main>
      <header>
        <button type="button" onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}>{t.switchTo}</button>
        <h1>SpaceTwin</h1>
        <p>{t.tagline}</p>
        <p className="notice" role="note">{t.notice}</p>
      </header>
      <section aria-labelledby="modules">
        <h2 id="modules">{t.modules}</h2>
        <ol>
          {MODULES.map((m) => (
            <li key={m.id}>
              <span className="name">{m.name[lang]}</span>
              <span className="step">{t.step} {m.step}</span>
              <span className="status">{t.status[m.status]}</span>
            </li>
          ))}
        </ol>
      </section>
      <footer>
        <a href="https://nxlabai.github.io/HumanTwin/">{t.humanTwin}</a>
        <a href="https://github.com/nxlabai/SpaceTwin">{t.source}</a>
      </footer>
    </main>
  );
}
