import { useSyncExternalStore } from 'react';
import { MODULES, type ModuleId } from './modules.ts';

/** GitHub Pages serves one file, so the page is in the part after `#`. `null`: there is no such page. */
export const pageOf = (hash: string): ModuleId | null => {
  const path = hash.replace(/^#\/?/, '').replace(/\/$/, '');
  if (path === '') return 'overview';
  return MODULES.find((m) => m.id === path)?.id ?? null;
};
export const hrefOf = (id: ModuleId): string => `#/${id}`;

const subscribe = (changed: () => void): (() => void) => {
  window.addEventListener('hashchange', changed);
  return () => { window.removeEventListener('hashchange', changed); };
};
export const usePage = (): ModuleId | null => useSyncExternalStore(subscribe, () => pageOf(window.location.hash));
