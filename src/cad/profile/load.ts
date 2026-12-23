import { z } from 'zod';
import { KR_GENERIC } from './kr-generic.ts';
import { profileSchema } from './profile.ts';
import type { Profile } from './profile.ts';

const parts = profileSchema.shape;

/** Profile file: only what differs from a built-in profile. */
export const profileFileSchema = z.strictObject({
  id: parts.id,
  extends: z.literal(KR_GENERIC.id).default(KR_GENERIC.id),
  /** Tested before the rules of the built-in profile. */
  layers: parts.layers.default([]),
  blocks: parts.blocks.default([]),
  labels: parts.labels.partial().default({}),
  limitsM: parts.limitsM.partial().default({}),
  minSpaceM2: parts.minSpaceM2.optional(),
  maxCavityM2: parts.maxCavityM2.optional(),
  assumed: parts.assumed.partial().default({}),
});

/** Drops keys without a value, so that they do not hide the values of the built-in profile. */
const given = (values: object): object => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));

export const loadProfile = (json: unknown): Profile => {
  const file = profileFileSchema.parse(json);
  return profileSchema.parse({
    id: file.id,
    layers: [...file.layers, ...KR_GENERIC.layers],
    blocks: file.blocks,
    labels: { ...KR_GENERIC.labels, ...given(file.labels) },
    limitsM: { ...KR_GENERIC.limitsM, ...given(file.limitsM) },
    minSpaceM2: file.minSpaceM2 ?? KR_GENERIC.minSpaceM2,
    maxCavityM2: file.maxCavityM2 ?? KR_GENERIC.maxCavityM2,
    assumed: { ...KR_GENERIC.assumed, ...given(file.assumed) },
  });
};
