import { useEffect, useRef, useState } from 'react';
import { Frame } from './Frame.tsx';
import { storeLang, storedLang } from './lang.ts';
import { MODULES } from './modules.ts';
import { usePage } from './router.ts';
import { TEXT } from './text.ts';

export function App() {
  const page = usePage();
  const [lang, setLang] = useState(storedLang);
  const name = MODULES.find((m) => m.id === page)?.name[lang] ?? TEXT[lang].missingTitle;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${name} – SpaceTwin`;
  }, [lang, name]);

  // A new page starts at its top, and a screen reader reads its title.
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    window.scrollTo(0, 0);
    document.querySelector('h1')?.focus({ preventScroll: true });
  }, [page]);

  return <Frame page={page} lang={lang} onLang={(next) => { storeLang(next); setLang(next); }} />;
}
