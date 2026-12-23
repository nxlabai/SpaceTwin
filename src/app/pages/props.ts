import type { Lang } from '../lang.ts';
import type { ModuleInfo } from '../modules.ts';
import type { ProjectControl } from '../project.ts';

export interface PlanPageProps {
  readonly module: ModuleInfo;
  readonly lang: Lang;
  readonly project: ProjectControl;
  /** Id of the selected space, the same on every page. */
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}
