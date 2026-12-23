import type { Lang } from '../lang.ts';
import { DOCS, type DocFile } from '../modules.ts';
import { TEXT } from '../text.ts';

export const REPOSITORY = 'https://github.com/nxlabai/SpaceTwin';

export function DocLinks({ files, lang }: { readonly files: readonly DocFile[]; readonly lang: Lang }) {
  return (
    <ul className="rows">
      {files.map((file) => (
        <li key={file}><a href={`${REPOSITORY}/blob/${__SOURCE_REF__}/docs/${file}`} target="_blank" rel="noreferrer">{DOCS[file][lang]}<span className="hidden"> ({TEXT[lang].newTab})</span></a></li>
      ))}
    </ul>
  );
}
