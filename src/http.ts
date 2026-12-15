import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { z } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Problem, type Library } from './model.js';
import { digest, equal, passwordHash, secret, Sessions } from './access.js';
import { draftSchema, noteSchema, patchSchema, querySchema, revision } from './validate.js';
import { unpack, MAX_BUNDLE_BYTES } from './import.js';
import { bundle } from './export.js';
import { routePublication } from './publication.js';
import { tools } from './tools.js';
import { frame, framePolicy } from './frame.js';

export interface Config {
  origin: string;
  owner: string;
  agents: Record<string, string>;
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
  '.txt': 'text/plain',
};
async function ui(res: ServerResponse, path: string) {
  const page = /^\/(?:s|a\/[\w-]+)?$/.test(path);
  if (!page && !/^\/(?:assets\/[\w.-]+|licenses\.txt|mark\.svg)$/.test(path)) throw notFound();
  const file = page ? '/index.html' : path;
  const type = mime[extname(file)];
  if (!type) throw notFound();
  const data = await readFile(new URL('./web' + file, import.meta.url)).catch(() => {
    throw notFound();
  });
  res.setHeader('Content-Type', type);
  if (!page && file.startsWith('/assets/'))
    res.setHeader('Cache-Control', 'public,max-age=31536000,immutable');
  res.end(data);
}

function headers(res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
}

