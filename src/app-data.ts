import { z } from 'zod';
import { Problem } from './model.js';
import { revision } from './validate.js';

export const dataLimit = 256 * 1024;
export const dataWrite = z.strictObject({
  rev: revision,
  expected: z.number().int().nonnegative(),
  value: z.unknown(),
});

export interface AppData {
  version: number;
  value: unknown;
}

export function encodeData(value: unknown) {
  let body: string | undefined;
  try {
    body = JSON.stringify(value);
  } catch {
    throw new Problem(400, 'Expected JSON app data');
  }
  if (body === undefined) throw new Problem(400, 'Expected JSON app data');
  if (Buffer.byteLength(body) > dataLimit) throw new Problem(413, 'App data exceeds 256 KiB');
  return body;
}

export function dataConflict() {
  return new Problem(409, 'The app or its data changed. Read the latest version before saving.');
}

export function asData(row?: Record<string, unknown>): AppData {
  return {
    version: Number(row?.version ?? 0),
    value: row?.body == null ? null : JSON.parse(String(row.body)),
  };
}
