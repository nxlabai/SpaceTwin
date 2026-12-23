import { recognize } from '../../src/cad/recognize/recognize.ts';
import { findingsOf } from '../../src/cad/edits/session.ts';
import type { Findings } from '../../src/cad/edits/session.ts';
import type { Profile } from '../../src/cad/profile/profile.ts';
import { read } from './helpers.ts';
import { PROFILE_B, STYLE_B } from './plan-builder.ts';
import { plant } from './plant.ts';

export const EXAMPLE_FILE = new URL('../../src/presets/example-project.json', import.meta.url);

const ENGLISH: Readonly<Record<string, string>> = {
  생산홀: 'Production hall', 제어실: 'Control room', 자재창고: 'Materials store', 검사실: 'Inspection', 기계실: 'Mechanical room', 전기실: 'Electrical room', 탈의실: 'Changing room',
  로비: 'Lobby', 전시실: 'Showroom', '복도-1': 'Corridor 1', '복도-2': 'Corridor 2', 계단실: 'Stairs', 승강기: 'Lift', '화장실(남)': 'Toilets (men)', '화장실(여)': 'Toilets (women)',
  '회의실-1': 'Meeting room 1', '회의실-2': 'Meeting room 2', 식당: 'Canteen', '영업팀 · 설계팀': 'Sales · Design', 영업팀: 'Sales', 설계팀: 'Design', 임원실: 'Executive office', 탕비실: 'Pantry',
};

/** Areas as a designer would outline them: from middle to middle of the walls, some of them across rooms that share a floor. */
const ZONES = [[32.45, 23.05, 39.8, 32.85], [39.8, 23.05, 47.05, 32.85], [32.45, 16.35, 44.55, 23.05], [44.55, 16.35, 53.85, 23.05], [23.95, 27.95, 29.925, 32.85]] as const;
const PROFILE: Profile = { ...PROFILE_B, layers: [...PROFILE_B.layers, { match: '^F-05', category: 'fixture' }, { match: '^T-ZONE$', category: 'boundary' }] };

/** The project the page opens with: an invented factory, drawn as DXF and read by the same recognition as real drawings. */
export const exampleFindings = async (): Promise<Findings> => {
  const drawing = plant(STYLE_B);
  for (const [x0, y0, x1, y1] of ZONES) drawing.polyline([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 'T-ZONE');
  const found = recognize(await read(drawing.build()), { profile: PROFILE, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: PROFILE.id } });
  const { plan } = found;
  const base = {
    ...plan,
    id: 'example-factory',
    level: { ...plan.level, name: { ko: '예시 공장 1층', en: 'Example factory, level 1' } },
    spaces: plan.spaces.map((s) => ({ ...s, name: { ...s.name, ...(ENGLISH[s.name.ko] ? { en: ENGLISH[s.name.ko] } : s.name.ko.startsWith('공간 ') ? { en: s.name.ko.replace('공간', 'Space') } : {}) } })),
  };
  const tags = found.tags.map((t) => ({ ...t, ...(t.name !== undefined && ENGLISH[t.name] ? { nameEn: ENGLISH[t.name] } : {}) }));
  return findingsOf({ ...found, plan: base, tags });
};
