// Safeguard S64 (docs/safeguards.md): measures how much of the package a bundler keeps for a program that imports
// only some names of it. Each argument is a list of names, joined by commas; it prints one JSON object with the size,
// in bytes, of the minified esbuild bundle of `dist/index.js` for each list.
//
//   node scripts/shake.mjs isName roll nodeText,traceChildren
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(import.meta.dirname, '..', 'dist', 'index.js');
if (!existsSync(dist)) {
  console.error('dist/ is missing: run `npm run build` first.');
  process.exit(2);
}

const sizes = {};
for (const list of process.argv.slice(2)) {
  const names = list.split(',');
  const result = await build({
    stdin: { contents: `import { ${names.join(', ')} } from ${JSON.stringify(dist)};\nconsole.log(${names.join(', ')});\n`, resolveDir: process.cwd(), loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    write: false,
    logLevel: 'silent',
  });
  sizes[list] = result.outputFiles[0].contents.length;
}
console.log(JSON.stringify(sizes));
