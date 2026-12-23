import { areaWithHolesM2, sharedAreaM2 } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import { OUTDOOR } from '../../core/outline.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import type { BoundaryMatch, ReviewCode, ReviewItem } from '../recognize/recognize.ts';
import { boxOf, distance } from '../recognize/segments.ts';
import type { RoomTag } from '../recognize/tags.ts';
import { middleOf, regionOf, shown, spotIn, tagsBySpace } from './draft.ts';

/** Things only the recognition can know. The rest follows from the plan and changes with it. */
const LASTING: readonly ReviewCode[] = ['duplicate-number', 'rough-outline', 'door-without-wall', 'opening-without-two-spaces', 'item-without-space'];
/** From the largest effect on the result to the smallest, as the review is meant to go. */
export const REVIEW_ORDER: readonly ReviewCode[] = [
  'leak', 'tag-without-space', 'shared-space', 'divided', 'unnamed-space', 'duplicate-number', 'rough-outline', 'door-without-wall', 'opening-without-two-spaces', 'item-without-space',
];
const SAME_PLACE_M = 0.05;
/** A door that was drawn this near to an unplaced leaf is that leaf. */
const SAME_DOOR_M = 1;

export const lastingNotes = (review: readonly ReviewItem[]): ReviewItem[] => review.filter((r) => LASTING.includes(r.code));

/** What is still open. An item closes when the user confirms, changes or excludes its element, or says that it is in order. */
export const reviewOf = (plan: FloorPlan, tags: readonly RoomTag[], notes: readonly ReviewItem[]): ReviewItem[] => {
  const spaces = new Map(plan.spaces.map((s) => [s.id, s]));
  const bySpace = tagsBySpace(shown(plan), tags);
  const textOf = (t: RoomTag) => [t.number, t.name].filter(Boolean).join(' ');
  const boundaries = plan.virtualBoundaries.filter((v) => v.status === 'auto').map((v): ReviewItem => {
    const [a, b]: [Point, Point] = [v.lineM[0] ?? [0, 0], v.lineM[v.lineM.length - 1] ?? [0, 0]];
    return { code: v.joins.includes(OUTDOOR) ? 'leak' : 'divided', at: middleOf([a, b]), target: v.id, metres: v.lineM.slice(1).reduce((sum, p, i) => sum + distance(p, v.lineM[i] ?? p), 0) };
  });
  const open: ReviewItem[] = [
    ...boundaries,
    ...(bySpace.get(null) ?? []).map((t): ReviewItem => ({ code: 'tag-without-space', at: t.at, text: textOf(t) })),
    ...shown(plan).flatMap((s): ReviewItem[] => {
      const own = bySpace.get(s.id) ?? [];
      if (own.length > 1 && s.status !== 'confirmed') return [{ code: 'shared-space', at: spotIn(s), target: s.id, text: own.map((t) => t.name ?? t.number ?? '').join(' · ') }];
      return own.length === 0 && s.status === 'auto' ? [{ code: 'unnamed-space', at: spotIn(s), target: s.id }] : [];
    }),
    ...notes.filter((n) => {
      if (n.target !== undefined) return spaces.get(n.target)?.status === 'auto';
      return n.code !== 'door-without-wall' || !plan.openings.some((o) => o.status === 'edited' && distance(middleOf(o.spanM), n.at) < SAME_DOOR_M);
    }),
  ];
  const dismissed = plan.edits.flatMap(({ command: c }) => (c.type === 'dismiss' ? [c] : []));
  return open.filter((r) => !dismissed.some((d) => d.code === r.code && distance(d.atM, r.at) < SAME_PLACE_M))
    .sort((a, b) => REVIEW_ORDER.indexOf(a.code) - REVIEW_ORDER.indexOf(b.code));
};

/** Area the designer outlined, as the recognition found it in the drawing. */
export type DrawnArea = Pick<BoundaryMatch, 'outlineM' | 'areaM2' | 'freeM2'>;
export interface AreaMatch {
  /** The space, or the head of the group, that covers the outline best. */
  readonly spaceId: string | null;
  /** Agreement of the free floor, 0 to 1. */
  readonly f1: number;
}
/** Agreement from which an area the designer drew counts as found. */
export const MATCH = 0.9;

/** Compares spaces, or groups of spaces that count as one area, with the areas the designer outlined. */
export const matchAreas = (plan: FloorPlan, areas: readonly DrawnArea[]): AreaMatch[] => {
  const spaces = shown(plan).map((s) => ({ zone: s.zoneId ?? s.id, region: regionOf(s), box: boxOf(s.outlineM), area: areaWithHolesM2(s.outlineM, s.holesM) }));
  const zones = new Map<string, number>();
  for (const s of spaces) zones.set(s.zone, (zones.get(s.zone) ?? 0) + s.area);
  return areas.map(({ outlineM, freeM2 }) => {
    const [x0, y0, x1, y1] = boxOf(outlineM);
    const shares = new Map<string, number>();
    for (const { zone, region, box } of spaces) {
      if (box[0] >= x1 || box[2] <= x0 || box[1] >= y1 || box[3] <= y0) continue;
      shares.set(zone, (shares.get(zone) ?? 0) + sharedAreaM2(region, [outlineM]));
    }
    // Floor inside the outline that belongs to no space counts against the match.
    const free = Math.max(freeM2, [...shares.values()].reduce((a, b) => a + b, 0));
    const best = [...shares].map(([spaceId, shared]) => ({ spaceId, f1: (2 * shared) / (free + (zones.get(spaceId) ?? 0)) })).sort((a, b) => b.f1 - a.f1)[0];
    return best && best.f1 > 0 ? best : { spaceId: null, f1: 0 };
  });
};
