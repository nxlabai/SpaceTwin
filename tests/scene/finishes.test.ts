import { describe, expect, it } from 'vitest';
import type { Space } from '../../src/core/schema/index.ts';
import { floorLook } from '../../src/scene/finishes.ts';
import { LOOKS, PATTERNS, SURFACES } from '../../src/scene/surfaces.ts';

const room = (ko: string, more: Partial<Space> = {}): Space => ({
  id: 'S1', status: 'auto', sourceRef: ['1'], name: { ko }, spaceType: 'unspecified', outlineM: [[0, 0], [1, 0], [1, 1]],
  ceilingHeightM: { basis: 'assumed', value: 2.7, rule: 'x' }, floorFinish: { basis: 'assumed', value: 'unspecified', rule: 'x' }, ...more,
});

describe('floor of a space', () => {
  it.each([
    ['사무실', 'office'], ['설 계 팀', 'office'], ['자재팀 사무실', 'office'], ['제어실', 'office'], ['대회의실', 'meeting'], ['화 장 실(남)', 'restroom'], ['탈의실', 'restroom'],
    ['생산홀', 'production'], ['검사실', 'production'], ['클린룸', 'cleanroom'], ['공장창고', 'storage'], ['자재실', 'storage'], ['기계실', 'mechanical'], ['EPS실', 'plain'], ['EPS-1', 'unused'], ['PS', 'unused'],
    ['계단실-2', 'stairs'], ['화물용 승강기', 'elevator'], ['엘리베이터 홀', 'elevator'], ['로비', 'lobby'], ['방풍실', 'lobby'], ['복도-1', 'corridor'], ['식당', 'rest'], ['전시실', 'exhibition'], ['무명', 'plain'],
  ])('%s is used as %s', (name, use) => {
    expect(floorLook(room(name)).use).toBe(use);
  });

  it('is always an estimate when it follows from the name', () => {
    expect(floorLook(room('로비'))).toEqual({ use: 'lobby', finish: 'tile', basis: 'assumed' });
  });
  it('uses the English name when the Korean one says nothing', () => {
    expect(floorLook(room('A-1', { name: { ko: 'A-1', en: 'Warehouse' } })).use).toBe('storage');
  });
  it('follows the use that the user chose, whatever the name says', () => {
    expect(floorLook(room('로비', { spaceType: 'office' })).finish).toBe('carpet');
  });
  it('keeps a finish that the plan holds, with its basis', () => {
    expect(floorLook(room('로비', { floorFinish: { basis: 'user', value: 'terrazzo' } }))).toEqual({ use: 'lobby', finish: 'terrazzo', basis: 'user' });
  });
  it('knows nothing about a space without a tag', () => {
    const space = room('공간 S013');
    delete (space as { sourceRef?: string[] }).sourceRef;
    expect(floorLook(space)).toMatchObject({ use: 'unused', finish: 'bare' });
    expect(floorLook({ ...space, spaceType: 'storage' }).use).toBe('storage');
  });
});

it('every surface has a colour and a pattern the shader knows', () => {
  expect(SURFACES.length).toBeLessThan(256);
  for (const name of SURFACES) {
    expect(LOOKS[name].colour, name).toMatch(/^#[0-9a-f]{6}$/);
    expect(PATTERNS).toContain(LOOKS[name].pattern);
  }
});
