import { useEffect, useMemo, useState } from 'react';
import type { FloorPlan } from '../../core/schema/index.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';
import type { PlanRenderer } from '../../scene/plan-renderer.ts';
import type { Layers } from './PlanView.tsx';

/** `lines`: the picture is not ready, so the line plan has to stand in. `failed`: this browser cannot draw it. */
export type PictureState = 'lines' | 'ready' | 'failed';
/** A renderer with the canvas it draws on. The canvas moves to the view that is shown. */
export interface Engine {
  readonly renderer: PlanRenderer;
  readonly canvas: HTMLCanvasElement;
}
export interface Picture {
  readonly state: PictureState;
  readonly engine: Engine | null;
}

/** Light map of phones and tablets, whose graphics chips are slower. */
const SMALL_MAP = 2_000_000;

/**
 * Picture of a plan for all of its views, so that changing the view needs no new light. Three.js is loaded and the
 * light worked out when a picture is first wanted.
 */
export const usePicture = (plan: FloorPlan, paths: PlanPaths, { items, lamps }: Pick<Layers, 'items' | 'lamps'>, wanted: boolean): Picture => {
  const [made, setMade] = useState<(Engine & { readonly show: (plan: FloorPlan, paths: PlanPaths) => Promise<void> }) | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = useMemo(() => (items && lamps ? plan : { ...plan, items: plan.items.filter((i) => (i.category === 'lighting' ? lamps : items)) }), [plan, items, lamps]);
  /** Plan of the picture. While a changed one is worked out, the picture before stays. */
  const [ready, setReady] = useState<FloorPlan | null>(null);
  const [started, setStarted] = useState(wanted);
  if (wanted && !started) setStarted(true);
  // While only lines are seen, changes of the plan wait, and then there is no picture to keep.
  if (!wanted && ready !== null && ready !== shown) setReady(null);

  useEffect(() => {
    if (!started) return undefined;
    // A canvas of its own for each renderer, because a context that was given back cannot be used again.
    const canvas = document.createElement('canvas');
    let renderer: PlanRenderer | null = null;
    let gone = false;
    const fail = () => { if (!gone) setFailed(true); };
    canvas.addEventListener('webglcontextlost', fail);
    void (async () => {
      try {
        const [{ PlanRenderer: Renderer }, { planMeshes }] = await Promise.all([import('../../scene/plan-renderer.ts'), import('../../scene/plan-mesh.ts')]);
        if (gone) return;
        const own = new Renderer(canvas, window.matchMedia('(pointer: coarse)').matches ? { mapTexels: SMALL_MAP } : {});
        renderer = own;
        setMade({ renderer: own, canvas, show: (next, { bounds }) => own.setPlan(planMeshes(next), bounds) });
      } catch {
        // No WebGL2, or none left: the page then says so and keeps the lines.
        fail();
      }
    })();
    return () => {
      gone = true;
      setMade(null);
      setReady(null);
      renderer?.dispose();
      canvas.remove();
    };
  }, [started]);

  useEffect(() => {
    if (!made || !wanted || ready === shown) return undefined;
    let current = true;
    void made.show(shown, paths).then(() => { if (current) setReady(shown); });
    return () => { current = false; };
  }, [made, wanted, shown, paths, ready]);

  return { state: failed ? 'failed' : ready === null ? 'lines' : 'ready', engine: made };
};
