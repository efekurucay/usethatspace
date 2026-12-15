# React apps and local npm packages

## Create an app

Choose **Web app → Source → New file → Add React starter and set App.tsx as entry**. Open **Preview** and click **Add one**. The starter keeps the other files in the draft. Remove unwanted files before sharing. Save the revision to make private app data available. Click **Load saved count**, allow the preview, increment and choose **Save count**. The count is private. Shared readers get their own temporary counter.

An agent can call `artifact_create` with `kind: "html"`, `entry: "App.tsx"` and a `files` map containing `App.tsx`. A JSX or TSX entry must default-export a React component. This minimal example uses local React hooks.

```tsx
import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState<number>(0);
  return <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>;
}
```

Use **Source** to add or upload UTF-8 files and **Set as entry** to select a different app. Changing the entry to an HTML document uses the [HTML preview](editors.md) directly. Source, exports and shared revisions retain the reviewed files. Generated preview code stays in the browser.

## Imports

- Use relative paths for JS, MJS, JSX, TS, TSX and JSON modules. Include the extension to disambiguate. Directory imports resolve an index module. JSX syntax belongs in JSX or TSX files.
- Use `import './theme.css'` to include styles. Use data URLs for images in imported styles. Use `fetch('./data.csv')` for bundled text assets relative to the entry directory.
- The runtime provides `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `papaparse` and `zod`. The entry component is mounted automatically. React component state resets on reload. The starter demonstrates opt-in private persistence.
- Bundle extra browser packages explicitly. The preview has no npm installer, Node runtime, CDN resolver or type checker. A package manifest in an artifact is ordinary text.

## Add a package from a trusted project

Run this command from the Use That Space checkout with development dependencies installed. This example uses a package from the project's own lockfile.

```sh
npm run vendor -- lucide-react
```

Review the generated `dist/vendor/npm-lucide-react.js` and the package's license. Include all required notices. Upload the JavaScript into the artifact root and keep its filename. The component can then use the package offline.

```jsx
import { Compass } from 'lucide-react';

export default function App() {
  return <Compass aria-label="Compass" />;
}
```

For another reviewed dependency use `npm run vendor -- package-name /absolute/path/to/trusted-project`. The [vendor command](../../scripts/vendor.mjs) bundles an installed package from that project's `node_modules` without running package code, installation or lifecycle hooks. It accepts browser packages that compile cleanly into one CommonJS file. A scoped name like `@demo/chart` produces `npm-@demo+chart.js`. An existing output is protected against overwrite. Move it before generating a replacement.

Use a trusted lockfile and review dependencies, license obligations and generated contents before sharing. Preserve the generated file in the artifact through each review. Never derive a package installation or project path from untrusted content. Browser packages that require native APIs, extra emitted assets, runtime code generation or external resources can fail in the sandbox.

## Execution and limits

[Preview preparation](../../web/bundle.ts) starts an isolated browser worker for JSX and TSX entries. [Sucrase compilation](../../web/react-compile.ts) strips types, transforms JSX and converts imports to module lookups. Compilation stops after 10 seconds or when the preview closes. Each transpiled source has a 1 MiB limit. Generated modules, including bundled npm packages, CSS and JSON, share a 6 MiB limit. Files still count against the workspace's 100-file, 10 MiB limits. A syntax error in any compiled module can block preview. Open **Source** to correct it.

The [runtime](../../web/react-runtime.ts) runs the resulting script inside the same opaque [sandbox](security.md) as other web apps. The parent never evaluates artifact code. Browser isolation does not bound the CPU or memory consumed by a running component. Inspect code before granting any capability.

## Verification

[Compiler and vendor tests](../../tests/react.test.ts) cover bounded compilation, path containment, inert package code and unmodified HTML. [Browser tests](../../e2e/react.spec.ts) cover TSX, an installed npm dependency, reader isolation, invalid imports, source uploads and the counter's guarded save and reload.
