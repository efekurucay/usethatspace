import { handleAsNodeRequest } from 'cloudflare:node';
import { application } from '../src/http.js';
import { Problem } from '../src/model.js';
import { CloudStore } from './store.js';
import { CloudSessions } from './sessions.js';
import schema from './schema.sql?raw';

interface Bindings {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  UTS_ORIGIN: string;
  UTS_OWNER_TOKEN: string;
  UTS_AGENT_DEFAULT: string;
  UTS_REVIEWERS?: string;
}

const port = 8787;
let started = false;

async function prepareDatabase(db: D1Database) {
  const tables = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'",
    )
    .all<{ name: string }>();
  const names = new Set(tables.results.map((row) => row.name));
  if (names.size === 0) {
    // Only bootstrap an empty, dedicated database. A concurrent first visit can run the same DDL safely.
    await db.batch(
      schema
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    return;
  }
  for (const match of schema.matchAll(/TABLE IF NOT EXISTS (\w+)/g)) {
    if (!names.has(match[1])) throw new Error('Incomplete schema');
  }
  await db.prepare('SELECT objectKey FROM revisions LIMIT 0').all();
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
