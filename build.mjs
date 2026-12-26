// Builds `dist/`, what is published. Node refuses to run TypeScript that sits
// inside `node_modules`, so it holds JavaScript (one ESM file) and the type
// declarations (one file, `index.d.ts`).
import { build } from 'esbuild';
import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const here = import.meta.dirname;
const dist = join(here, 'dist');
const typesDir = join(dist, 'types');

rmSync(dist, { recursive: true, force: true });

await build({
  entryPoints: [join(here, 'src', 'index.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2018',
  outfile: join(dist, 'index.js'),
  logLevel: 'info',
});

// `npx` is not used: it is not found the same way on every system.
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '--project', join(here, 'tsconfig.json'), '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--outDir', typesDir], { stdio: 'inherit' });

// The declarations keep the `.ts` ending of the imports of the source. In a
// published package the ending is `.js`, which every module resolution reads.
for (const file of readdirSync(typesDir, { recursive: true })) {
  if (!file.endsWith('.d.ts')) continue;
  const path = join(typesDir, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/(['"])(\.{1,2}\/[^'"\n]+)\.ts\1/g, '$1$2.js$1'));
}
// Safeguard S46 (docs/safeguards.md): the package is ESM only, with one type file
// (`index.d.ts`) and one JavaScript file (`index.js`).
// Safeguard S44 (docs/safeguards.md): the api-extractor rolls the declarations
// into one file and keeps the report of the public API, `etc/diceglot.api.md`.
// Locally it updates the report and a warning does not fail the build. In CI
// (`CI` is set by GitHub Actions), a report that differs from the saved one, or
// any warning (an export without a comment), fails it.
mkdirSync(join(here, 'etc'), { recursive: true });
const config = ExtractorConfig.loadFileAndPrepare(join(here, 'api-extractor.json'));
const extracted = Extractor.invoke(config, { localBuild: !process.env.CI, showVerboseMessages: false });
if (!extracted.succeeded) {
  console.error(
    'The API report is out of date, or an export has no comment. Run `npm run build` on your machine and commit etc/diceglot.api.md.',
  );
  process.exit(1);
}

// Only `index.js` and `index.d.ts` are published.
rmSync(typesDir, { recursive: true, force: true });
console.log('dist/ is ready.');
