import { z } from 'zod';
import { responseForm } from './responses.js';
import { kinds, Problem, type Draft } from './model.js';

export const revision = z.number().int().positive();
const validUnicode = (value: string) => Buffer.from(value).toString() === value;
const title = z.string().trim().min(1).max(160);
const space = z.string().trim().min(1).max(80);
const text = z
  .string()
  .max(10 * 1024 * 1024)
  .refine(validUnicode);
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export const filename = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (value) =>
      !/[\\:*?"<>|\x00-\x1f\x7f]/u.test(value) &&
      value
        .split('/')
        .every(
          (part) =>
            validUnicode(part) &&
            Buffer.byteLength(part) <= 255 &&
            part.length > 0 &&
            !part.startsWith('.') &&
            part.trim() === part &&
            !part.endsWith('.') &&
            !reserved.test(part) &&
            !['__proto__', 'prototype', 'constructor'].includes(part),
        ),
    'Expected a safe relative file path',
  );
export const draftSchema = z.strictObject({
  title,
  space,
  kind: z.enum(kinds),
  summary: z.string().max(1200),
  sources: z.array(z.string().max(512)).max(32),
  entry: filename,
  files: z.record(filename, text),
});
export const patchSchema = draftSchema
  .omit({ kind: true, files: true })
  .extend({
    files: z.record(filename, text.nullable()),
    favorite: z.boolean(),
    archived: z.boolean(),
  })
  .partial();
export const noteSchema = z.strictObject({
  text: z.string().trim().min(1).max(4000),
  anchor: z.string().max(256).default(''),
  agent: z.string().max(80).default(''),
  parentId: z.string().min(1).max(128).nullable().default(null),
});
export const querySchema = z.strictObject({
  q: z.string().max(240).optional(),
  space: space.optional(),
  kind: z.enum(kinds).optional(),
  favorite: z.boolean().optional(),
  archived: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).optional(),
});
export function validateDraft(input: Draft): void {
  const result = draftSchema.strip().safeParse(input);
  if (!result.success) throw new Problem(400, 'Invalid artifact metadata or file path');
  const { files, entry } = result.data;
  if (!Object.hasOwn(files, entry)) throw new Problem(400, 'Entry file is missing');
  if (input.kind === 'poll' || input.kind === 'availability') responseForm(input);
  for (const body of Object.values(files)) {
    const header = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(body);
    if (header) {
      const data = body.slice(header[0].length);
      if (
        header[0] !== 'data:' + header[1] + ';base64,' ||
        header[1].length > 255 ||
        Buffer.from(data, 'base64').toString('base64') !== data
      )
        throw new Problem(400, 'Invalid binary data URL');
    }
  }
  const names = Object.keys(files);
  if (names.length > 100) throw new Problem(400, 'At most 100 files per artifact');
  const paths = new Set(names.map((name) => name.normalize('NFC').toLowerCase()));
  if (
    names.length !== paths.size ||
    [...paths].some((name) => {
      const parts = name.split('/');
      return parts.some((_, i) => i > 0 && paths.has(parts.slice(0, i).join('/')));
    })
  )
    throw new Problem(400, 'Conflicting file paths');
  if (Object.values(files).reduce((total, value) => total + Buffer.byteLength(value), 0) > 10 * 1024 * 1024)
    throw new Problem(413, 'Artifact exceeds 10 MiB');
}
