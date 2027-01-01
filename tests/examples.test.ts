/**
 * The command line example (`examples/cli/`) and the playground build.
 *
 * The cases that run the CLI need `dist/`, so they are skipped, with a message, when it is missing
 * (`npm test` does not depend on the order of the commands). The cases that only read files always
 * run: `publish.yml` runs `npm test` before the build.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { weigh } from '../playground/weight.ts';

const ROOT = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const hasDist = existsSync(new URL('dist/index.js', ROOT));
const needsDist = hasDist ? {} : { skip: 'dist/ is missing: run `npm run build` first' };

function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, ['examples/cli/main.ts', ...args], { cwd: new URL('.', ROOT), encoding: 'utf8' });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

test('the CLI rolls with a seed and prints the text', needsDist, () => {
  const run = cli('4d6kh3', '--seed', '42');
  assert.deepEqual([run.status, run.stdout, run.stderr], [0, '4d6kh3 = [1, 3, 5, 1d] = 9\n', '']);
});

test('the CLI joins loose words into one formula, and reads a formula that starts with a minus after "--"', needsDist, () => {
  assert.equal(cli('--seed', '42', '2d6', '+', '3').stdout, '2d6 + 3 = [1, 3] + 3 = 7\n');
  const run = cli('--seed', '1', '--', '-1d4+2');
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^-1d4\+2 = /);
});

test('a wrong formula exits with 1, the message on stderr, and suggests the other notation', needsDist, () => {
  const run = cli('1d6+');
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, /Something is missing at the end of the formula\./);
  const other = cli('1dS', '--notation', 'rpgdiceroller');
  assert.equal(other.status, 1);
  assert.match(other.stderr, /--notation obsidiandiceroller/);
});

test('a mistake in the command exits with 2 and one line on stderr', needsDist, () => {
  for (const args of [[], ['1d6', '--times', '0'], ['1d6', '--times', '1001'], ['1d6', '--times', '1.5'], ['1d6', '--algorithm', 'x'], ['1d6', '--notation', 'x'], ['1d6', '--bogus']]) {
    const run = cli(...args);
    assert.equal(run.status, 2, args.join(' '));
    assert.equal(run.stdout, '');
    assert.equal(run.stderr.trimEnd().split('\n').length, 1, `${args.join(' ')}: ${run.stderr}`);
  }
  assert.equal(cli().stderr, 'missing formula; see --help\n');
});

test('a seed below zero says how to write it, and one that is too large for a number is a text', needsDist, () => {
  const run = cli('1d6', '--seed', '-5');
  assert.deepEqual([run.status, run.stderr], [2, 'a value that starts with "-" needs "=", as in --seed=-5; see --help\n']);
  assert.equal(cli('1d6', '--seed=-5').status, 0);
  const big = '99999999999999999999';
  const [one, other] = [cli('9d100', '--seed', big), cli('9d100', '--seed', big + '0')];
  assert.deepEqual([one.status, one.stderr], [0, '']);
  assert.notEqual(one.stdout, other.stdout);
});

test('--json writes one result at a time, as one list, and a reader that stops early is no error', needsDist, async () => {
  const text = cli('2d6', '--times', '3', '--json', '--seed', '1').stdout;
  assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
  const child = spawn(process.execPath, ['examples/cli/main.ts', '5000d6', '--times', '5', '--json'], { cwd: new URL('.', ROOT), stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (chunk) => (errors += String(chunk)));
  child.stdout.once('data', () => child.stdout.destroy());
  const [code] = (await once(child, 'exit')) as [number | null];
  assert.deepEqual([code, errors], [0, '']);
});

test('--times rolls many times on one source, in text, with a trace for each, or as a JSON array', needsDist, () => {
  assert.equal(cli('1d6', '--times', '3', '--seed', '1').stdout.trimEnd().split('\n').length, 3);
  assert.equal(cli('1d1000', '--times', '1000', '--seed', '1').stdout.trimEnd().split('\n').length, 1000);
  const traced = cli('2d6', '--times', '2', '--trace', '--seed', '1').stdout;
  assert.equal(traced.split('\n\n').length, 2);
  const json = JSON.parse(cli('2d6', '--times', '2', '--json', '--seed', '1').stdout) as { ok: boolean }[];
  assert.equal(json.length, 2);
  assert.ok(json.every((outcome) => outcome.ok));
  assert.equal((JSON.parse(cli('2d6', '--json', '--seed', '1').stdout) as { ok: boolean }).ok, true);
});

test('--trace shows one node per line, indented, and the notes come as lines', needsDist, () => {
  const lines = cli('(1d6+2)*3', '--trace', '--seed', '1').stdout.trimEnd().split('\n');
  assert.match(lines[0], /^\(1d6\+2\)\*3 = /);
  assert.match(lines[1], /^binary {2}\(1d6\+2\)\*3 → \d+$/);
  assert.match(lines[2], /^ {2}paren {2}\(1d6\+2\) → \d+$/);
  assert.ok(lines.some((line) => /^ {6}dice {2}1d6 → \d$/.test(line)));
  // `--average` gives the average without rolling.
  assert.match(cli('1d6', '--average').stdout, /= 3\.5/);
});

test('the same seed and algorithm give the same roll; another algorithm gives another', needsDist, () => {
  const a = cli('10d100', '--seed', 'abc').stdout;
  assert.equal(a, cli('10d100', '--seed', 'abc').stdout);
  assert.notEqual(a, cli('10d100', '--seed', 'abc', '--algorithm', 'sfc32').stdout);
});

test('the tests of the example notation pass on the built package', needsDist, () => {
  const run = spawnSync(process.execPath, ['--test', 'examples/my-notation/my-notation.test.ts'], { cwd: new URL('.', ROOT), encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /pass 7/);
  // It is written as a notation of another package is: with what `diceglot` exports, and nothing else.
  for (const file of ['my-notation.ts', 'my-notation.test.ts']) assert.doesNotMatch(read(`examples/my-notation/${file}`), /from '[^']*(?:src|dist)\//);
});

test('without dist/, the example says to build and exits with 2', () => {
  // A copy of the example next to the package.json, with no dist/ beside it.
  const dir = mkdtempSync(join(tmpdir(), 'diceglot-cli-'));
  try {
    mkdirSync(join(dir, 'examples', 'cli'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), read('package.json'));
    writeFileSync(join(dir, 'examples', 'cli', 'main.ts'), read('examples/cli/main.ts'));
    const run = spawnSync(process.execPath, ['examples/cli/main.ts', '1d6'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.equal(run.stderr, 'Run `npm run build` first: the example uses the built package.\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Safeguard S55: the CLI imports the package by name and never reads src/', () => {
  const source = read('examples/cli/main.ts');
  assert.ok(/from 'diceglot'/.test(source) && /import\('diceglot'\)/.test(source));
  assert.ok(!/from '[^']*src\//.test(source) && !/import\('[^']*src\//.test(source), 'the example must not import from src/');
  // The path to ../src is only for the type check.
  const config = JSON.parse(read('examples/tsconfig.json').replace(/^\/\/.*$/gm, '')) as { compilerOptions: { paths: Record<string, string[]> } };
  assert.deepEqual(config.compilerOptions.paths, { diceglot: ['../src/index.ts'] });
});

// The playground build. The size and the address checks need the built package, so they run the build
// only when `dist/` exists; the others read the files.

function stripLinks(html: string): string {
  // A link the reader may follow (`href`) is not a request the page makes by itself.
  return html.replace(/\shref="[^"]*"/g, '');
}

test('Safeguard S38: the build of the playground has a budget of 300 kB of JavaScript, and fails above it', () => {
  const script = read('playground/build.mjs');
  assert.match(script, /const BUDGET_BYTES = 300_000;/);
  assert.ok(script.includes('is ${total} bytes, over the budget of ${BUDGET_BYTES} bytes (S38)'));
  assert.ok(script.includes('if (total > BUDGET_BYTES)'));
  assert.ok(script.includes('process.exit(1)'));
  assert.ok(script.includes('if (repeated.length > 0)'));
  assert.ok(script.includes('  splitting: true,\n'));
});

test('Safeguard S38: a file that the page and the Worker do not share is found', () => {
  const file = (inputs: Record<string, number>): { inputs: Record<string, { bytesInOutput: number }> } => ({ inputs: Object.fromEntries(Object.entries(inputs).map(([name, bytesInOutput]) => [name, { bytesInOutput }])) });
  const shared = weigh({ outputs: {
    'main.js': file({ 'playground/src/main.ts': 30, 'dist/index.js': 0 }),
    'worker.js': file({ 'playground/src/worker.ts': 1 }),
    'chunk.js': file({ 'dist/index.js': 100, 'node_modules/diceglot-fvtt/src/parser.ts': 8, 'node_modules/diceglot-fvtt/src/functions.ts': 2 }),
  } });
  assert.deepEqual(shared, { parts: [['diceglot', 100], ['page', 31], ['diceglot-fvtt', 10]], repeated: [] });
  const twice = weigh({ outputs: { 'main.js': file({ 'playground/src/main.ts': 30, 'dist/index.js': 100 }), 'worker.js': file({ 'dist/index.js': 90 }) } });
  assert.deepEqual(twice, { parts: [['diceglot', 190], ['page', 30]], repeated: ['dist/index.js'] });
  // The same package from two folders is there twice too, and counts as itself.
  const nested = 'node_modules/diceglot-fvtt/node_modules/diceglot/dist/index.js';
  const folders = weigh({ outputs: { 'chunk.js': file({ 'dist/index.js': 100, [nested]: 90 }) } });
  assert.deepEqual(folders, { parts: [['diceglot', 190]], repeated: ['dist/index.js', nested] });
});

test('Safeguard S55: the playground bundle uses dist/ through an alias, and the paths to src/ are only for the types', () => {
  const script = read('playground/build.mjs');
  assert.match(script, /const alias = \{ diceglot: dist, 'diceglot-roll20': source\('diceglot-roll20'\), 'diceglot-fvtt': source\('diceglot-fvtt'\), 'diceglot-avrae': source\('diceglot-avrae'\), 'diceglot-rollem': source\('diceglot-rollem'\), 'diceglot-narrative': source\('diceglot-narrative'\) \}/);
  assert.match(script, /const engine = resolve\(process\.argv\[3\] \?\? root\);\nconst dist = join\(engine, 'dist', 'index\.js'\)/);
  assert.equal(script.match(/^ {2}alias,$/gm)?.length, 1, 'the page');
  assert.match(script, /'try\.ts'\)\], outfile: file, bundle: true, format: 'esm', alias,/, 'the examples');
  const config = JSON.parse(read('playground/tsconfig.json').replace(/^\/\/.*$/gm, '')) as { compilerOptions: { paths: Record<string, string[]>; noEmit: boolean } };
  const external = (name: string): string[] => [`../node_modules/${name}/src/index.ts`];
  assert.deepEqual(config.compilerOptions.paths, { diceglot: ['../src/index.ts'], 'diceglot-roll20': external('diceglot-roll20'), 'diceglot-fvtt': external('diceglot-fvtt'), 'diceglot-avrae': external('diceglot-avrae'), 'diceglot-rollem': external('diceglot-rollem'), 'diceglot-narrative': external('diceglot-narrative') });
  assert.equal(config.compilerOptions.noEmit, true);
  // The source of the page imports the package by name.
  for (const file of ['main', 'worker', 'config', 'state', 'layers', 'code', 'examples', 'render']) {
    const source = read(`playground/src/${file}.ts`);
    assert.ok(!/from '[^']*\/src\//.test(source), `${file}.ts must not import from the src/ of the package`);
  }
});

test('Safeguard S39: the page and its files ask for nothing outside their own folder', () => {
  assert.doesNotMatch(stripLinks(read('playground/index.html')), /https?:\/\/|\s(?:src|href|action)="\/\//);
  assert.doesNotMatch(read('playground/style.css'), /https?:\/\/|@import|url\(\s*['"]?\/\//);
  for (const name of ['main', 'worker', 'config', 'state', 'render', 'timeout', 'protocol', 'layers', 'code', 'examples']) {
    const source = read(`playground/src/${name}.ts`);
    assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /https?:\/\/|\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, name);
  }
});

test('the playground builds inside the budget, and the files it makes ask for nothing outside', needsDist, () => {
  const out = mkdtempSync(join(tmpdir(), 'diceglot-playground-'));
  try {
    // From another folder, because the build does not depend on where it is run.
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('playground/build.mjs', ROOT)), out], { cwd: tmpdir(), encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr + run.stdout);
    // Safeguard S38: the list of sizes has the page, the package and each notation of another package, by its name.
    const external = [...read('playground/build.mjs').matchAll(/'(diceglot-\w+)': source/g)].map((match) => match[1]);
    const listed = [...run.stdout.trimEnd().split('\n')[1].matchAll(/([\w-]+) (\d+)/g)].map((match) => match[1]);
    assert.deepEqual([...listed].sort(), ['diceglot', ...external, 'page'].sort());
    assert.equal(listed[0], 'diceglot', 'the package is the biggest part');
    const files = readdirSync(out);
    assert.ok(files.includes('index.html') && files.includes('main.js') && files.includes('worker.js') && files.includes('style.css'));
    // The page asks for its files with the build in the query, so a browser does not mix two versions.
    const version = (JSON.parse(read('package.json')) as { version: string }).version;
    const page = readFileSync(join(out, 'index.html'), 'utf8');
    assert.match(page, new RegExp(`src="main\\.js\\?v=${version.replace(/\./g, '\\.')}-[^"]+"`));
    assert.match(page, new RegExp(`href="style\\.css\\?v=${version.replace(/\./g, '\\.')}-[^"]+"`));
    assert.match(readFileSync(join(out, 'main.js'), 'utf8'), /worker\.js\?v=/);
    let total = 0;
    for (const file of files) {
      const text = readFileSync(join(out, file), 'utf8');
      if (file.endsWith('.js')) total += Buffer.byteLength(text);
      // Safeguard S39 on the generated files.
      const checked = file.endsWith('.html') ? stripLinks(text) : text;
      assert.doesNotMatch(checked, /https?:\/\//, file);
    }
    assert.ok(total <= 300_000, `the JavaScript is ${total} bytes`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
