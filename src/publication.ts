import { z } from 'zod';
import { digest, secret } from './access.js';
import { Problem, type Service } from './model.js';
import { previewSchema } from './link-preview.js';
import { accessTag, changeAccess, changePassword, newAccess } from './shares.js';
import { draftSchema, revision } from './validate.js';

const target = z.strictObject({
  expected: revision,
  expectedShareId: z.string().uuid(),
  expectedTag: accessTag,
});
const snapshot = draftSchema
  .pick({ title: true, kind: true, entry: true, files: true })
  .extend({ sourceRev: revision, preview: previewSchema });
const publish = snapshot.extend({ expected: z.literal(0), ...newAccess });
const write = z.union([publish, snapshot.extend(target.shape)]);

export async function routePublication(store: Service, key: string, method: string, input: unknown) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Problem(400, 'Invalid publication key');
  if (method === 'GET') return await store.publication(key);
  if (method === 'DELETE') {
    await store.unpublish(key, target.parse(input));
    return { ok: true };
  }
  if (method === 'PATCH') {
    const command = target.extend(changeAccess).parse(input);
    const current = await store.publication(key);
    if (!current || current.shareId !== command.expectedShareId || current.rev !== command.expected)
      throw new Problem(409, 'The publication changed. Refresh it before editing access.');
    const hash = await changePassword(command.password);
    const {
      protected: locked,
      expiresAt,
      accessTag,
    } = await store.protect(
      current.artifactId,
      current.shareId,
      command.expectedTag,
      hash,
      command.expiresAt,
    );
    return { ...current, protected: locked, expiresAt, accessTag };
  }
  if (method !== 'PUT') throw new Problem(405, 'Expected GET, PUT, PATCH or DELETE');
  const command = write.parse(input);
  if ('expectedShareId' in command) return await store.publish(key, command);
  const token = secret();
  const { password, expiresAt, ...draft } = command;
  const created = await store.publish(key, {
    ...draft,
    tokenHash: digest(token),
    passwordHash: (await changePassword(password)) ?? null,
    expiresAt: expiresAt ?? null,
  });
  return { ...created, token };
}
