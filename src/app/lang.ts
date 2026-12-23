export type Lang = 'ko' | 'en';
export interface Label {
  readonly ko: string;
  readonly en: string;
}

const KEY = 'spacetwin.lang';

/** Storage is unavailable in some private windows. The page then starts in Korean every time. */
export const storedLang = (): Lang => {
  try {
    return window.localStorage.getItem(KEY) === 'en' ? 'en' : 'ko';
  } catch {
    return 'ko';
  }
};
export const storeLang = (lang: Lang): void => {
  try {
    window.localStorage.setItem(KEY, lang);
  } catch {
    // Only the choice for the next visit is lost.
  }
};

/** Many drawings name rooms in Korean only. */
export const nameIn = (name: { readonly ko: string; readonly en?: string | undefined }, lang: Lang): string => (lang === 'en' ? name.en : undefined) ?? name.ko;

export const formatNumber = (value: number, lang: Lang, digits = 1): string =>
  new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
