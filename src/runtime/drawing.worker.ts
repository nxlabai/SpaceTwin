import { problemOf, readDrawing } from './read-drawing.ts';
import type { DrawingAnswer, DrawingJob } from './read-drawing.ts';

const answer = (message: DrawingAnswer, transfer: Transferable[] = []): void => { self.postMessage(message, { transfer }); };

/** One worker reads one drawing. The page ends it afterwards, which also gives back its memory. */
self.onmessage = ({ data }: MessageEvent<DrawingJob>) => {
  readDrawing(data, (progress) => { answer({ type: 'progress', progress }); }).then(
    (result) => { answer({ type: 'done', result }, [result.underlay.lines.buffer as ArrayBuffer]); },
    (error: unknown) => { answer(problemOf(error)); },
  );
};
