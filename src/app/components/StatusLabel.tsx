import type { Lang } from '../lang.ts';
import type { ModuleStatus } from '../modules.ts';
import { TEXT } from '../text.ts';

/** The shape differs as well as the word, so that the state does not depend on colour. */
export function StatusLabel({ status, lang }: { readonly status: ModuleStatus; readonly lang: Lang }) {
  return <span className={`status ${status}`}>{TEXT[lang].status[status]}</span>;
}
