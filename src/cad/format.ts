/** AutoCAD release by the version string that starts a DWG file and stands in $ACADVER of a DXF file. */
const RELEASES: Readonly<Record<string, string>> = {
  AC1009: 'R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018',
};
export const releaseOf = (version: string): string | null => RELEASES[version] ?? null;

export type CadFormat =
  | { readonly kind: 'dwg'; readonly version: string }
  | { readonly kind: 'dxf'; readonly binary: boolean }
  | { readonly kind: 'unknown' };

const BINARY_DXF = 'AutoCAD Binary DXF';

/** Decides from the first bytes, never from the file name. Pass at least 256 bytes when the file has them. */
export const detectFormat = (head: Uint8Array): CadFormat => {
  let text = '';
  for (const byte of head.subarray(0, 256)) text += String.fromCharCode(byte);
  if (/^AC10\d\d/.test(text)) return { kind: 'dwg', version: text.slice(0, 6) };
  if (text.startsWith(BINARY_DXF)) return { kind: 'dxf', binary: true };
  // Text DXF starts with "0 / SECTION", possibly after a byte order mark and 999 comments.
  return /^(\u00ef\u00bb\u00bf)?\s*(999\s*\r?\n[^\n]*\n\s*)*0\s*\r?\n\s*SECTION/.test(text) ? { kind: 'dxf', binary: false } : { kind: 'unknown' };
};

/** Metres per drawing unit by $INSUNITS. Units that no floor plan uses are left out on purpose. */
const METRES_PER_UNIT: Readonly<Record<number, number>> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 10: 0.9144, 14: 0.1 };
export const metresPerUnit = (insunits: number): number | null => METRES_PER_UNIT[insunits] ?? null;
