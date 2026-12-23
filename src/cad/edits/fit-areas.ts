import { EditError } from './draft.ts';
import { MATCH, matchAreas } from './review.ts';
import { change, currentPlan } from './session.ts';
import type { Session } from './session.ts';

const matches = (session: Session): boolean[] => matchAreas(currentPlan(session), session.findings.areas).map((m) => m.f1 >= MATCH);

/**
 * Divides and groups spaces along the areas the designer outlined. A change is kept only when its area matches
 * afterwards and no other area stops matching.
 */
export const fitAreas = (start: Session, at: string): Session => {
  let session = start;
  let before = matches(session);
  start.findings.areas.forEach(({ outlineM }, i) => {
    if (before[i] === true) return;
    try {
      const next = change(session, { type: 'fit', outlineM: outlineM.map(([x, y]) => [x, y]) }, at);
      const after = matches(next);
      if (after[i] !== true || before.some((ok, k) => ok && after[k] !== true)) return;
      [session, before] = [next, after];
    } catch (error) {
      if (!(error instanceof EditError)) throw error;
    }
  });
  return session;
};
