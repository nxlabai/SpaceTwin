import { useRef, useState } from 'react';
import { editsOf } from '../../cad/edits/session.ts';
import type { Lang } from '../lang.ts';
import type { ProjectControl } from '../project.ts';
import { PRESETS } from '../../presets/index.ts';
import { REVIEW_TEXT } from './text.ts';

/** Opens and saves files, takes changes back and shows how far a drawing is read. */
export function FileBar({ project, lang }: { readonly project: ProjectControl; readonly lang: Lang }) {
  const t = REVIEW_TEXT[lang];
  const input = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const { reading, waiting, problem } = project;
  const edits = editsOf(project.session).length;
  const drawing = waiting && 'opened' in waiting && waiting.opened.kind === 'drawing' && project.revisable;
  return (
    <section className="files" aria-label={t.file}>
      <div className="pills">
        <button type="button" onClick={() => { input.current?.click(); }}>{t.open}</button>
        <button type="button" aria-expanded={creating} onClick={() => { setCreating(!creating); }}>{t.create}</button>
        <button type="button" onClick={() => { void project.save(); }}>{t.save}</button>
        <button type="button" disabled={edits === 0} onClick={project.undo}>{t.undo}</button>
        <button type="button" disabled={project.session.undone.length === 0} onClick={project.redo}>{t.redo}</button>
        <input
          ref={input} type="file" multiple hidden accept=".dxf,.dwg,.json" aria-label={t.open}
          onChange={(e) => {
            const files = [...e.currentTarget.files ?? []];
            // The same file can be chosen again.
            e.currentTarget.value = '';
            if (files.length > 0) void project.open(files);
          }}
        />
        <p className="current"><strong>{project.name ?? t.preset[project.preset ?? 'blank']}</strong> <span>{t.changes(edits)}</span>{project.dirty ? <span className="basis assumed">{t.unsaved}</span> : null}</p>
      </div>
      {creating ? (
        <div className="message">
          <p>{t.createHint}</p>
          <div className="pills" role="group" aria-label={t.create}>
            {[...PRESETS].reverse().map((preset) => <button key={preset} type="button" onClick={() => { setCreating(false); project.create(preset); }}>{t.preset[preset]}</button>)}
          </div>
        </div>
      ) : <p>{t.openHint}</p>}
      {reading ? (
        <div className="reading" role="status">
          <p>{reading.name}: {t.stage[reading.progress.stage]}{reading.progress.part === undefined ? '' : ` ${String(Math.round(reading.progress.part * 100))}%`}</p>
          <button type="button" onClick={project.cancel}>{t.cancel}</button>
        </div>
      ) : null}
      {waiting ? (
        <div className="message" role="alert">
          <p><strong>{'preset' in waiting ? t.preset[waiting.preset] : waiting.name}</strong></p>
          {drawing ? <p>{t.waitRevise}</p> : null}
          {project.dirty ? <p>{t.waitOpen}</p> : null}
          <div className="pills">
            {drawing ? <button type="button" onClick={() => { project.decide('revise'); }}>{t.revise}</button> : null}
            <button type="button" onClick={() => { project.decide('open'); }}>{project.dirty ? t.openAnyway : t.openNew}</button>
            <button type="button" onClick={() => { project.decide('leave'); }}>{t.leave}</button>
          </div>
        </div>
      ) : null}
      {problem ? <div className="message" role="alert"><p>{t.problem[problem.code]}</p>{problem.detail === '' ? null : <p className="detail">{problem.detail}</p>}</div> : null}
    </section>
  );
}
