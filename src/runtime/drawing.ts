import type { DrawingAnswer, DrawingJob, DrawingProblem, DrawingResult, Progress } from './read-drawing.ts';

export class DrawingError extends Error {
  readonly problem: DrawingProblem;
  constructor(problem: DrawingProblem, detail = '') {
    super(detail);
    this.name = 'DrawingError';
    this.problem = problem;
  }
}

export interface Reading {
  readonly result: Promise<DrawingResult>;
  readonly cancel: () => void;
}

/** Reads a drawing in a worker of its own. */
export const startReading = (job: DrawingJob, onProgress: (progress: Progress) => void): Reading => {
  const worker = new Worker(new URL('./drawing.worker.ts', import.meta.url), { type: 'module' });
  let cancel = () => { worker.terminate(); };
  const result = new Promise<DrawingResult>((resolve, reject) => {
    const end = (problem: DrawingProblem, detail = '') => {
      worker.terminate();
      reject(new DrawingError(problem, detail));
    };
    cancel = () => { end('cancelled'); };
    worker.onmessage = ({ data }: MessageEvent<DrawingAnswer>) => {
      if (data.type === 'progress') {
        onProgress(data.progress);
      } else if (data.type === 'error') {
        end(data.problem, data.detail);
      } else {
        worker.terminate();
        resolve(data.result);
      }
    };
    // Also called when the browser stops the worker because the memory is used up.
    worker.onerror = (event) => { end('failed', event.message); };
    worker.postMessage(job);
  });
  return { result, cancel: () => { cancel(); } };
};
