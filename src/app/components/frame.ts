import { useCallback, useState } from 'react';
import type { CSSProperties } from 'react';
import { viewBoxAt } from '../../scene/plan-paths.ts';
import type { PlanPaths } from '../../scene/plan-paths.ts';

export const PLAN_MARGIN_M = 0.6;
export const NAME_PX = 13;

/** Size of an element on the screen, as it changes. */
export const useSize = <T extends Element>(): readonly [ref: (element: T | null) => (() => void) | undefined, size: { readonly width: number; readonly height: number }] => {
  const [size, setSize] = useState({ width: 800, height: 500 });
  const measure = useCallback((element: T | null) => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === 0) return;
      const { width, height } = entry.contentRect;
      setSize((now) => (now.width === width && now.height === height ? now : { width, height }));
    });
    observer.observe(element);
    return () => { observer.disconnect(); };
  }, []);
  return [measure, size];
};

/** Shape of the frame around the plan. It must not follow the part that is shown, which is fitted to the frame. */
export const frameStyle = (paths: PlanPaths): CSSProperties => {
  const { width, height } = viewBoxAt(paths.bounds, PLAN_MARGIN_M);
  return { aspectRatio: `${String(width)} / ${String(height)}` };
};
