import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as dom from 'react-dom';
import * as client from 'react-dom/client';
import Papa from 'papaparse';
import * as zod from 'zod';

type Module = { exports: unknown };
type Factory = (module: Module, exports: unknown, require: (name: string) => unknown) => void;

const packages = new Map<string, unknown>([
  ['react', React],
  ['react/jsx-runtime', jsx],
  ['react-dom', dom],
  ['react-dom/client', client],
  ['papaparse', Papa],
  ['zod', zod],
]);

function resolve(from: string, name: string, modules: Map<string, Factory>) {
  if (!name.startsWith('./') && !name.startsWith('../')) {
    const file = 'npm-' + name.replaceAll('/', '+') + '.js';
    if (modules.has(file)) return file;
    throw new Error(
      'Package "' + name + '" is unavailable. Bundle a reviewed local package with npm run vendor.',
    );
  }
  const parts = from.split('/').slice(0, -1);
  for (const part of name.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) throw new Error('Import outside the artifact from ' + from);
    } else if (part !== '.') parts.push(part);
  }
  const base = parts.join('/');
  for (const candidate of [base, base + '/index']) {
    for (const suffix of ['', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.json']) {
      if (modules.has(candidate + suffix)) return candidate + suffix;
    }
  }
  throw new Error('Could not resolve "' + name + '" from ' + from);
}

export function mount(entry: string, modules: Map<string, Factory>) {
  const root = document.getElementById('root')!;
  const cache = new Map<string, Module>();
  function load(file: string): unknown {
    if (cache.has(file)) return cache.get(file)!.exports;
    const factory = modules.get(file);
    if (!factory) throw new Error('Missing React entry ' + file);
    const mod = { exports: {} };
    cache.set(file, mod);
    const require = (name: string) =>
      packages.has(name) ? packages.get(name) : load(resolve(file, name, modules));
    factory(mod, mod.exports, require);
    return mod.exports;
  }
  function showError(error: unknown) {
    root.setAttribute('role', 'alert');
    root.textContent = error instanceof Error ? error.message : 'Unable to render the React app.';
  }
  try {
    const Component = (load(entry) as { default?: React.ComponentType }).default;
    if (!Component) throw new Error('Export a default React component from ' + entry);
    client.createRoot(root, { onUncaughtError: showError }).render(React.createElement(Component));
  } catch (error) {
    showError(error);
  }
}