const listQuery = querySchema.extend({
  favorite: z.stringbool().optional(),
  archived: z.stringbool().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const shareSchema = z.strictObject({
  rev: revision,
  password: z.string().min(8).max(256).optional(),
  expiresAt: z.iso.datetime({ offset: true }).nullish(),
});
const viewSchema = z.strictObject({
  token: z.string().min(1).max(128),
  password: z.string().max(256).optional(),
});

export function application(store: Library, config: Config) {
  const url = new URL(config.origin);
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== config.origin)
    throw Error('Use an absolute UTS_ORIGIN without a path or trailing slash');
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw Error('External UTS_ORIGIN must use HTTPS');
  const entries = Object.entries(config.agents);
  const keys = [config.owner, ...Object.values(config.agents)];
  if (
    keys.some((v) => typeof v !== 'string' || !/^[!-~]{32,256}$/.test(v)) ||
    new Set(keys).size !== keys.length ||
    entries.some(([name]) => !name.trim() || name.length > 80 || name.toLowerCase() === 'owner')
  )
    throw Error('Use unique random credentials of at least 32 characters and distinct agent names');
  const sessions = new Sessions(url.protocol === 'https:');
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
        const agent = entries.find(([, key]) => equal(req.headers.authorization ?? '', 'Bearer ' + key))?.[0];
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
      if (!path.startsWith('/api/')) {
        if (method !== 'GET') throw notFound();
        return await ui(res, path);
      }
      if (local) {
        if (method === 'GET' && path === '/api/session') return json({ authenticated: true, desktop: true });
        if (method !== 'GET' && req.headers.origin !== origin)
          throw new Problem(403, 'Missing desktop origin');
        if (path === '/api/desktop' || path.startsWith('/api/desktop/'))
          return json(await local(path, method ?? '', method === 'GET' ? null : await body(req, 4096)));
        if (!path.startsWith('/api/artifacts') && path !== '/api/import') throw notFound();
      }
      const cookie = req.headers.cookie;
      if (method === 'GET' && path === '/api/session')
        return json({ authenticated: sessions.active(cookie) });
      if (method === 'POST' && path === '/api/login') {
        const { token } = z.strictObject({ token: z.string().max(256) }).parse(await body(req, 4096));
        sessions.checkOwner(req.socket.remoteAddress ?? 'unknown', config.owner, token);
        res.setHeader('Set-Cookie', sessions.issue(cookie));
        return json({ ok: true });
      }
      if (method === 'POST' && path === '/api/view') {
        const input = viewSchema.parse(await body(req, 4096));
        const hash = digest(input.token);
        let grant = store.grant(hash);
        if (grant.passwordHash) {
          if (!input.password) throw new Problem(401, 'Password required');
          sessions.attempt('view:' + hash);
          const supplied = await passwordHash(input.password, grant.passwordHash.split('.')[0]);
          grant = store.grant(hash);
          if (!equal(supplied, grant.passwordHash ?? '')) throw new Problem(401, 'Incorrect password');
        }
        const a = store.get(grant.artifactId, grant.rev);
        return json({
          ...a,
          id: grant.id,
          space: '',
          sources: [],
          summary: '',
          author: '',
          favorite: false,
          archived: false,
        });
      }
      if (!local && !sessions.active(cookie)) throw new Problem(401, 'Sign in required');
      const publication = path.match(/^\/api\/publications\/([a-f0-9]{64})$/);
      if (!local && publication) {
        const input = method === 'GET' ? null : await body(req);
        return json(routePublication(store, publication[1], method ?? '', input));
      }
      if (method === 'POST' && path === '/api/logout') {
        await body(req);
        res.setHeader('Set-Cookie', sessions.logout(cookie));
        return json({ ok: true });
      }
      if (method === 'POST' && path === '/api/import') {
        if (req.headers['content-type'] !== 'application/zip')
          throw new Problem(415, 'Expected a ZIP archive');
        return json(store.create(unpack(await bytes(req, MAX_BUNDLE_BYTES)), 'owner'), 201);
      }
      if (path === '/api/artifacts') {
        if (method === 'GET') return json(store.list(listQuery.parse(Object.fromEntries(searchParams))));
        if (method === 'POST') return json(store.create(draftSchema.parse(await body(req)), 'owner'), 201);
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
      if (!action && method === 'GET') return json(store.get(id, readRev()));
      if (!action && method === 'PATCH') {
        const { baseRev, ...patch } = patchSchema.extend({ baseRev: revision }).parse(await body(req));
        return json(store.update(id, baseRev, patch, 'owner'));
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
        return json(store.checkpoint(id, rev, label, expected));
      }
      if (item && !['shares', 'comments'].includes(action)) throw notFound();
      if (action === 'head' && method === 'GET') return json({ rev: store.head(id) });
      if (action === 'export' && method === 'GET') {
        const a = store.get(id, readRev());
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="artifact-' + a.id + '-r' + a.rev + '.zip"',
        );
        return res.end(bundle(a));
      }
      if (action === 'history' && method === 'GET') return json(store.history(id));
      if (action === 'restore' && method === 'POST') {
        const { baseRev, rev } = z.strictObject({ baseRev: revision, rev: revision }).parse(await body(req));
        return json(store.restore(id, baseRev, rev, 'owner'));
      }
      if (action === 'comments') {
        if (!item && method === 'GET') return json(store.comments(id));
        if (!item && method === 'POST') {
          const { rev, ...note } = noteSchema.extend({ rev: revision.optional() }).parse(await body(req));
          return json(store.comment(id, note, 'owner', rev), 201);
        }
        if (item && method === 'PATCH')
          return json(
            store.resolve(
              id,
              item,
              z.strictObject({ resolved: z.boolean() }).parse(await body(req)).resolved,
            ),
          );
      }
      if (action === 'shares' && !local) {
        if (!item && method === 'GET') return json(store.shares(id));
        if (!item && method === 'POST') {
          const { rev, password, expiresAt } = shareSchema.parse(await body(req));
          const token = secret();
          const hash = password ? await passwordHash(password) : null;
          return json({ ...store.share(id, rev, digest(token), hash, expiresAt ?? null), token }, 201);
        }
        if (item && method === 'PATCH')
          return json(store.repin(id, item, z.strictObject({ rev: revision }).parse(await body(req)).rev));
        if (item && method === 'DELETE') {
          await body(req);
          store.revoke(id, item);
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
