// Builds the playground into a folder (default `site/next`): the page, its style, and the JavaScript of the
// page and of the Worker. Run `npm run build` first: the bundle uses the built package, `dist/index.js`.
//
//   node playground/build.mjs [folder]
//
// Safeguard S55 (docs/safeguards.md): `diceglot` is an `alias` to `dist/index.js`, so the page tests what goes
// to npm. The `paths` of `tsconfig.json` is only for the type check. The notations of other packages are built from
// their source, at the commit `package.json` pins, and the alias gives them the same copy of diceglot.
// Safeguard S38 (docs/safeguards.md): the JavaScript of the playground, minified, has a size budget.
// Safeguard S39 (docs/safeguards.md): the page asks for nothing outside its own folder.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist', 'index.js');
const source = (name) => join(root, 'node_modules', name, 'src', 'index.ts');
const out = resolve(process.argv[2] ?? join(root, 'site', 'next'));

/**
 * The most JavaScript the page may have, in bytes: the files of the page and of the Worker, minified, each
 * distinct file once. Decisions D53 and D62, by measure. The page and the Worker share one copy of the package
 * (`splitting`), which is about 127 kB of the budget; two copies of it do not fit (see S38 in docs/safeguards.md).
 */
const BUDGET_BYTES = 200_000;

if (!existsSync(dist)) {
  console.error('Run `npm run build` first: the playground uses the built package (dist/index.js).');
  process.exit(2);
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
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

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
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
  alias: { diceglot: dist, 'diceglot-roll20': source('diceglot-roll20'), 'diceglot-fvtt': source('diceglot-fvtt'), 'diceglot-narrative': source('diceglot-narrative') },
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
if (total > BUDGET_BYTES) {
  console.error(`The JavaScript of the playground is ${total} bytes, over the budget of ${BUDGET_BYTES} bytes (S38). Do not raise the budget: see docs/safeguards.md.`);
  process.exit(1);
}
