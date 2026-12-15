import { z } from 'zod';
import { digest, secret } from './access.js';
import { Problem, type Library } from './model.js';
import { draftSchema, revision } from './validate.js';

const target = z.strictObject({ expected: revision, expectedShareId: z.string().uuid() });
const snapshot = draftSchema
  .pick({ title: true, kind: true, entry: true, files: true })
  .extend({ sourceRev: revision });
const publish = snapshot.extend({ expected: z.literal(0) });
const write = z.union([publish, snapshot.extend(target.shape)]);

export function routePublication(store: Library, key: string, method: string, input: unknown): unknown {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Problem(400, 'Invalid publication key');
  if (method === 'GET') return store.publication(key);
  if (method === 'DELETE') {
    store.unpublish(key, target.parse(input));
    return { ok: true };
  }
  if (method !== 'PUT') throw new Problem(405, 'Expected GET, PUT or DELETE');
  const command = write.parse(input);
  if ('expectedShareId' in command) return store.publish(key, command);
  const token = secret();
  const created = store.publish(key, { ...command, tokenHash: digest(token) });
  return { ...created, token };
}
