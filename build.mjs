// Builds `dist/`: the package as a program outside this repository can use it.
// Node refuses to run TypeScript that sits inside `node_modules`, so what is
// published is JavaScript (one ESM file), the type declarations, and a
// `package.json` that points to both.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const here = import.meta.dirname;
const dist = join(here, 'dist');
const source = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(here, 'src', 'index.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2018',
  outfile: join(dist, 'index.js'),
  logLevel: 'info',
});

// `npx` is not used: it is not found the same way on every system. The imports in
// the `.d.ts` files keep their `.ts` ending, which TypeScript reads.
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '--project', join(here, 'tsconfig.json'), '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--outDir', dist], { stdio: 'inherit' });

const published = {
  name: source.name,
  version: source.version,
  description: source.description,
  private: source.private,
  type: 'module',
  main: 'index.js',
  types: 'index.d.ts',
  license: source.license,
};
writeFileSync(join(dist, 'package.json'), `${JSON.stringify(published, null, 2)}\n`);
for (const file of ['LICENSE', 'README.md']) copyFileSync(join(here, file), join(dist, file));
console.log('dist/ is ready.');
