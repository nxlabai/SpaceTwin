import { useCallback, useEffect, useRef, useState } from 'react';
import { EditError } from '../cad/edits/draft.ts';
import type { EditProblem } from '../cad/edits/draft.ts';
import { fitAreas } from '../cad/edits/fit-areas.ts';
import { change, currentPlan, discard, openSession, redo, revise, undo } from '../cad/edits/session.ts';
import type { Session, SpaceChange } from '../cad/edits/session.ts';
import { withLayer } from '../cad/profile/edit.ts';
import type { ProfileFile } from '../cad/profile/edit.ts';
import type { Category } from '../cad/profile/profile.ts';
import type { LayerInfo, Underlay } from '../cad/underlay.ts';
import type { Edit, EditCommand, FloorPlan } from '../core/schema/index.ts';
import { EXAMPLE, presetFindings } from '../presets/index.ts';
import type { Preset } from '../presets/index.ts';
import { DrawingError, startReading } from '../runtime/drawing.ts';
import type { Reading } from '../runtime/drawing.ts';
import { NEW_PROFILE, OpenError, download, openFiles, projectText } from '../runtime/files.ts';
import type { OpenProblem, Opened } from '../runtime/files.ts';
import type { DrawingProblem, Progress } from '../runtime/read-drawing.ts';

type Drawing = Extract<Opened, { kind: 'drawing' }>;
export type ProblemCode = EditProblem | OpenProblem | DrawingProblem | 'broken';
export interface Problem {
  readonly code: ProblemCode;
  readonly detail: string;
}

interface Project {
  /** Counts the files that were opened. A revision counts as the same. */
  readonly opened: number;
  /** File it came from, without its extension. */
  readonly name: string | null;
  /** What it was started from, when it came from no file. */
  readonly preset: Preset | null;
  readonly session: Session;
  /** Plan as it is in the file. */
  readonly saved: FloorPlan | null;
  readonly profile: ProfileFile;
  /** The rules differ from those the plan was made with. */
  readonly rulesChanged: boolean;
  readonly drawing: Drawing | null;
  readonly underlay: Underlay | null;
  /** After the drawing was read again. */
  readonly revision: { readonly changed: readonly Edit[]; readonly changes: readonly SpaceChange[] } | null;
}

const fresh = (from: { readonly name: string } | { readonly preset: Preset }, session: Session): Project => {
  const profile = session.findings.profile as ProfileFile | undefined;
  return { opened: 0, name: 'name' in from ? from.name : null, preset: 'preset' in from ? from.preset : null, session, saved: currentPlan(session), profile: profile ?? NEW_PROFILE, rulesChanged: false, drawing: null, underlay: null, revision: null };
};
const START = fresh({ preset: 'factory' }, openSession(EXAMPLE));
/** Name of the file when the user saves a plan that came from none. */
const FILE_OF: Readonly<Record<Preset, string>> = { factory: 'example-factory', apartment: 'example-apartment', blank: 'my-plan' };

