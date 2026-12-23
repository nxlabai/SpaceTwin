import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Frame } from '../../src/app/Frame.tsx';
import { nameIn } from '../../src/app/lang.ts';
import { DOCS, MODULES, type ModuleId } from '../../src/app/modules.ts';
import { hrefOf, pageOf } from '../../src/app/router.ts';
import { ElementPanel } from '../../src/app/review/ElementPanel.tsx';
import { SHOWN_QUANTITIES, TEXT } from '../../src/app/text.ts';
import { EXAMPLE } from '../../src/presets/index.ts';

const LANGS = ['ko', 'en'] as const;
const render = (page: ModuleId | null, lang: (typeof LANGS)[number]) => renderToStaticMarkup(createElement(Frame, { page, lang, onLang: () => undefined }));
const mainOf = (html: string) => html.slice(html.indexOf('<main>'), html.indexOf('</main>'));

describe('addresses', () => {
  it.each(MODULES.map((m) => m.id))('#/%s opens its own page', (id) => {
    expect(pageOf(hrefOf(id))).toBe(id);
  });
  it('opens the overview without an address and tolerates a final slash', () => {
    expect([pageOf(''), pageOf('#'), pageOf('#/'), pageOf('#/lab/')]).toEqual(['overview', 'overview', 'overview', 'lab']);
  });
  it('knows no other page', () => {
    expect([pageOf('#/admin'), pageOf('#/lab/x'), pageOf('#/toString')]).toEqual([null, null, null]);
  });
});

describe.each(LANGS)('pages in %s', (lang) => {
  const t = TEXT[lang];

  it.each(MODULES.map((m) => [m.id, m] as const))('%s shows its name, state and step', (id, m) => {
    const main = mainOf(render(id, lang));
    expect(main).toContain(`>${m.name[lang].replace('&', '&amp;')}</h1>`);
    expect(main).toContain(`<p class="state"><span class="status ${m.status}">${t.status[m.status]}</span><span>STEP ${m.step}</span></p>`);
  });

  it('lists all 11 menus with their state on every page, and marks the current one', () => {
    const html = render('lab', lang);
    const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
    expect(MODULES).toHaveLength(11);
    for (const m of MODULES) expect(nav).toContain(`<span>${m.name[lang].replace('&', '&amp;')}</span><span class="status ${m.status}">`);
    expect(nav.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it('says so when there is no such page', () => {
    const main = mainOf(render(null, lang));
    expect(main).toContain(t.missingTitle);
    expect(main).toContain('href="#/overview"');
  });

  it('shows no environment value, because nothing calculates one yet', () => {
    const main = mainOf(render('overview', lang));
    expect(main.match(new RegExp(`<span class="hidden">${t.noValue}</span>`, 'g'))).toHaveLength(SHOWN_QUANTITIES.length);
    expect(main).toContain(t.notice);
  });

  it('marks estimated heights and says that the example is invented', () => {
    const panel = (id: string) => renderToStaticMarkup(createElement(ElementPanel, { plan: EXAMPLE.base, lang, picked: [id], onPick: () => undefined, onEdit: () => undefined }));
    for (const basis of ['assumed', 'cad'] as const) {
      const space = EXAMPLE.base.spaces.find((s) => s.ceilingHeightM.basis === basis);
      expect(panel(space?.id ?? '')).toContain(`<span class="basis ${basis}">${t.basis[basis]}</span>`);
    }
    expect(mainOf(render('spatial', lang))).toContain(t.planCaption.factory);
    expect(mainOf(render('overview', lang))).toMatch(new RegExp(`<dt>${t.floor}</dt><dd>[^<]+<span class="basis assumed">${t.basis.assumed}</span>`));
  });
});

describe('contents', () => {
  it('has both languages and no Korean in the English pages', () => {
    for (const m of MODULES) {
      // The field for the Korean name holds a Korean name.
      const main = mainOf(render(m.id, 'en')).replace(/ value="[^"]*"/g, '');
      expect(main, m.id).not.toMatch(/[가-힣]/);
      for (const label of [m.name, m.purpose, ...m.now, ...m.next, ...(m.limit ? [m.limit] : [])]) expect(label.ko).toMatch(/[가-힣]|HumanTwin/);
    }
  });

  it('calls a menu planned exactly when nothing in it works', () => {
    for (const m of MODULES) {
      expect(m.now.length === 0, m.id).toBe(m.status === 'planned');
      expect(m.next.length === 0, m.id).toBe(m.status === 'available');
    }
  });

  it('links only to documents that exist', () => {
    for (const file of Object.keys(DOCS)) expect(existsSync(new URL(`../../docs/${file}`, import.meta.url)), file).toBe(true);
  });

  it('falls back to the Korean name when the drawing has no English one', () => {
    expect([nameIn({ ko: '복도' }, 'en'), nameIn({ ko: '복도', en: 'Corridor' }, 'en'), nameIn({ ko: '복도', en: 'Corridor' }, 'ko')]).toEqual(['복도', 'Corridor', '복도']);
  });
});
