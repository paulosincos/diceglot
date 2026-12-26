/**
 * Safeguard S64 (docs/safeguards.md): the published file can be tree-shaken. A program that imports a helper and not the
 * engine does not get the engine in its bundle. The top-level values of `src/` that are made by a call are marked
 * `/* @__PURE__ *\/`, so a bundler may leave them out when nothing uses them.
 *
 * `scripts/shake.mjs` bundles `dist/index.js` with esbuild, so it needs `npm run build` first; without `dist/` the test
 * is skipped, with a message.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const needsDist = existsSync(new URL('../dist/index.js', import.meta.url)) ? {} : { skip: 'dist/ is missing: run `npm run build` first' };

const HELPERS = ['isName', 'nodeText,traceChildren', 'formatNumber', 'random', 'DEFAULT_LIMITS,MAX_LIMITS', 'isMessage,textMessage'];

test('Safeguard S64: a bundle that imports a helper and not the engine is at most 20 kB, and one with roll keeps the engine', needsDist, () => {
  const run = spawnSync(process.execPath, ['scripts/shake.mjs', 'roll', ...HELPERS], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const sizes = JSON.parse(run.stdout) as Record<string, number>;
  // The measure works: the engine is there when it is used.
  assert.ok(sizes.roll > 60_000, `roll alone gave ${sizes.roll} bytes`);
  for (const names of HELPERS) assert.ok(sizes[names] <= 20_000, `${names} gave ${sizes[names]} bytes`);
});
