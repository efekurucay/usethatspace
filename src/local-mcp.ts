import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { localDirectory } from './local-data.js';
import { Store } from './store.js';
import { tools } from './tools.js';

function agentName(args: string[]) {
  if (!args.length) return 'default';
  const name = args[1]?.toLowerCase();
  if (
    args.length !== 2 ||
    args[0] !== '--agent' ||
    !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(name) ||
    name === 'owner'
  )
    throw new Error(
      'Expected --agent NAME with 1–80 letters, numbers, hyphens or underscores. Owner is reserved.',
    );
  return name;
}

async function start() {
  process.umask(0o077);
  const agent = agentName(process.argv.slice(2));
  const store = new Store(join(localDirectory(), 'workspace.sqlite'));
  const server = tools(store, agent, 'usethatspace://local');
  server.server.onclose = () => store.close();
  // Client EOF must also cancel long-polling inbox requests.
  process.stdin.once('end', () => void server.close());
  process.stdin.once('error', () => void server.close());
  process.stdout.once('error', () => void server.close());
  await server.connect(
    new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 16 * 1024 * 1024 }),
  );
}

start().catch((error) => {
  console.error('Local MCP startup failed.', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
