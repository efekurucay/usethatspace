import { test } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';

test('published guides have working local links and every wiki page is reachable', () => {
  const visited = new Set<string>();
  function visit(page: string) {
    const file = resolve(page);
    if (visited.has(file)) return;
    visited.add(file);
    const text = readFileSync(file, 'utf8')
      .replace(/^```[^]*?^```/gm, '')
      .replace(/`[^`\n]*`/g, '');
    for (const [, url] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|#|mailto:)/i.test(url)) continue;
      const target = resolve(dirname(file), decodeURIComponent(url.split('#')[0]));
      assert.ok(existsSync(target), page + ' contains a missing link to ' + url);
      if (target.endsWith('.md')) visit(target);
    }
  }
  visit('wiki/README.md');
  for (const file of readdirSync('wiki', { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.md'))
      assert.ok(visited.has(resolve(join('wiki', file))), file + ' is missing from the wiki');
  }
  for (const page of ['README.md', 'SECURITY.md', 'CONTRIBUTING.md', 'AGENTS.md']) visit(page);
});
