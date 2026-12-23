import type { FloorPlan } from '../../core/schema/index.ts';
import type { Lang } from '../lang.ts';
import type { ModuleInfo } from '../modules.ts';

export interface PlanPageProps {
  readonly module: ModuleInfo;
  readonly lang: Lang;
  readonly plan: FloorPlan;
  /** Id of the selected space, the same on every page. */
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}
