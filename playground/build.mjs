// Builds the playground into a folder (default `site/next`): the page, its style, and the JavaScript of the
// page and of the Worker. Run `npm run build` first: the bundle uses the built package, `dist/index.js`.
//
//   node playground/build.mjs [folder] [folder of the engine]
//
// The engine is the one of this repository. The root of the site gives the folder of a release (scripts/pages-root.mjs).
//
// Safeguard S55 (docs/safeguards.md): `diceglot` is an `alias` to `dist/index.js`, so the page tests what goes
// to npm. The `paths` of `tsconfig.json` is only for the type check. The notations of other packages are built from
// their source, at the commit `package.json` pins, and the alias gives them the same copy of diceglot.
// Safeguard S38 (docs/safeguards.md): nothing is in the JavaScript of the playground twice, and its size has a ceiling.
// Safeguard S39 (docs/safeguards.md): the page asks for nothing outside its own folder.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { weigh } from './weight.ts';

const root = resolve(import.meta.dirname, '..');
const engine = resolve(process.argv[3] ?? root);
const dist = join(engine, 'dist', 'index.js');
const source = (name) => join(root, 'node_modules', name, 'src', 'index.ts');
const out = resolve(process.argv[2] ?? join(root, 'site', 'next'));
const alias = { diceglot: dist, 'diceglot-roll20': source('diceglot-roll20'), 'diceglot-fvtt': source('diceglot-fvtt'), 'diceglot-avrae': source('diceglot-avrae'), 'diceglot-rollem': source('diceglot-rollem'), 'diceglot-narrative': source('diceglot-narrative') };

/**
 * The most JavaScript the page may have, in bytes: the files of the page and of the Worker, minified, each
 * distinct file once. Decision D80, by measure. It is loose on purpose: there is room for some more notations, and not
 * for a second copy of the package (see S38 in docs/safeguards.md). What finds waste is `repeated`, below.
 */
const BUDGET_BYTES = 300_000;

if (!existsSync(dist)) {
  console.error('Run `npm run build` first: the playground uses the built package (dist/index.js).');
  process.exit(2);
}

const version = JSON.parse(readFileSync(join(engine, 'package.json'), 'utf8')).version;
let commit = 'local';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'local';
} catch {
  // No git, or no commit: the footer says "local".
}

// The files of the page keep their names from one version to the next (`main.js`, `worker.js`, `style.css`), and
// GitHub Pages lets a browser keep each one for 10 minutes. So the page asks for them with the build in the query:
// a new version is a new address, and a browser never runs the code of one version with the page of another.
// (`chunk-[hash].js` already has the hash of its content in its name.)
const buildId = `${version}-${commit}`;
const query = `?v=${encodeURIComponent(buildId)}`;

// Every example has to roll with this engine (try.ts), before anything is written.
const trial = mkdtempSync(join(tmpdir(), 'diceglot-examples-'));
try {
  const file = join(trial, 'try.mjs');
  await build({ absWorkingDir: root, entryPoints: [join(root, 'playground', 'try.ts')], outfile: file, bundle: true, format: 'esm', alias, logLevel: 'warning' });
  const { failed } = await import(pathToFileURL(file).href);
  if (failed.length > 0) {
    console.error(`These examples of the playground do not roll with diceglot ${version}:\n${failed.join('\n')}`);
    process.exitCode = 1;
  }
} finally {
  rmSync(trial, { recursive: true, force: true });
}
if (process.exitCode) process.exit();

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const { metafile } = await build({
  absWorkingDir: root,
  metafile: true,
  entryPoints: { main: join(root, 'playground', 'src', 'main.ts'), worker: join(root, 'playground', 'src', 'worker.ts') },
  outdir: out,
  bundle: true,
  // One copy of the package for the page and the Worker: a module Worker and `splitting` put it in a chunk.
  format: 'esm',
  splitting: true,
  chunkNames: 'chunk-[hash]',
  minify: true,
  target: 'es2022',
  legalComments: 'none',
  alias,
  define: {
    __VERSION__: JSON.stringify(version),
    __COMMIT__: JSON.stringify(commit),
    __NEXT__: JSON.stringify(basename(out) === 'next'),
    __BUILD__: JSON.stringify(buildId),
  },
  logLevel: 'warning',
});

copyFileSync(join(root, 'playground', 'style.css'), join(out, 'style.css'));
const page = readFileSync(join(root, 'playground', 'index.html'), 'utf8');
const versioned = page.replace('href="style.css"', `href="style.css${query}"`).replace('src="main.js"', `src="main.js${query}"`);
if (!versioned.includes(`style.css${query}`) || !versioned.includes(`main.js${query}`)) {
  console.error('playground/index.html must load style.css and main.js: the build puts the version on their address.');
  process.exit(1);
}
writeFileSync(join(out, 'index.html'), versioned);

let total = 0;
const sizes = [];
for (const file of readdirSync(out)) {
  if (!file.endsWith('.js')) continue;
  const size = statSync(join(out, file)).size;
  total += size;
  sizes.push(`${file} ${size}`);
}
console.log(`playground: ${out} (${sizes.join(', ')}; ${total} bytes of ${BUDGET_BYTES})`);
const { parts, repeated } = weigh(metafile);
console.log(`  ${parts.map(([name, bytes]) => `${name} ${bytes}`).join(', ')}`);
if (repeated.length > 0) {
  console.error(`The JavaScript of the playground has these files twice (S38): ${repeated.join(', ')}. The page and the Worker have to share one copy.`);
  process.exit(1);
}
if (total > BUDGET_BYTES) {
  console.error(`The JavaScript of the playground is ${total} bytes, over the budget of ${BUDGET_BYTES} bytes (S38). Look for waste in the list above first, and then see docs/safeguards.md.`);
  process.exit(1);
}
