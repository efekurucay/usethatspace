import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { digest } from './access.js';
import { type Library, Problem } from './model.js';
import { reportSchema, slots } from './responses.js';
import { responseCommand } from './response-routes.js';
import { revision } from './validate.js';
import { previewSchema } from './link-preview.js';
import { accessTag, changeAccess, checkExpiration, newAccess } from './shares.js';

const server = z
  .string()
  .trim()
  .max(512)
  .transform((address, ctx) => {
    let url: URL | undefined;
    try {
      url = new URL(address);
    } catch {
      // Return a field error without echoing an address containing credentials.
    }
    if (
      !url ||
      !/^https?:\/\/[^/\\?#\s@]+\/?$/i.test(address) ||
      (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '[::1]', '127.0.0.1'].includes(url.hostname)))
    ) {
      ctx.addIssue({ code: 'custom', message: 'Enter an HTTPS server origin, or use HTTP on loopback.' });
      return z.NEVER;
    }
    return url.origin;
  });
const profile = z.strictObject({ origin: server });
const action = profile.extend({ id: z.string().uuid() });
const badge = action.extend({ sourceRev: revision, expiresAt: z.iso.datetime({ offset: true }).nullable() });
const settings = z.strictObject({
  started: z.boolean(),
  servers: z.array(server).max(32),
  publications: z.array(badge).optional(),
});
export type PublicationBadge = z.infer<typeof badge>;
const guard = { expected: revision, expectedShareId: z.string().uuid(), expectedTag: accessTag };
const transfer = z.union([
  action.extend({ action: z.literal('inspect') }),
  action.extend({
    action: z.literal('responses'),
    expectedShareId: z.string().uuid(),
    ...responseCommand.shape,
  }),
  action.extend({ action: z.literal('revoke'), ...guard }),
  action.extend({ action: z.literal('protect'), ...guard, ...changeAccess }),
  action.extend({
    action: z.literal('publish'),
    sourceRev: revision,
    preview: previewSchema,
    expected: z.literal(0),
    ...newAccess,
  }),
  action.extend({ action: z.literal('publish'), sourceRev: revision, preview: previewSchema, ...guard }),
]);

const published = z.strictObject({
  artifactId: z.string().uuid(),
  shareId: z.string().uuid(),
  protected: z.boolean(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  accessTag,
  rev: revision,
  sourceRev: revision,
});
const signedOut = () => new Problem(403, 'Open this server and sign in before publishing.');
const unavailable = () =>
  new Problem(502, 'Could not verify the server response. Check the publication before trying again.');

async function responseBody(response: Response, limit = 8192) {
  if (!response.body) throw unavailable();
  const reader = response.body.getReader();
  let count = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > limit) throw unavailable();
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
}

export interface DesktopHost {
  mcp: { command: string; args: string[]; env?: Record<string, string> };
  serversChanged?(origins: string[]): void;
  keychain?: {
    has(origin: string): boolean;
    remember(origin: string, token: string): Promise<void>;
    forget(origin: string): void;
  };
  open(origin: string): Promise<void>;
  forget(origin: string): void;
  cookie(origin: string): Promise<string | undefined>;
}

