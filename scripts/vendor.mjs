import { build } from 'esbuild';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const [name, project = '.', ...extra] = process.argv.slice(2);
if (
  !name ||
  extra.length ||
  name.length > 200 ||
  !/^(?:@[\w-]+\/)?[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/.test(name)
) {
  throw new Error('Usage: npm run vendor -- package-name [trusted-project-directory]');
}
if (['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', 'papaparse', 'zod'].includes(name))
  throw new Error(name + ' is already included in the preview.');

const root = realpathSync(project);
const packages = realpathSync(join(root, 'node_modules')) + sep;
const filename = 'npm-' + name.replaceAll('/', '+') + '.js';
const result = await build({
  stdin: { contents: 'module.exports=require(' + JSON.stringify(name) + ')', resolveDir: root },
  absWorkingDir: root,
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom'],
  minify: true,
  legalComments: 'inline',
  tsconfigRaw: {},
  write: false,
  outfile: filename,
  plugins: [
    {
      name: 'local-packages',
      setup(builder) {
        builder.onLoad({ filter: /.*/, namespace: 'file' }, ({ path: file }) => {
          if (!realpathSync(file).startsWith(packages))
            throw new Error('Dependencies must be installed inside the selected project’s node_modules.');
        });
      },
    },
  ],
});
if (
  result.warnings.length ||
  result.outputFiles.length !== 1 ||
  result.outputFiles[0].contents.length > 6 * 1024 * 1024
)
  throw new Error('Choose a browser package that builds cleanly to one JavaScript file up to 6 MiB.');
const directory = resolve('dist', 'vendor');
mkdirSync(directory, { recursive: true });
const output = join(directory, filename);
writeFileSync(output, result.outputFiles[0].contents, { flag: 'wx' });
console.log('Review the bundle and its license before adding it to the artifact.\n' + output);
