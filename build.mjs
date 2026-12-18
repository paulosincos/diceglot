// Builds `dist/`, what is published. Node refuses to run TypeScript that sits
// inside `node_modules`, so it holds JavaScript (one ESM file) and the type
// declarations.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const here = import.meta.dirname;
const dist = join(here, 'dist');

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
execFileSync(process.execPath, [tsc, '--project', join(here, 'tsconfig.json'), '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--outDir', dist], { stdio: 'inherit' });

// The declarations keep the `.ts` ending of the imports of the source. In a
// published package the ending is `.js`, which every module resolution reads.
for (const file of readdirSync(dist, { recursive: true })) {
  if (!file.endsWith('.d.ts')) continue;
  const path = join(dist, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/(['"])(\.{1,2}\/[^'"\n]+)\.ts\1/g, '$1$2.js$1'));
}
console.log('dist/ is ready.');