// Only the main process can read saved credentials and server sessions.
export function desktopRoutes(store: Library, directory: string, host: DesktopHost) {
  const file = join(directory, 'workspaces.json');
  let state: z.infer<typeof settings> = existsSync(file)
    ? settings.parse(JSON.parse(readFileSync(file, 'utf8')))
    : { started: false, servers: [] as string[] };
  host.serversChanged?.(state.servers);
  function config() {
    const { keychain } = host;
    const remembered = keychain && state.servers.filter((origin) => keychain.has(origin));
    return { ...state, mcp: host.mcp, dataDir: directory, remembered };
  }
  function save(next: typeof state) {
    const tmp = file + '.' + randomUUID();
    writeFileSync(tmp, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, file);
    if (state.servers !== next.servers) host.serversChanged?.(next.servers);
    state = next;
    return config();
  }
  function requireSaved(origin: string) {
    if (!state.servers.includes(origin)) throw new Problem(404, 'Select a saved server.');
  }
  function record(origin: string, id: string, publication: z.infer<typeof published> | null, url?: string) {
    const cached = state.publications ?? [];
    const publications = cached.filter((p) => p.origin !== origin || p.id !== id);
    if (publication) {
      const { sourceRev, expiresAt } = publication;
      publications.push({ origin, id, sourceRev, expiresAt });
    }
    // A failed local cache write must never swallow the only copy of a new link.
    if (state.servers.includes(origin) && JSON.stringify(cached) !== JSON.stringify(publications)) {
      try {
        save({ ...state, publications });
      } catch {
        return { publication, url, cacheError: true };
      }
    }
    return { publication, ...(url ? { url } : {}) };
  }
  async function publish(input: unknown) {
    const command = transfer.parse(input);
    const { origin, id, action, ...options } = command;
    if ('expiresAt' in command) checkExpiration(command.expiresAt ?? null);
    requireSaved(origin);
    const cookie = await host.cookie(origin);
    requireSaved(origin);
    if (!cookie) throw signedOut();
    const key = digest(origin + '\n' + id);
    let payload: unknown = action === 'inspect' ? undefined : options;
    if (action === 'publish') {
      const { title, kind, entry, files } = store.get(id, command.sourceRev);
      payload = { title, kind, entry, files, ...options };
    }
    try {
      const response = await fetch(
        origin + '/api/publications/' + key + (action === 'responses' ? '/responses' : ''),
        {
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
          method: { responses: 'POST', inspect: 'GET', revoke: 'DELETE', protect: 'PATCH', publish: 'PUT' }[
            action
          ],
          headers: { cookie, origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) throw signedOut();
        if (response.status === 400)
          throw new Problem(
            400,
            'The server rejected these settings. Check the expiration and server version.',
          );
        if (response.status === 409)
          throw new Problem(409, 'Publication changed. Check the server again before updating.');
        if (response.status === 404)
          throw new Problem(404, 'Publication unavailable. Check the server address and version.');
        if (response.status === 413) throw new Problem(413, 'This revision exceeds the server upload limit.');
        throw unavailable();
      }
      if (action === 'responses') {
        const report = reportSchema.parse(await responseBody(response, 65536));
        const length = report.form ? slots(report.form).length : 0;
        if (
          command.rev !== report.rev ||
          report.results.counts.length !== length ||
          report.results.best.length !== (report.form?.type === 'availability' ? length : 0)
        )
          throw unavailable();
        return report;
      }
      const result = await responseBody(response);
      if (action === 'revoke') {
        z.strictObject({ ok: z.literal(true) }).parse(result);
        return record(origin, id, null);
      }
      if (action === 'publish' && command.expected === 0) {
        const { token, ...publication } = published
          .extend({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
          .parse(result);
        return record(
          origin,
          id,
          publication,
          origin +
            (response.headers.has('X-Space-Link-Preview') ? '/s/' + publication.shareId : '/s') +
            '#' +
            token,
        );
      }
      return record(origin, id, (action === 'inspect' ? published.nullable() : published).parse(result));
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw unavailable();
    }
  }
  return async (path: string, method: string, input: unknown): Promise<unknown> => {
    if (path === '/api/desktop' && method === 'GET') return config();
    if (path === '/api/desktop/start' && method === 'POST') return save({ ...state, started: true });
    if (path === '/api/desktop/sign-in' && host.keychain && (method === 'POST' || method === 'DELETE')) {
      const { origin } = profile.strip().parse(input);
      requireSaved(origin);
      if (!origin.startsWith('https:')) throw new Problem(400, 'Remember sign-in requires HTTPS.');
      if (method === 'POST') {
        const { token } = profile.extend({ token: z.string().regex(/^[!-~]{32,256}$/) }).parse(input);
        await host.keychain.remember(origin, token);
      } else host.keychain.forget(origin);
      return config();
    }
    if (path === '/api/desktop/servers') {
      const { origin } = profile.parse(input);
      if (method === 'POST') {
        if (state.servers.includes(origin)) return config();
        if (state.servers.length >= 32) throw new Problem(400, 'Remove a server to add another.');
        return save({ ...state, servers: [...state.servers, origin] });
      }
      if (method === 'DELETE') {
        requireSaved(origin);
        host.forget(origin);
        host.keychain?.forget(origin);
        return save({
          ...state,
          servers: state.servers.filter((address) => address !== origin),
          publications: state.publications?.filter((p) => p.origin !== origin),
        });
      }
    }
    if (path === '/api/desktop/open' && method === 'POST') {
      const { origin } = profile.parse(input);
      requireSaved(origin);
      await host.open(origin);
      return { ok: true };
    }
    if (path === '/api/desktop/publication' && method === 'POST') return publish(input);
    throw new Problem(404, 'Unknown desktop operation');
  };
}
