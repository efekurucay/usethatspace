import { dataLimit, dataWrite } from './app-data.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { z } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Problem, type Service, type Awaitable } from './model.js';
import { digest, equal, passwordHash, secret, Sessions } from './access.js';
import { draftSchema, noteSchema, patchSchema, querySchema, revision } from './validate.js';
import { unpack, MAX_BUNDLE_BYTES } from './import.js';
import { bundle } from './export.js';
import { hasForm } from './responses.js';
import {
  manageResponses,
  managePublicationResponses,
  participate,
  responseProof,
} from './response-routes.js';
import { routePublication } from './publication.js';
import { previewSchema, previewHead } from './link-preview.js';
import { accessTag, changeAccess, changePassword, newAccess } from './shares.js';
import { tools } from './tools.js';
import { frame, framePolicy } from './frame.js';

export interface Config {
  origin: string;
  owner: string;
  agents: Record<string, string>;
  reviewers?: string;
  sessions?: Awaitable<Sessions>;
  asset?: (file: string) => Promise<Buffer>;
  desktop?: (path: string, method: string, input: unknown) => Promise<unknown>;
}

async function bytes(req: IncomingMessage, capacity: number) {
  let count = 0;
  const chunks: Buffer[] = [];
  if (Number(req.headers['content-length']) > capacity) throw new Problem(413, 'Request too large');
  for await (const chunk of req) {
    count += chunk.length;
    if (count > capacity) throw new Problem(413, 'Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function body(req: IncomingMessage, capacity = 16 * 1024 * 1024) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw new Problem(415, 'Expected JSON');
  const buffer = await bytes(req, capacity);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)) as unknown;
  } catch {
    throw new Problem(400, 'Malformed JSON');
  }
}
const notFound = () => new Problem(404, 'Not found');
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain',
};
async function ui(res: ServerResponse, path: string, asset?: Config['asset'], head?: string) {
  const page = /^\/(?:s|a\/[\w-]+)?$/.test(path);
  if (!page && !/^\/(?:assets\/[\w.-]+|licenses\.txt|mark\.svg|social\.jpg)$/.test(path)) throw notFound();
  const file = page ? '/index.html' : path;
  const type = mime[extname(file)];
  if (!type) throw notFound();
  const data = asset
    ? await asset(file)
    : await readFile(new URL('./web' + file, import.meta.url)).catch(() => {
        throw notFound();
      });
  res.setHeader('Content-Type', type);
  if (!page && file.startsWith('/assets/'))
    res.setHeader('Cache-Control', 'public,max-age=31536000,immutable');
  res.end(head ? data.toString().replace('<title>Use That Space</title>', () => head) : data);
}

function headers(res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; frame-src 'self'; worker-src 'self'; connect-src 'self' https:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
}

