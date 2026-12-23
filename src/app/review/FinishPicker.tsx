import type { EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { FINISHES, WALL_FINISHES, floorLook, roomFinish } from '../../scene/finishes.ts';
import { Basis } from '../components/SpacePanel.tsx';
import type { Lang } from '../lang.ts';
import { TEXT } from '../text.ts';
import { REVIEW_TEXT } from './text.ts';

interface Props {
  readonly lang: Lang;
  readonly onEdit: (command: EditCommand) => void;
}
const [BY_USE, MIXED] = ['', 'mixed'] as const;
/** What all of them have, or that they differ. */
const common = (values: readonly string[]): string => (values.every((v) => v === values[0]) ? values[0] ?? BY_USE : MIXED);

/** Floor of the picked spaces. */
export function FloorPicker({ lang, spaces, onEdit }: Props & { readonly spaces: readonly Space[] }) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const looks = spaces.map(floorLook);
  const value = common(looks.map((l) => (l.basis === 'assumed' ? BY_USE : l.finish)));
  const byUse = common(spaces.map((s) => floorLook({ ...s, floorFinish: { basis: 'assumed', value: 'unspecified', rule: 'use' } }).finish));
  const suggested = FINISHES.find((f) => f === byUse);
  return (
    <label>{t.floorFinish} {value === MIXED ? null : <Basis of={looks[0]?.basis ?? 'assumed'} lang={lang} />}
      <select value={value} onChange={(e) => { const finish = e.currentTarget.value; onEdit({ type: 'finish', targets: spaces.map((s) => s.id), finish: finish === BY_USE ? null : finish }); }}>
        {value === MIXED ? <option value={MIXED} disabled>{t.mixed}</option> : null}
        <option value={BY_USE}>{t.byUse(suggested ? own.finish[suggested] : t.mixed)}</option>
        {FINISHES.filter((f) => f !== 'bare' || value === f).map((f) => <option key={f} value={f}>{own.finish[f]}</option>)}
      </select>
    </label>
  );
}

/** Surface of a wall, on both of its sides. */
export function WallPicker({ lang, wall, onEdit }: Props & { readonly wall: FloorPlan['walls'][number] }) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const known = WALL_FINISHES.find((f) => f === wall.finish.value);
  return (
    <label>{t.wallFinish} <Basis of={wall.finish.basis} lang={lang} />
      <select value={known ?? BY_USE} onChange={(e) => { onEdit({ type: 'finish', targets: [wall.id], finish: e.currentTarget.value === BY_USE ? null : e.currentTarget.value }); }}>
        <option value={BY_USE}>{t.byUse(own.wallFinish.paint)}</option>
        {WALL_FINISHES.map((f) => <option key={f} value={f}>{own.wallFinish[f]}</option>)}
      </select>
    </label>
  );
}

/** Walls of the picked spaces, only on the side of the room. */
export function RoomPicker({ lang, spaces, onEdit }: Props & { readonly spaces: readonly Space[] }) {
  const [t, own] = [REVIEW_TEXT[lang], TEXT[lang]];
  const value = common(spaces.map((s) => roomFinish(s) ?? BY_USE));
  return (
    <label>{t.roomFinish} {value === MIXED || value === BY_USE ? null : <Basis of="user" lang={lang} />}
      <select value={value} onChange={(e) => { onEdit({ type: 'finish', part: 'walls', targets: spaces.map((s) => s.id), finish: e.currentTarget.value === BY_USE ? null : e.currentTarget.value }); }}>
        {value === MIXED ? <option value={MIXED} disabled>{t.mixed}</option> : null}
        <option value={BY_USE}>{t.asWalls}</option>
        {WALL_FINISHES.filter((f) => f !== 'glass').map((f) => <option key={f} value={f}>{own.wallFinish[f]}</option>)}
      </select>
    </label>
  );
}
