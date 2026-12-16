import { handleAsNodeRequest } from 'cloudflare:node';
import { application } from '../src/http.js';
import { Problem } from '../src/model.js';
import { CloudStore } from './store.js';
import { CloudSessions } from './sessions.js';
import schema from './schema.sql?raw';

interface Bindings {
  DB: D1Database;
  FILES?: R2Bucket;
  ASSETS: Fetcher;
  UTS_ORIGIN: string;
  UTS_OWNER_TOKEN: string;
  UTS_AGENT_DEFAULT: string;
  UTS_REVIEWERS?: string;
}

const port = 8787;
let started = false;

async function prepareDatabase(db: D1Database) {
  const objects = await db
    .prepare(
      "SELECT name,type FROM sqlite_master WHERE type IN ('table','trigger') AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'",
    )
    .all<{ name: string; type: string }>();
  const names = new Map(objects.results.map((row) => [row.name, row.type]));
  // Keep the semicolon inside a trigger body. Each top-level statement is CREATE.
  const definitions = schema.trim().split(/;\s*(?=CREATE )/);
  if (names.size === 0) {
    await db.batch(definitions.map((s) => db.prepare(s)));
    return;
  }
  const responses = ['response_rounds', 'responses', 'close_response_round'];
  const additions = responses.every((name) => !names.has(name)) ? responses : [];
  if (!names.has('bundle_chunks')) additions.push('bundle_chunks');
  for (const name of ['link_previews', 'clear_link_preview']) {
    if (!names.has(name)) additions.push(name);
  }
  const pending: D1PreparedStatement[] = [];
  for (const ddl of definitions) {
    const definition = /(TABLE|TRIGGER) IF NOT EXISTS (\w+)/.exec(ddl);
    if (!definition) continue;
    const [, type, name] = definition;
    if (names.get(name) === type.toLowerCase()) continue;
    if (!additions.includes(name)) throw new Error('Incomplete schema');
    pending.push(db.prepare(ddl));
  }
  await db
    .prepare(
      'SELECT r.objectKey,s.id,s.artifactId,s.rev,s.passwordHash,s.expiresAt FROM revisions r, shares s LIMIT 0',
    )
    .all();
  if (
    !names.has('bundle_chunks') &&
    (await db.prepare("SELECT 1 FROM revisions WHERE objectKey LIKE 'd1/%' LIMIT 1").first())
  )
    throw new Error('Missing D1 file data');
  if (pending.length) await db.batch(pending);
}

export default {
  async fetch(request, env, ctx) {
    const origin = env.UTS_ORIGIN;
    if (new URL(request.url).origin !== origin) return new Response('Unexpected origin', { status: 403 });
    if (!started) {
      try {
        await prepareDatabase(env.DB);
      } catch {
        return new Response('Use a dedicated Space database and verify the schema.', { status: 503 });
      }
    }
    if (!started) {
      const owner = env.UTS_OWNER_TOKEN;
      const agents = Object.fromEntries(
        Object.entries(env)
          .filter(([name]) => name.startsWith('UTS_AGENT_'))
          .map(([name, value]) => [name.slice(10).toLowerCase(), value]),
      );
      const server = application(new CloudStore(env.DB, env.FILES), {
        origin,
        owner,
        agents,
        reviewers: env.UTS_REVIEWERS,
        sessions: new CloudSessions(env.DB, origin.startsWith('https:'), owner),
        async asset(file) {
          const response = await env.ASSETS.fetch(new URL(file, origin).href);
          if (!response.ok) throw new Problem(404, 'Not found');
          return Buffer.from(await response.arrayBuffer());
        },
      });
      server.listen(port);
      started = true;
    }
    // The runtime may attach its internal listener address as Host. Forward the verified public origin.
    const incoming = new Request(request);
    incoming.headers.set('Host', new URL(origin).host);
    return handleAsNodeRequest(port, incoming, env, ctx);
  },
} satisfies ExportedHandler<Bindings>;
