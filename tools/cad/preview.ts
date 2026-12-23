import type { Point } from '../../src/core/geometry.ts';
import { spaceAreaM2 } from '../../src/core/schema/index.ts';
import type { FloorPlan } from '../../src/core/schema/index.ts';
import type { ReviewItem } from '../../src/cad/recognize/recognize.ts';

const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const FILLS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe', '#cffafe', '#ffedd5', '#e2e8f0'];
const OPENING_COLOURS: Readonly<Record<FloorPlan['openings'][number]['kind'], string>> = { door: '#c2410c', window: '#0284c7', shutter: '#7c3aed', open: '#6b7280' };

/** Line drawing for checking what was recognised. It is not the rendered plan of the product. */
export const previewSvg = (plan: FloorPlan, review: readonly ReviewItem[]): string => {
  const points: Point[] = [...plan.spaces.flatMap((s) => s.outlineM), ...plan.walls.flatMap((w) => w.axisM)];
  if (points.length === 0) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>\n';
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [x0, y0, x1, y1] = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2];
  const n = (v: number) => String(Math.round(v * 1000) / 1000);
  // SVG counts downwards.
  const xy = ([x, y]: Point) => `${n(x - x0)} ${n(y1 - y)}`;
  const ring = (list: readonly Point[]) => `M${list.map(xy).join('L')}Z`;
  const line = ([a, b]: readonly [Point, Point], attributes: string) => `<path d="M${xy(a)}L${xy(b)}" ${attributes}/>`;
  const text = (at: Point, size: number, content: string, attributes = '') => `<text x="${n(at[0] - x0)}" y="${n(y1 - at[1])}" font-size="${n(size)}" ${attributes}>${escape(content)}</text>`;

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(x1 - x0)} ${n(y1 - y0)}" font-family="'Malgun Gothic', 'Noto Sans KR', sans-serif" text-anchor="middle">`,
    '<rect width="100%" height="100%" fill="#fff"/>',
  ];
  plan.spaces.forEach((s, i) => {
    out.push(`<path d="${[s.outlineM, ...s.holesM ?? []].map(ring).join('')}" fill="${FILLS[i % FILLS.length] ?? '#eee'}" fill-rule="evenodd" stroke="#64748b" stroke-width="0.03"><title>${escape(`${s.id} ${s.name.ko}`)}</title></path>`);
  });
  for (const i of plan.items) {
    const place = `translate(${n(i.positionM[0] - x0)} ${n(y1 - i.positionM[1])}) rotate(${n(-i.rotationDeg)})`;
    out.push(`<rect x="${n(-i.widthM / 2)}" y="${n(-i.depthM / 2)}" width="${n(i.widthM)}" height="${n(i.depthM)}" transform="${place}" fill="none" stroke="${i.category === 'equipment' ? '#b45309' : '#94a3b8'}" stroke-width="0.02"/>`);
  }
  for (const w of plan.walls) out.push(line(w.axisM, `stroke="#334155" stroke-width="${n(w.thicknessM.value)}"`));
  for (const c of plan.columns) out.push(`<path d="${ring(c.outlineM)}" fill="#0f172a"/>`);
  for (const o of plan.openings) out.push(line(o.spanM, `stroke="${OPENING_COLOURS[o.kind]}" stroke-width="0.16"`));
  for (const v of plan.virtualBoundaries) out.push(`<path d="M${v.lineM.map(xy).join('L')}" fill="none" stroke="#dc2626" stroke-width="0.08" stroke-dasharray="0.3 0.2"/>`);
  for (const s of plan.spaces) {
    const area = spaceAreaM2(s);
    const size = Math.min(0.9, Math.max(0.18, Math.sqrt(area) / 12));
    const [cx, cy] = labelPoint([s.outlineM, ...s.holesM ?? []]);
    out.push(text([cx, cy], size, s.name.ko, 'fill="#0f172a"'), text([cx, cy - size * 1.2], size * 0.75, `${s.number ?? ''} ${area.toFixed(1)} m²`.trim(), 'fill="#475569"'));
  }
  review.forEach((r, i) => {
    out.push(`<circle cx="${n(r.at[0] - x0)}" cy="${n(y1 - r.at[1])}" r="0.3" fill="#dc2626" fill-opacity="0.75"><title>${escape(`${String(i + 1)} ${r.code} ${r.text ?? ''}`)}</title></circle>`);
    out.push(text([r.at[0], r.at[1] - 0.12], 0.32, String(i + 1), 'fill="#fff"'));
  });
  out.push('</svg>');
  return `${out.join('\n')}\n`;
};

/** Middle of the longest free stretch halfway up, so that the label of an L-shaped room lies inside it. */
const labelPoint = (rings: readonly (readonly Point[])[]): Point => {
  const ys = (rings[0] ?? []).map((p) => p[1]);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-4;
  const xs = rings.flatMap((ring) => ring.flatMap(([ax, ay], i): number[] => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    return (ay <= y) === (by <= y) ? [] : [ax + ((bx - ax) * (y - ay)) / (by - ay)];
  })).sort((a, b) => a - b);
  let best: readonly [number, number] = [xs[0] ?? 0, xs[1] ?? 0];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const [a, b] = [xs[i] ?? 0, xs[i + 1] ?? 0];
    if (b - a > best[1] - best[0]) best = [a, b];
  }
  return [(best[0] + best[1]) / 2, y];
};
