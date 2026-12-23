import { z } from 'zod';
import { sourceOfConversion } from '../cad/conversion.ts';
import type { Conversion } from '../cad/conversion.ts';
import { readDxf } from '../cad/dxf/read.ts';
import { findingsOf } from '../cad/edits/session.ts';
import type { Findings } from '../cad/edits/session.ts';
import { flatten } from '../cad/flatten.ts';
import { CadError } from '../cad/issues.ts';
import type { CadErrorCode } from '../cad/issues.ts';
import { loadProfile } from '../cad/profile/load.ts';
import { recognize } from '../cad/recognize/recognize.ts';
import type { Stage } from '../cad/recognize/recognize.ts';
import { underlayOf } from '../cad/underlay.ts';
import type { Underlay } from '../cad/underlay.ts';
import type { Point } from '../core/geometry.ts';

export interface DrawingJob {
  readonly file: Blob;
  /** Content of a profile file. */
  readonly profile: unknown;
  readonly conversion?: Conversion;
  /** Origin of the plan that this drawing revises. */
  readonly originM?: Point;
}
export interface DrawingResult {
  readonly findings: Findings;
  readonly underlay: Underlay;
}
export interface Progress {
  readonly stage: 'read' | 'expand' | Stage | 'underlay';
  /** From 0 to 1, where it is known. */
  readonly part?: number;
}
export type DrawingProblem = CadErrorCode | 'bad-profile' | 'unreadable' | 'failed';
export type DrawingAnswer =
  | { readonly type: 'progress'; readonly progress: Progress }
  | { readonly type: 'done'; readonly result: DrawingResult }
  | { readonly type: 'error'; readonly problem: DrawingProblem; readonly detail: string };

const hex = (buffer: ArrayBuffer): string => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

async function* chunksOf(file: Blob): AsyncGenerator<Uint8Array> {
  const reader = file.stream().getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) yield next.value;
}

/** Reads a DXF file and recognises it. Runs in a worker, because a real drawing takes half a minute. */
export const readDrawing = async ({ file, profile: rules, conversion, originM }: DrawingJob, onProgress: (progress: Progress) => void): Promise<DrawingResult> => {
  const profile = loadProfile(rules);
  onProgress({ stage: 'read', part: 0 });
  const sha256 = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  let shown = 0;
  const drawing = await readDxf(chunksOf(file), {
    onProgress: (bytes) => {
      const part = Math.floor((bytes / file.size) * 50) / 50;
      if (part > shown) onProgress({ stage: 'read', part: shown = part });
    },
  });
  onProgress({ stage: 'expand' });
  const flat = flatten(drawing);
  const recognition = recognize(drawing, {
    profile, ...(originM ? { originM } : {}),
    source: conversion ? sourceOfConversion(conversion, profile.id) : { format: 'dxf', version: drawing.version ?? 'unknown', sha256, profileId: profile.id },
    onStage: (stage) => { onProgress({ stage }); },
  }, flat);
  onProgress({ stage: 'underlay' });
  return { findings: findingsOf(recognition, rules), underlay: underlayOf(recognition.source) };
};

/** Problems in a form that crosses the border of the worker. */
export const problemOf = (error: unknown): Extract<DrawingAnswer, { type: 'error' }> => {
  const detail = error instanceof z.ZodError ? z.prettifyError(error).slice(0, 500) : error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : '';
  const problem = error instanceof CadError ? error.code : error instanceof z.ZodError ? 'bad-profile' : name === 'NotReadableError' || name === 'NotFoundError' ? 'unreadable' : 'failed';
  return { type: 'error', problem, detail };
};
