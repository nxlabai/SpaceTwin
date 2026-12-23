import { useEffect, useRef } from 'react';
import type { Underlay } from '../../cad/underlay.ts';
import type { ViewBox } from '../../scene/plan-paths.ts';

interface Props {
  readonly underlay: Underlay;
  readonly view: ViewBox;
  readonly width: number;
  readonly height: number;
  /** Index of the layer to highlight. */
  readonly layer: number | null;
}

const COLOURS = { used: '#7f9cb8', unused: '#54697f', chosen: '#5eead4' };
/** Shorter lines than this cannot be seen, and a drawing has very many of them. */
const SHORTEST_PX = 0.7;
const IDLE_MS = 90;

const draw = (canvas: HTMLCanvasElement, { underlay, view, width, height, layer }: Props): void => {
  const density = Math.min(window.devicePixelRatio || 1, 2);
  [canvas.width, canvas.height] = [Math.round(width * density), Math.round(height * density)];
  const context = canvas.getContext('2d');
  if (!context) return;
  const scale = canvas.width / view.width;
  const { lines } = underlay;
  const [left, top, right, bottom] = [view.x, view.y, view.x + view.width, view.y + view.height];
  const shortest = (SHORTEST_PX * density) / scale;
  // The chosen layer is drawn last, above the others.
  for (const g of [...underlay.groups].sort((a, b) => Number(a.layer === layer) - Number(b.layer === layer))) {
    const category = underlay.layers[g.layer]?.category ?? null;
    context.strokeStyle = g.layer === layer ? COLOURS.chosen : category === null || category === 'ignore' ? COLOURS.unused : COLOURS.used;
    context.lineWidth = (g.layer === layer ? 2 : 0.8) * density;
    context.beginPath();
    for (let i = g.start * 4; i < g.end * 4; i += 4) {
      const [ax, ay, bx, by] = [lines[i] ?? 0, -(lines[i + 1] ?? 0), lines[i + 2] ?? 0, -(lines[i + 3] ?? 0)];
      if (Math.max(ax, bx) < left || Math.min(ax, bx) > right || Math.max(ay, by) < top || Math.min(ay, by) > bottom) continue;
      if (Math.abs(bx - ax) + Math.abs(by - ay) < shortest) continue;
      context.moveTo((ax - left) * scale, (ay - top) * scale);
      context.lineTo((bx - left) * scale, (by - top) * scale);
    }
    context.stroke();
  }
};

/**
 * Lines of the drawing behind the plan. Drawing a million lines takes too long for every step of a movement, so the
 * last picture is moved and stretched along and drawn again when the view rests.
 */
export function UnderlayCanvas(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<Props | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const finish = () => {
      draw(canvas, props);
      canvas.style.transform = '';
      drawn.current = props;
    };
    const last = drawn.current;
    if (!last || last.underlay !== props.underlay || last.layer !== props.layer) {
      finish();
      return undefined;
    }
    const [{ view: old }, { view }] = [last, props];
    const px = props.width / view.width;
    canvas.style.transform = `translate(${String((old.x - view.x) * px)}px, ${String((old.y - view.y) * px)}px) scale(${String(old.width / view.width)})`;
    const timer = setTimeout(finish, IDLE_MS);
    return () => { clearTimeout(timer); };
  });
  return <canvas ref={ref} aria-hidden="true" />;
}
