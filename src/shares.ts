import { z } from 'zod';
import { digest, passwordHash } from './access.js';
import { Problem, type Share } from './model.js';

const password = z.string().min(8).max(256);
const expiresAt = z.iso.datetime({ offset: true }).nullable();
export const accessTag = z.string().regex(/^[a-f0-9]{64}$/);
export const newAccess = { password: password.optional(), expiresAt: expiresAt.optional() };
export const changeAccess = { password: password.nullish(), expiresAt, expectedTag: accessTag };

export function checkExpiration(value: string | null) {
  if (value !== null && !(Date.parse(value) > Date.now()))
    throw new Problem(400, 'Expiration must be in the future');
}

// Omit to keep the current credential. Only an explicit null removes it.
export async function changePassword(value: string | null | undefined) {
  return typeof value === 'string' ? passwordHash(value) : value;
}

export function asShare(row: Record<string, unknown>): Share {
  const id = String(row.id);
  const rev = Number(row.rev);
  const expiresAt = row.expiresAt as string | null;
  return {
    id,
    rev,
    expiresAt,
    protected: row.passwordHash !== null,
    accessTag: digest(JSON.stringify([id, rev, row.passwordHash, expiresAt])),
  };
}