/** Everything the review page works on. Lives above the pages, so that changing the page keeps it. */
export const useProject = () => {
  const [project, setProject] = useState<Project>(START);
  const [reading, setReading] = useState<{ readonly name: string; readonly progress: Progress } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Chosen file that waits for a decision, because opening it could lose changes. */
  const [waiting, setWaiting] = useState<{ readonly opened: Opened; readonly name: string } | { readonly preset: Preset } | null>(null);
  const current = useRef<Reading | null>(null);
  const plan = currentPlan(project.session);
  const dirty = project.saved !== plan || project.rulesChanged;
  /** Changes can go on with a revised drawing only when there was a drawing. */
  const revisable = project.preset === null && plan.source !== undefined;

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); };
  }, [dirty]);

  // Changes can still be made while a drawing is read, so the latest ones are looked up afterwards.
  const latest = useRef(project);
  useEffect(() => { latest.current = project; }, [project]);

  const read = useCallback(async (drawing: Drawing, name: string, carryOver: boolean) => {
    current.current?.cancel();
    setWaiting(null);
    setProblem(null);
    setReading({ name, progress: { stage: 'read', part: 0 } });
    const originM = carryOver ? latest.current.session.findings.base.transform?.originM : undefined;
    const own = startReading({ file: drawing.file, profile: drawing.profile, ...(drawing.conversion ? { conversion: drawing.conversion } : {}), ...(originM ? { originM } : {}) },
      (progress) => { setReading({ name, progress }); });
    current.current = own;
    try {
      const { findings, underlay } = await own.result;
      const { session, ...revision } = carryOver ? revise(latest.current.session, findings) : { session: openSession(findings), changed: [], changes: [] };
      setProject((now) => ({
        opened: carryOver ? now.opened : now.opened + 1, name, preset: null, session, saved: null, profile: drawing.profile, rulesChanged: false, drawing, underlay, revision: carryOver ? revision : null,
      }));
    } catch (error) {
      if (current.current !== own) return;
      if (!(error instanceof DrawingError)) setProblem({ code: 'failed', detail: String(error) });
      else if (error.problem !== 'cancelled') setProblem({ code: error.problem, detail: error.message });
    }
    if (current.current === own) {
      current.current = null;
      setReading(null);
    }
  }, []);

  const show = useCallback((opened: Opened, name: string) => {
    if (opened.kind === 'drawing') {
      void read(opened, name, false);
      return;
    }
    // A drawing that is still being read would take the place of this file.
    current.current?.cancel();
    setWaiting(null);
    setProject((now) => ({ ...fresh({ name }, opened.session), opened: now.opened + 1 }));
  }, [read]);

  const start = async (preset: Preset) => {
    current.current?.cancel();
    setWaiting(null);
    setProblem(null);
    try {
      const findings = await presetFindings(preset);
      setProject((now) => ({ ...fresh({ preset }, openSession(findings)), opened: now.opened + 1 }));
    } catch (error) {
      setProblem({ code: 'failed', detail: String(error) });
    }
  };

  const open = async (files: readonly File[]) => {
    setProblem(null);
    setWaiting(null);
    try {
      const opened = await openFiles(files);
      const file = opened.kind === 'drawing' ? opened.file : files[0];
      const name = (file?.name ?? '').replace(/(\.spacetwin)?\.[^.]*$/, '');
      if (dirty || (opened.kind === 'drawing' && revisable)) setWaiting({ opened, name });
      else show(opened, name);
    } catch (error) {
      setProblem(error instanceof OpenError ? { code: error.problem, detail: error.message } : { code: 'failed', detail: String(error) });
    }
  };

  /** Makes a change and returns the plan with it, or null when it is not possible. */
  const attempt = (make: (session: Session, at: string) => Session): FloorPlan | null => {
    try {
      const session = make(project.session, new Date().toISOString());
      setProblem(session === project.session ? { code: 'nothing', detail: '' } : null);
      setProject({ ...project, session });
      return currentPlan(session);
    } catch (error) {
      if (!(error instanceof EditError)) throw error;
      setProblem({ code: error.problem, detail: '' });
      return null;
    }
  };

  return {
    ...project, plan, dirty, revisable, reading, problem, waiting, open,
    /** Starts from a building that needs no file. Asks first when changes would be lost. */
    create: (preset: Preset) => { if (dirty) setWaiting({ preset }); else void start(preset); },
    apply: (command: EditCommand) => attempt((session, at) => change(session, command, at)),
    fitAll: () => attempt(fitAreas),
    undo: () => { setProblem(null); setProject({ ...project, session: undo(project.session) }); },
    redo: () => { setProblem(null); setProject({ ...project, session: redo(project.session) }); },
    /** Gives up a change that was set aside. The saved file then no longer holds it. */
    discard: (id: string) => { setProject({ ...project, session: discard(project.session, id), saved: null }); },
    setLayer: (layer: LayerInfo, category: Category) => {
      if (project.underlay === null) return;
      const layers = project.underlay.layers.map((l) => (l.name === layer.name ? { ...l, category } : l));
      setProject({ ...project, profile: withLayer(project.profile, layer, category), rulesChanged: true, underlay: { ...project.underlay, layers } });
    },
    /** Recognises the open drawing once more, with the changed rules. */
    readAgain: () => { if (project.drawing) void read({ ...project.drawing, profile: project.profile }, project.name ?? '', true); },
    cancel: () => { current.current?.cancel(); },
    /** Answers the question about the waiting file. */
    decide: (answer: 'open' | 'revise' | 'leave') => {
      if (answer === 'leave' || !waiting) setWaiting(null);
      else if ('preset' in waiting) void start(waiting.preset);
      else if (answer === 'open') show(waiting.opened, waiting.name);
      // Rules that came with the new drawing count. Without them, those of the project still apply.
      else if (waiting.opened.kind === 'drawing') void read({ ...waiting.opened, profile: waiting.opened.profile === NEW_PROFILE ? project.profile : waiting.opened.profile }, waiting.name, true);
    },
    save: async () => {
      try {
        const text = await projectText(project.session);
        download(`${project.name ?? FILE_OF[project.preset ?? 'blank']}.spacetwin.json`, text);
        // Changes made while the file was being written are not in it.
        setProject((now) => ({ ...now, saved: plan }));
      } catch (error) {
        setProblem({ code: 'broken', detail: error instanceof Error ? error.message : String(error) });
      }
    },
  };
};
export type ProjectControl = ReturnType<typeof useProject>;