const listQuery = querySchema.extend({
  favorite: z.stringbool().optional(),
  archived: z.stringbool().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const shareSchema = z.strictObject({ rev: revision, preview: previewSchema, ...newAccess });
const editShare = z.union([
  z.strictObject({ rev: revision, preview: previewSchema, expectedTag: accessTag }),
  z.strictObject(changeAccess),
]);
const viewSchema = z.strictObject({
  token: z.string().min(1).max(128),
  shareId: z.string().uuid().optional(),
  password: z.string().max(256).optional(),
});

function reviewKeys(input?: string) {
  if (!input) return [];
  try {
    return z
      .array(z.strictObject({ space: draftSchema.shape.space, token: z.string() }))
      .parse(JSON.parse(input));
  } catch {
    throw Error('Invalid UTS_REVIEWERS. Expected an array of space and token pairs.');
  }
}

export function application(store: Service, config: Config) {
  const url = new URL(config.origin);
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== config.origin)
    throw Error('Use an absolute UTS_ORIGIN without a path or trailing slash');
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw Error('External UTS_ORIGIN must use HTTPS');
  const entries = Object.entries(config.agents);
  const reviewers = reviewKeys(config.reviewers);
  const keys = [config.owner, ...Object.values(config.agents), ...reviewers.map((r) => r.token)];
  if (
    keys.some((v) => typeof v !== 'string' || !/^[!-~]{32,256}$/.test(v)) ||
    new Set(keys).size !== keys.length ||
    entries.some(([name]) => !name.trim() || name.length > 80 || name.toLowerCase() === 'owner')
  )
    throw Error('Use unique random credentials of at least 32 characters and distinct agent names');
  const sessions = config.sessions ?? new Sessions(url.protocol === 'https:');
  return createServer({ requestTimeout: 30000, headersTimeout: 15000 }, async (req, res) => {
    headers(res);
    const json = (value: unknown, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    try {
      const method = req.method;
      const { pathname: path, searchParams } = new URL(req.url ?? '/', url);
      const local = config.desktop;
      const host = local ? '127.0.0.1:' + req.socket.localPort : url.host;
      const origin = local ? 'http://' + host : url.origin;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
        throw new Problem(403, 'Unexpected host or origin');
      if (method === 'GET' && path === '/healthz') return json({ ok: true });
      if (local && !equal(req.headers.authorization ?? '', 'Bearer ' + config.owner))
        throw new Problem(401, 'Desktop session required');
      if (path === '/mcp') {
        if (local) throw notFound();
        const matches = (key: string) => equal(req.headers.authorization ?? '', 'Bearer ' + key);
        const agent = entries.find(([, key]) => matches(key))?.[0] ?? reviewers.find((r) => matches(r.token));
        if (!agent) throw new Problem(401, 'Invalid agent credential');
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          throw new Problem(405, 'Only POST is supported');
        }
        const payload = await body(req);
        const server = tools(store, agent, config.origin);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        res.once('close', () => {
          void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, payload);
        return;
      }
      if (method === 'GET' && path === '/frame') {
        res.setHeader('Content-Security-Policy', framePolicy);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(frame);
      }
      if (!local && (method === 'GET' || method === 'HEAD')) {
        const link = /^\/s\/([a-f0-9-]{36})(\/cover\.jpg)?$/.exec(path);
        if (link || path === '/s') {
          const preview = link ? await store.preview(link[1], !!link[2]) : null;
          if (link?.[2]) {
            if (!preview) throw notFound();
            res.setHeader('Content-Type', 'image/jpeg');
            return res.end(Buffer.from(preview.image, 'base64'));
          }
          return await ui(res, '/s', config.asset, previewHead(origin, path, preview));
        }
        if (path === '/social.jpg') return await ui(res, path, config.asset);
      }
      if (!path.startsWith('/api/')) {
        if (method !== 'GET') throw notFound();
        return await ui(res, path, config.asset);
      }
      if (local) {
        if (method === 'GET' && path === '/api/session') return json({ authenticated: true, desktop: true });
        if (method !== 'GET' && req.headers.origin !== origin)
          throw new Problem(403, 'Missing desktop origin');
        if (path === '/api/desktop' || path.startsWith('/api/desktop/'))
          return json(
            await local(
              path,
              method ?? '',
              method === 'GET'
                ? null
                : await body(req, path === '/api/desktop/publication' ? 540 * 1024 : 4096),
            ),
          );
        if (!path.startsWith('/api/artifacts') && path !== '/api/import') throw notFound();
      }
      const cookie = req.headers.cookie;
      if (method === 'GET' && path === '/api/session')
        return json({ authenticated: await sessions.active(cookie) });
      if (method === 'POST' && path === '/api/login') {
        const { token } = z.strictObject({ token: z.string().max(256) }).parse(await body(req, 4096));
        await sessions.checkOwner(
          String(
            config.sessions
              ? (req.headers['cf-connecting-ip'] ?? 'unknown')
              : (req.socket.remoteAddress ?? 'unknown'),
          ),
          config.owner,
          token,
        );
        res.setHeader('Set-Cookie', await sessions.issue(cookie));
        return json({ ok: true });
      }
      if (!local && path === '/api/responses' && (method === 'POST' || method === 'PUT')) {
        return json(
          await participate(
            store,
            config.owner,
            method === 'PUT',
            await body(req, 12288),
            async (id, participant) => {
              await sessions.attempt('responses:' + id, 600);
              await sessions.attempt('participant:' + participant);
            },
          ),
        );
      }
      if (method === 'POST' && path === '/api/view') {
        const input = viewSchema.parse(await body(req, 4096));
        const hash = digest(input.token);
        let grant = await store.grant(hash);
        if (input.shareId && input.shareId !== grant.id) throw notFound();
        if (grant.passwordHash) {
          if (!input.password) throw new Problem(401, 'Password required');
          const until = await sessions.attempt('view:' + hash);
          const supplied = await passwordHash(input.password, grant.passwordHash.split('.')[0]);
          grant = await store.grant(hash);
          if (!equal(supplied, grant.passwordHash ?? '')) throw new Problem(401, 'Incorrect password');
          // A valid participant must not exhaust the shared password guess budget.
          await sessions.verified('view:' + hash, until);
        }
        const a = await store.get(grant.artifactId, grant.rev);
        const responding =
          hasForm(a) && (await store.responseState(a.id, grant.id, grant.rev, '')).version > 0;
        // A remote file read can overlap a revoke or a change to the reviewed link.
        if ((await store.grant(hash)).accessTag !== grant.accessTag) throw notFound();
        return json({
          ...a,
          id: grant.id,
          ...(responding ? { responseProof: responseProof(config.owner, grant) } : {}),
          space: '',
          sources: [],
          summary: '',
          author: '',
          favorite: false,
          archived: false,
        });
      }
      if (!local && !(await sessions.active(cookie))) throw new Problem(401, 'Sign in required');
      const remote = path.match(/^\/api\/publications\/([a-f0-9]{64})\/responses$/);
      if (!local && remote && method === 'POST')
        return json(await managePublicationResponses(store, remote[1], await body(req, 4096)));
      const publication = path.match(/^\/api\/publications\/([a-f0-9]{64})$/);
      if (!local && publication) {
        const input = method === 'GET' ? null : await body(req);
        res.setHeader('X-Space-Link-Preview', '1');
        return json(await routePublication(store, publication[1], method ?? '', input));
      }
      if (method === 'POST' && path === '/api/logout') {
        await body(req);
        res.setHeader('Set-Cookie', await sessions.logout(cookie));
        return json({ ok: true });
      }
      if (method === 'POST' && path === '/api/import') {
        if (req.headers['content-type'] !== 'application/zip')
          throw new Problem(415, 'Expected a ZIP archive');
        return json(await store.create(unpack(await bytes(req, MAX_BUNDLE_BYTES)), 'owner'), 201);
      }
      if (path === '/api/artifacts') {
        if (method === 'GET')
          return json(await store.list(listQuery.parse(Object.fromEntries(searchParams)), !local));
        if (method === 'POST')
          return json(await store.create(draftSchema.parse(await body(req)), 'owner'), 201);
      }
      const match = path.match(/^\/api\/artifacts\/([\w-]+)(?:\/([a-z]+)(?:\/([\w-]+))?)?$/);
      if (!match) throw notFound();
      const [, id, action, item] = match;
      const readRev = () =>
        z.coerce
          .number()
          .int()
          .positive()
          .optional()
          .parse(searchParams.get('rev') ?? undefined);
      if (!action && method === 'GET') return json(await store.get(id, readRev()));
      if (!action && method === 'PATCH') {
        const { baseRev, ...patch } = patchSchema.extend({ baseRev: revision }).parse(await body(req));
        return json(await store.update(id, baseRev, patch, 'owner'));
      }
      if (action === 'checkpoints' && method === 'PUT' && item) {
        const rev = z
          .string()
          .regex(/^[1-9]\d*$/)
          .transform(Number)
          .pipe(revision)
          .parse(item);
        const name = z
          .string()
          .trim()
          .max(80)
          .regex(/^[^\x00-\x1f\x7f]*$/)
          .refine((s) => Buffer.from(s).toString() === s);
        const { label, expected } = z
          .strictObject({ label: name, expected: name })
          .parse(await body(req, 4096));
        return json(await store.checkpoint(id, rev, label, expected));
      }
      if (!local && action === 'responses' && item && method === 'POST')
        return json(await manageResponses(store, id, item, await body(req, 4096)));
      if (item && !['shares', 'comments'].includes(action)) throw notFound();
      if (action === 'head' && method === 'GET') return json({ rev: await store.head(id) });
      if (action === 'state' && method === 'GET')
        return json(await store.readData(id, revision.parse(readRev())));
      if (action === 'state' && method === 'PUT') {
        const { rev, expected, value } = dataWrite.parse(await body(req, dataLimit + 1024));
        return json(await store.writeData(id, rev, expected, value));
      }
      if (action === 'export' && method === 'GET') {
        const a = await store.get(id, readRev());
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="artifact-' + a.id + '-r' + a.rev + '.zip"',
        );
        return res.end(bundle(a));
      }
      if (action === 'history' && method === 'GET') return json(await store.history(id));
      if (action === 'restore' && method === 'POST') {
        const { baseRev, rev } = z.strictObject({ baseRev: revision, rev: revision }).parse(await body(req));
        return json(await store.restore(id, baseRev, rev, 'owner'));
      }
      if (action === 'comments') {
        if (!item && method === 'GET') return json(await store.comments(id));
        if (!item && method === 'POST') {
          const { rev, ...note } = noteSchema.extend({ rev: revision.optional() }).parse(await body(req));
          return json(await store.comment(id, note, 'owner', rev), 201);
        }
        if (item && method === 'PATCH')
          return json(
            await store.resolve(
              id,
              item,
              z.strictObject({ resolved: z.boolean() }).parse(await body(req)).resolved,
            ),
          );
      }
      if (action === 'shares' && !local) {
        if (!item && method === 'GET') return json(await store.shares(id));
        if (!item && method === 'POST') {
          const { rev, password, expiresAt, preview } = shareSchema.parse(await body(req, 540 * 1024));
          const token = secret();
          const hash = password ? await passwordHash(password) : null;
          const share = await store.share(id, rev, digest(token), hash, expiresAt ?? null, preview);
          return json({ ...share, token }, 201);
        }
        if (item && method === 'PATCH') {
          const command = editShare.parse(await body(req, 540 * 1024));
          if ('rev' in command)
            return json(await store.repin(id, item, command.rev, command.expectedTag, command.preview));
          const hash = await changePassword(command.password);
          return json(await store.protect(id, item, command.expectedTag, hash, command.expiresAt));
        }
        if (item && method === 'DELETE') {
          const { expectedTag } = z.strictObject({ expectedTag: accessTag }).parse(await body(req, 4096));
          await store.revoke(id, item, expectedTag);
          return json({ ok: true });
        }
      }
      throw notFound();
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err instanceof Problem) return json({ error: err.message }, err.status);
      if (err instanceof z.ZodError) {
        const issue = err.issues[0];
        return json(
          { error: 'Invalid ' + String(issue.path[0] ?? 'request') + ': ' + issue.message.slice(0, 160) },
          400,
        );
      }
      console.error('Request failed:', err instanceof Error ? err.name : 'unknown');
      json({ error: 'Internal server error' }, 500);
    }
  });
}
