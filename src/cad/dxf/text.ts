const unicode = (hex: string) => String.fromCodePoint(Number.parseInt(hex, 16));

/** Resolves \U+XXXX, which older files use for characters outside their code page. */
export const unescapeUnicode = (raw: string): string => raw.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) => unicode(hex));

const SYMBOLS: Readonly<Record<string, string>> = { d: '°', c: 'Ø', p: '±', '%': '%' };

/** Characters shown for a single-line TEXT value. */
export const plainText = (raw: string): string => unescapeUnicode(raw)
  .replace(/%%(\d{3})/g, (_, decimal: string) => String.fromCharCode(Number(decimal)))
  .replace(/%%([dcp%])/gi, (_, letter: string) => SYMBOLS[letter.toLowerCase()] ?? '')
  .replace(/%%[uok]/gi, '');

/** Characters shown for an MTEXT value, without its formatting codes. */
export const plainMText = (raw: string): string => plainText(
  unescapeUnicode(raw).replace(
    /\\([\\{}])|\\P|\\~|\\S([^;]*);|\\[ACFHQTWacfhpqtw][^;\\]*;|\\[LlOoKkNX]|[{}]/g,
    (match: string, literal: string | undefined, stacked: string | undefined) => {
      if (literal) return literal;
      if (stacked !== undefined) return stacked.replace(/[#^]/, '/').trim();
      if (match === '\\P') return '\n';
      return match === '\\~' ? ' ' : '';
    },
  ),
);
