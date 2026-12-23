import type { LayerInfo } from '../underlay.ts';
import type { Category } from './profile.ts';

/** Profile file as the user writes it. Only the part that the page changes is described here. */
export interface ProfileFile {
  readonly id: string;
  readonly layers?: readonly { readonly match: string; readonly reference?: string | undefined; readonly category: Category }[] | undefined;
}

const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Adds a rule for exactly one layer in front of the others, in the place of an earlier one. */
export const withLayer = <T extends ProfileFile>(profile: T, { name, shortName }: Pick<LayerInfo, 'name' | 'shortName'>, category: Category): T => {
  const rule = { match: `^${literal(shortName)}$`, reference: `^${literal(name.slice(0, name.length - shortName.length))}$`, category };
  return { ...profile, layers: [rule, ...(profile.layers ?? []).filter((r) => r.match !== rule.match || r.reference !== rule.reference)] };
};
