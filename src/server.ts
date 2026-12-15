import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { application } from './http.js';
import { Store } from './store.js';

process.umask(0o077);
const port = Number(process.env.UTS_PORT ?? 8787);
const origin = process.env.UTS_ORIGIN ?? 'http://127.0.0.1:' + port;
const location = process.env.UTS_DB ?? 'data/workspace.sqlite';
const owner = process.env.UTS_OWNER_TOKEN;
if (!owner) throw Error('Set UTS_OWNER_TOKEN or run npm run setup first');
const agents: Record<string, string> = {};
for (const [name, value] of Object.entries(process.env)) {
  if (name.startsWith('UTS_AGENT_') && value) agents[name.slice('UTS_AGENT_'.length).toLowerCase()] = value;
}
mkdirSync(dirname(location), { recursive: true, mode: 0o700 });
const store = new Store(location);
const server = application(store, { origin, owner, agents, reviewers: process.env.UTS_REVIEWERS });
server.listen(port, process.env.UTS_HOST ?? '127.0.0.1', () => {
  console.log('Use That Space · ' + origin);
});
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => store.close()));
