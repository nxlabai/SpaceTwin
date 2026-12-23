import { describe, expect, it } from 'vitest';
import { change, currentPlan, openSession } from '../../src/cad/edits/session.ts';
import { withLayer } from '../../src/cad/profile/edit.ts';
import type { ProfileFile } from '../../src/cad/profile/edit.ts';
import { loadProfile } from '../../src/cad/profile/load.ts';
import { NEW_PROFILE, OpenError, openFiles, projectText } from '../../src/runtime/files.ts';
import { problemOf, readDrawing } from '../../src/runtime/read-drawing.ts';
import type { Progress } from '../../src/runtime/read-drawing.ts';
import { PROFILE_B, STYLE_B, factory } from '../cad/plan-builder.ts';

const text = factory(STYLE_B).build();
const file = new File([text], 'plan.dxf');
const RULES: ProfileFile = { id: 'factory-b', layers: PROFILE_B.layers };
const json = (value: unknown, name = 'x.json') => new File([JSON.stringify(value)], name);
const conversion = { source: { version: 'AC1015', sha256: 'a'.repeat(64) }, converter: { name: 'libredwg', version: '0.15' } };
const stages: Progress[] = [];
const { findings, underlay } = await readDrawing({ file, profile: RULES }, (p) => { stages.push(p); });

describe('reading a drawing in the browser', () => {
  it('recognises it, tells how far it is and keeps the rules', () => {
    expect(findings.base.spaces.map((s) => s.name.ko)).toContain('생산홀');
    expect(findings.base.source).toMatchObject({ format: 'dxf', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as string, profileId: 'factory-b' });
    expect(findings.profile).toEqual(RULES);
    expect(stages.map((s) => s.stage).filter((s, i, all) => s !== all[i - 1])).toEqual(['read', 'expand', 'walls', 'spaces', 'outlines', 'underlay']);
  });

  it('uses the record of a conversion and the origin of an earlier plan', async () => {
    const again = await readDrawing({ file, profile: RULES, conversion, originM: [-5, 3] }, () => undefined);
    expect(again.findings.base.source).toMatchObject({ format: 'dwg', version: 'AC1015', sha256: 'a'.repeat(64) });
    expect(again.findings.base.transform?.originM).toEqual([-5, 3]);
  });

  it('gives the lines of the drawing by layer and meaning', () => {
    const { groups, lines, layers } = underlay;
    expect(groups.at(-1)?.end).toBe(lines.length / 4);
    expect(groups.map((g) => g.start)).toEqual([0, ...groups.slice(0, -1).map((g) => g.end)]);
    const meanings = new Set(groups.map((g) => g.category));
    expect(meanings.has('wall')).toBe(true);
    expect(layers.reduce((sum, l) => sum + l.objects, 0)).toBeGreaterThan(50);
    // The layer of the room names has only texts, and still needs a meaning.
    expect(layers.find((l) => l.category === 'room-tag')?.objects).toBeGreaterThan(0);
    // In plan metres: the drawing is 40 m wide.
    const xs = Array.from(lines).filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(60);
  });

  it('says what went wrong', async () => {
    const fail = async (job: Parameters<typeof readDrawing>[0]) => {
      try {
        await readDrawing(job, () => undefined);
      } catch (error) {
        return problemOf(error).problem;
      }
      return null;
    };
    expect(await fail({ file: new Blob(['AC1015xxxx']), profile: RULES })).toBe('is-dwg');
    expect(await fail({ file: new Blob(['hello']), profile: RULES })).toBe('bad-group-code');
    expect(await fail({ file, profile: { id: 'x', layers: [{ match: '(', category: 'wall' }] } })).toBe('bad-profile');
    expect(problemOf(new DOMException('gone', 'NotReadableError')).problem).toBe('unreadable');
    expect(problemOf('?')).toEqual({ type: 'error', problem: 'failed', detail: '?' });
  });
});

describe('rules for one layer', () => {
  const layer = { name: 'XREF-1$0$A(1).WALL', shortName: 'A(1).WALL' };

  it('match that layer only and replace an earlier rule', () => {
    const once = withLayer(RULES, layer, 'ignore');
    expect(once.layers).toHaveLength(PROFILE_B.layers.length + 1);
    const twice = withLayer(once, layer, 'window');
    expect(twice.layers).toHaveLength(PROFILE_B.layers.length + 1);
    const [rule] = loadProfile(twice).layers;
    expect(rule?.category).toBe('window');
    expect(new RegExp(rule?.match ?? '').test('A(1).WALL')).toBe(true);
    expect(new RegExp(rule?.match ?? '').test('A1xWALL')).toBe(false);
    expect(new RegExp(rule?.reference ?? '').test('XREF-1$0$')).toBe(true);
    expect(new RegExp(rule?.reference ?? '').test('XREF-2$0$')).toBe(false);
  });

  it('change the result when the drawing is read again', async () => {
    const wall = underlay.layers.find((l) => l.category === 'wall' && l.objects > 0)!;
    const without = await readDrawing({ file, profile: withLayer(RULES, wall, 'ignore') }, () => undefined);
    expect(without.underlay.layers.find((l) => l.name === wall.name)?.category).toBe('ignore');
    expect(without.findings.base.walls.length).toBeLessThan(findings.base.walls.length);
  });
});

describe('opening files', () => {
  const reason = async (...files: File[]) => {
    try {
      await openFiles(files);
    } catch (error) {
      if (error instanceof OpenError) return error.problem;
      throw error;
    }
    return null;
  };

  it('tells a drawing, its rules and its conversion record apart by content', async () => {
    expect(await openFiles([file])).toEqual({ kind: 'drawing', file, profile: NEW_PROFILE });
    expect(await openFiles([json(conversion), file, json(RULES)])).toEqual({ kind: 'drawing', file, profile: RULES, conversion });
  });

  it('opens a project with its changes', async () => {
    const session = openSession(findings);
    const [space] = findings.base.spaces;
    const edited = change(session, { type: 'describe', target: space!.id, name: { ko: '새 이름' } }, '2027-01-01T09:00:00Z');
    const opened = await openFiles([new File([await projectText(edited)], 'a.spacetwin.json')]);
    expect(opened.kind === 'project' && currentPlan(opened.session)).toEqual(currentPlan(edited));
  });

  it('refuses what it cannot open', async () => {
    expect(await reason()).toBe('too-many');
    expect(await reason(file, file)).toBe('too-many');
    expect(await reason(json({}), json({}))).toBe('too-many');
    expect(await reason(new File(['AC1015\0\0'], 'a.dxf'))).toBe('is-dwg');
    expect(await reason(json({ a: 1 }))).toBe('unknown');
    expect(await reason(new File(['{'], 'a.json'))).toBe('not-json');
    expect(await reason(file, new File(['{'], 'a.json'))).toBe('not-json');
    expect(await reason(file, json({ layers: 1 }))).toBe('bad-profile');
  });
});
