// Builds the root of the site: the playground of this folder, with the engine of the newest release. So a change of the
// page, or of a notation of another package, gets there without a release of diceglot (D114).
//
//   node scripts/pages-root.mjs <folder of the release> <folder of the site>
//
// The folder of the release is a checkout of its tag with `dist/` built. The playground of this folder may need
// something of the engine that is not out yet. Then the types do not fit, or an example does not roll, and the root is
// the playground of the release, as it came out, with a warning in the log.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const [release, out] = process.argv.slice(2).map((folder) => resolve(folder));
if (!release || !out) {
  console.error('Use: node scripts/pages-root.mjs <folder of the release> <folder of the site>');
  process.exit(2);
}

const node = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
const inRoot = (path) => join(root, path).replaceAll('\\', '/');

/** The types of the page and of its notations, with the declarations of the release in the place of `src/`. */
function checkTypes() {
  const base = JSON.parse(readFileSync(join(root, 'playground', 'tsconfig.json'), 'utf8').replace(/^\/\/.*$/gm, ''));
  const paths = Object.fromEntries(Object.entries(base.compilerOptions.paths).map(([name, [path]]) => [name, [inRoot(join('playground', path))]]));
  paths.diceglot = [join(release, 'dist', 'index.d.ts').replaceAll('\\', '/')];
  const folder = join(root, 'temp', `pages-root-${process.pid}`);
  mkdirSync(folder, { recursive: true });
  try {
    const include = base.include.map((path) => inRoot(join('playground', path)));
    writeFileSync(join(folder, 'tsconfig.json'), JSON.stringify({ compilerOptions: { ...base.compilerOptions, paths }, include }));
    node(createRequire(import.meta.url).resolve('typescript/bin/tsc'), '-p', folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const { version } = JSON.parse(readFileSync(join(release, 'package.json'), 'utf8'));
try {
  checkTypes();
  node(join(root, 'playground', 'build.mjs'), out, release);
  console.log(`The root has the playground of this folder, with diceglot ${version}.`);
} catch {
  // What failed is in the log already.
  console.log(`::warning title=The root of the site is not the newest::The playground does not work with diceglot ${version} yet, so the root has the one of that release. It changes with the next release.`);
  node(join(release, 'playground', 'build.mjs'), out);
}
