import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';

const project = 'space-test-' + randomUUID();
const cwd = mkdtempSync(join(tmpdir(), project));
const token = randomBytes(32).toString('hex');
// Test the production image with a disposable volume and environment. Keep the owner's port free.
const compose = readFileSync('compose.yaml', 'utf8')
  .replace('build: .', 'image: usethatspace:test')
  .replace('127.0.0.1:8787:8787', '127.0.0.1::8787');
function run(...args) {
  return execFileSync('docker', ['compose', '-f', 'compose.yaml', '-p', project, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

try {
  writeFileSync(join(cwd, 'compose.yaml'), compose);
  // Compose assigns a host port. Send requests inside the container to exercise its configured origin.
  writeFileSync(join(cwd, '.env'), 'UTS_OWNER_TOKEN=' + token + '\n', { mode: 0o600 });
  run('up', '--wait', '--wait-timeout', '90', '--no-build');
  function call(route, cookie = '', data) {
    const script = `const {route, cookie, data} = JSON.parse(require('fs').readFileSync(0,'utf8'));
      fetch('http://127.0.0.1:8787'+route,{
        method: data ? 'POST':'GET',
        headers: {'Content-Type':'application/json',cookie},
        body: JSON.stringify(data)
      }).then(async r=>console.log(JSON.stringify({code:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0],body:await r.json()})));`;
    return JSON.parse(
      execFileSync(
        'docker',
        ['compose', '-f', 'compose.yaml', '-p', project, 'exec', '-T', 'space', 'node', '-e', script],
        { cwd, encoding: 'utf8', input: JSON.stringify({ route, cookie, data }) },
      ),
    );
  }
  function login() {
    const result = call('/api/login', '', { token });
    assert.equal(result.code, 200);
    assert.ok(result.cookie);
    return result.cookie;
  }
  const cookie = login();
  const files = { 'test.md': 'A persistent document' };
  const created = call('/api/artifacts', cookie, {
    kind: 'docs',
    entry: 'test.md',
    title: 'Test',
    space: 'Probe',
    sources: [],
    summary: '',
    files,
  });
  assert.equal(created.code, 201);
  run('up', '--wait', '--wait-timeout', '90', '--force-recreate', '--no-build');
  const fresh = login();
  const route = '/api/artifacts/' + created.body.id;
  assert.equal(call(route, cookie).code, 401);
  assert.deepEqual(call(route, fresh).body.files, files);
  console.log('Recreated container preserved document and rejected prior session.');
} finally {
  try {
    run('down', '--volumes');
  } finally {
    rmSync(cwd, { recursive: true });
  }
}
