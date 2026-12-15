import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { compile } from '../web/react-compile.js';
import { preparePreview } from '../web/bundle.js';

test('HTML remains unchanged and compiling TSX produces inert text without executing modules', async () => {
  const app = { entry: 'index.html', files: { 'index.html': '<h1>Hello</h1>' } };
  assert.deepEqual(await preparePreview(app), app);
  const entry = 'src/App.tsx';
  const code = compile(entry, {
    [entry]:
      'throw new Error("must stay in sandbox"); export default function App({n}: {n: number}) {return <p>{n}</p>}',
    'npm-widget.js': 'throw new Error("package can only run in sandbox");',
  });
  assert.match(code, /react\/jsx-runtime/);
  assert.match(code, /must stay in sandbox/);
  assert.match(code, /package can only run in sandbox/);
  assert.doesNotMatch(code, /n: number/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(preparePreview({ ...app, entry }, controller.signal), { name: 'AbortError' });
});

test('React compilation reports the file and limits work before rendering', () => {
  const entry = 'Main.jsx';
  assert.throws(() => compile(entry, { [entry]: 'export default function App() { return <p>' }), /Main\.jsx/);
  assert.throws(() => compile(entry, { [entry]: 'a'.repeat(1024 * 1024 + 1) }), /1 MiB/);
  assert.throws(() => compile(entry, { 'npm-large.js': 'x'.repeat(6 * 1024 * 1024 + 1) }), /6 MiB/);
});

test('vendor bundles a trusted local dependency without running it or following out-of-tree code', () => {
  const project = mkdtempSync(join(tmpdir(), 'space-package-'));
  const folder = join(project, 'node_modules', '@demo', 'chart');
  const script = resolve('scripts/vendor.mjs');
  const run = (spec: string) =>
    execFileSync(process.execPath, [script, spec, project], { cwd: project, stdio: 'pipe' });
  const output = join(project, 'dist', 'vendor', 'npm-@demo+chart.js');
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'index.js'), 'throw new Error("only in preview"); module.exports=42');
    run('@demo/chart');
    assert.match(readFileSync(output, 'utf8'), /only in preview/);
    assert.throws(() => run('@demo/chart'), /EEXIST/);
    assert.throws(() => run('../private'), /Usage/);
    assert.throws(() => run('https://example.org/pkg'), /Usage/);
    writeFileSync(join(project, 'private.js'), 'module.exports=true');
    writeFileSync(join(folder, 'nested.js'), 'module.exports=require("../../../private.js")');
    assert.throws(() => run('@demo/chart/nested'), /Dependencies must be installed/);
    assert.equal(existsSync(join(project, 'dist', 'vendor', 'npm-@demo+chart+nested.js')), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
