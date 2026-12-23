import type { Point } from '../../core/geometry.ts';
import { polygonAreaM2 } from '../../core/geometry.ts';
import type { Source } from './classify.ts';
import { boxOf, distance } from './segments.ts';

/** Area the designer outlined. */
export interface DrawnBoundary {
  readonly corners: readonly Point[];
  readonly areaM2: number;
  readonly centre: Point;
}

/** Written area and the difference that rounding explains. */
const writtenAreas = (source: Source): { readonly value: number; readonly slack: number; readonly at: Point }[] => {
  const pattern = new RegExp(source.profile.labels.area, 'iu');
  return source.flat.texts.flatMap((t) => {
    const digits = pattern.exec(t.text.replace(/\s+/g, ' ').trim())?.[1]?.replaceAll(',', '');
    if (digits === undefined) return [];
    const decimals = digits.split('.')[1]?.length ?? 0;
    return [{ value: Number(digits), slack: 0.5 * 10 ** -decimals + 0.01, at: source.point(t.x, t.y) }];
  });
};

/**
 * Outlines on the layers for areas. Such layers often hold construction lines too. When areas are written in the
 * drawing, only the outlines that enclose a written area count, one for each text.
 */
export const findBoundaries = (source: Source): DrawnBoundary[] => {
  const outlines = source.indices('boundary').flatMap((shape): (DrawnBoundary & { readonly closed: boolean })[] => {
    const points = source.stretches(shape).flatMap((list, i) => (i === 0 ? list : list.slice(1)));
    const [first, last] = [points[0], points[points.length - 1]];
    if (!first || !last || source.entity(shape)?.type === 'HATCH') return [];
    const closed = distance(first, last) <= 0.001;
    const corners = closed ? points.slice(0, -1) : points;
    const areaM2 = corners.length < 3 ? 0 : polygonAreaM2(corners);
    if (areaM2 < source.profile.minSpaceM2) return [];
    const [x0, y0, x1, y1] = boxOf(corners);
    return [{ corners, areaM2, centre: [(x0 + x1) / 2, (y0 + y1) / 2], closed }];
  });
  const written = new Set(writtenAreas(source).flatMap(({ value, slack, at }) =>
    outlines.filter((o) => Math.abs(o.areaM2 - value) <= slack).sort((a, b) => distance(a.centre, at) - distance(b.centre, at)).slice(0, 1)));
  return written.size > 0 ? [...written] : outlines.filter((o) => o.closed);
};
