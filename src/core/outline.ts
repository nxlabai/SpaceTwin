import { perimeterM, polygonAreaM2, sharedAreaM2 } from './geometry.ts';
import type { Point } from './geometry.ts';

/** Reserved space id for ambient air: a boundary condition, never a computed zone. */
export const OUTDOOR = 'outdoor';

/** Outlines traced from the same line may differ by this much without counting as an error. */
const OUTLINE_TOLERANCE_M = 0.001;
export const outlineSlackM2 = (outline: readonly Point[]): number => OUTLINE_TOLERANCE_M * perimeterM(outline);

/** Problems that make the area of an outline meaningless. */
export const outlineIssues = (outline: readonly Point[], holes: readonly (readonly Point[])[] = []): string[] => {
  const area = polygonAreaM2(outline);
  if (area <= 0) return ['footprint has no area'];
  // A self-crossing outline covers another area than the shoelace formula gives.
  if (Math.abs(sharedAreaM2([outline], [outline]) - area) > outlineSlackM2(outline)) return ['outline crosses itself'];
  const issues: string[] = [];
  holes.forEach((hole, i) => {
    if (sharedAreaM2([hole], [outline]) < polygonAreaM2(hole) - outlineSlackM2(hole)) issues.push('hole reaches outside the outline');
    if (holes.slice(i + 1).some((other) => sharedAreaM2([hole], [other]) > outlineSlackM2(hole))) issues.push('holes overlap');
  });
  return issues;
};
