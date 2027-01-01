/** `scripts/pages-root.mjs`: the root of the site is the playground of this folder with the engine of a release (D114). */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const needsDist = { skip: existsSync(join(ROOT, 'dist', 'index.d.ts')) ? false : 'run `npm run build` first' };

/** Builds the root with a release made of this `dist/`, where `change` changes its two files. */
function rootWith(change: { types?: (text: string) => string; code?: (text: string) => string }): { log: string; page: string } {
  const folder = mkdtempSync(join(tmpdir(), 'diceglot-root-'));
  try {
    const release = join(folder, 'release');
    const out = join(folder, 'out');
    for (const name of ['dist', 'playground']) mkdirSync(join(release, name), { recursive: true });
    writeFileSync(join(release, 'package.json'), '{"type":"module","version":"9.8.7"}');
    for (const [file, edit] of [['index.d.ts', change.types], ['index.js', change.code]] as const) {
      const text = readFileSync(join(ROOT, 'dist', file), 'utf8');
      const edited = edit ? edit(text) : text;
      if (edit) assert.notEqual(edited, text, `the test changes ${file}`);
      writeFileSync(join(release, 'dist', file), edited);
    }
    // The playground of the release only says that it was used.
    writeFileSync(join(release, 'playground', 'build.mjs'), "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync(process.argv[2], { recursive: true });\nwriteFileSync(`${process.argv[2]}/index.html`, 'the page of the release');\n");
    const run = spawnSync(process.execPath, [join(ROOT, 'scripts', 'pages-root.mjs'), release, out], { cwd: tmpdir(), encoding: 'utf8' });
    const log = run.stdout + run.stderr;
    assert.equal(run.status, 0, log);
    return { log, page: readFileSync(join(out, 'index.html'), 'utf8') };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('the root has the page of this folder and the version of the release', needsDist, () => {
  const { log, page } = rootWith({});
  assert.match(page, /src="main\.js\?v=9\.8\.7-[^"]+"/);
  assert.doesNotMatch(log, /::warning/);
  // Safeguard S38: the engine of another folder is still the package in the list of sizes.
  assert.match(log, /^ {2}diceglot \d+, page \d+/m);
});

test('a page that needs what the release does not export is not put in the root', needsDist, () => {
  const { log, page } = rootWith({ types: (text) => text.replace('export declare function formatNumber', 'declare function formatNumber') + '\nexport {};\n' });
  assert.equal(page, 'the page of the release');
  assert.match(log, /formatNumber/);
  assert.match(log, /^::warning title=.*diceglot 9\.8\.7 yet/m);
});

test('a page with an example that does not roll in the release is not put in the root', needsDist, () => {
  // The names of the program are refused: the types are the same, and only the examples with names see it.
  const { log, page } = rootWith({ code: (text) => `${text.replace(/^ {2}isName,$/m, '  noName as isName,')}\nfunction noName() { return false; }\n` });
  assert.equal(page, 'the page of the release');
  assert.match(log, /do not roll with diceglot 9\.8\.7:\nName \(attack\+strength\)/);
  assert.match(log, /^::warning /m);
});

test('without the two folders, the script says how to use it', () => {
  const run = spawnSync(process.execPath, [join(ROOT, 'scripts', 'pages-root.mjs')], { encoding: 'utf8' });
  assert.deepEqual([run.status, run.stderr.trim()], [2, 'Use: node scripts/pages-root.mjs <folder of the release> <folder of the site>']);
});
