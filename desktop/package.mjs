import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const parent = dirname(root);
const name = 'Use That Space';
const out = join(root, 'dist', 'packages');
const icon = join(root, 'icons', 'space.' + { darwin: 'icns', win32: 'ico', linux: 'png' }[process.platform]);
const electronVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies.electron;
mkdirSync(out, { recursive: true });
const staging = mkdtempSync(join(root, 'dist', 'app-'));
try {
  // Start from an allowlist. The repository can contain private state and local configuration.
  for (const file of ['package.json', 'package-lock.json', 'LICENSE', 'NOTICE']) {
    cpSync(join(parent, file), join(staging, file));
  }
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: staging, stdio: 'inherit' },
  );
  const { version, license } = JSON.parse(readFileSync(join(staging, 'package.json'), 'utf8'));
  writeFileSync(
    join(staging, 'package.json'),
    JSON.stringify({
      name: 'usethatspace',
      productName: name,
      version,
      license,
      type: 'module',
      main: 'desktop/main.js',
    }),
  );
  cpSync(join(root, 'dist', 'compiled'), staging, { recursive: true });
  cpSync(join(parent, 'dist', 'web'), join(staging, 'src', 'web'), { recursive: true });
  cpSync(join(root, 'icons', 'space.png'), join(staging, 'desktop', 'space.png'));
  const [folder] = await packager({
    dir: staging,
    out,
    name,
    icon,
    appBundleId: 'com.efekurucay.usethatspace',
    appCategoryType: 'public.app-category.productivity',
    electronVersion,
    asar: true,
    overwrite: true,
    prune: false,
    protocols: [{ name: 'Use That Space artifact', schemes: ['usethatspace'] }],
  });
  if (process.platform === 'darwin') {
    const bundle = join(folder, name + '.app');
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  }
  const archives = join(root, 'dist', 'archives');
  mkdirSync(archives, { recursive: true });
  const linux = process.platform === 'linux';
  const archive = join(
    archives,
    'Use-That-Space-' + process.platform + '-' + process.arch + (linux ? '.tar.gz' : '.zip'),
  );
  if (process.platform === 'darwin') {
    execFileSync('ditto', ['-c', '-k', '--keepParent', folder, archive]);
  } else {
    execFileSync('tar', [linux ? '-czf' : '-acf', archive, '-C', folder, '.']);
  }
  console.log(archive);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
