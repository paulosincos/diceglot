// Runs the tests with coverage and checks the floors in `tests/floors.json`:
// the coverage of `src/` as a whole and file by file, and the number of tests.
// Safeguard S43 (docs/safeguards.md): no floor goes down. A change
// that raises the coverage or adds tests may raise a floor.
// The tests of the parity files are not in the number (D110): S11 freezes those files.
//
//   node scripts/coverage.mjs           run and check
//   node scripts/coverage.mjs --measure write the measured values to temp/measure.json, to write a floor
//
// The tests run with `NODE_V8_COVERAGE`, and this script reads the coverage V8 wrote, in place of
// `--experimental-test-coverage`. Node's own report merges the file of each test process in the
// order the directory lists them, and the names carry the process id, so the order changed from run
// to run, and with it the merged ranges: a file such as `src/evaluator/result.ts` gave 100 % or 95 %
// of branches with the same tests. Here the files are merged in a fixed order (by the test file each
// process ran), with the same rules as Node 22's test runner (`lib/internal/test_runner/coverage.js`:
// the merge of ranges, the lines a range covers, a branch for each block range, a function for each
// function but the first). The same tests give the same numbers every time.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(import.meta.dirname, '..');
const temp = join(root, 'temp');
const v8 = join(temp, 'v8-coverage');
mkdirSync(temp, { recursive: true });
rmSync(v8, { recursive: true, force: true });
mkdirSync(v8, { recursive: true });

const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-reporter-destination=${join(temp, 'tests.tap')}`, '--test-reporter=./scripts/count-tests.mjs', `--test-reporter-destination=${join(temp, 'tests.json')}`, 'tests/*.test.ts'], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
  shell: false,
  env: { ...process.env, NODE_V8_COVERAGE: v8 },
});
if (run.status !== 0) {
  // Each test that failed, with what it says. The rest of the report is in temp/tests.tap.
  const failed = readFileSync(join(temp, 'tests.tap'), 'utf8').match(/^not ok [^]*?^ {2}\.\.\.$/gm) ?? [];
  for (const test of failed) console.error(`${test.slice(0, 3000)}\n`);
  console.error('The tests failed.');
  process.exit(run.status ?? 1);
}

const srcDir = join(root, 'src') + sep;
/** The path from the root, with `/`, of a script of `src/`, or null for any other script. */
function srcPath(url) {
  if (!url.startsWith('file:')) return null;
  const path = fileURLToPath(url);
  return path.startsWith(srcDir) ? relative(root, path).split(sep).join('/') : null;
}

// Each file of V8 is one process: a test file, or a process a test started. The key that orders
// them is the test file the process ran, then its coverage itself, so the order does not depend on
// process ids or on the directory.
const processes = [];
for (const name of readdirSync(v8)) {
  if (!/^coverage-\d+-\d+-\d+\.json$/.test(name)) continue;
  const scripts = JSON.parse(readFileSync(join(v8, name), 'utf8')).result ?? [];
  const testFile = scripts.map((script) => script.url).find((url) => /\/tests\/[^/]+\.test\.ts$/.test(url)) ?? '';
  // A test may load a file a second time, with a query after its name: it is the same file.
  const own = scripts.filter((script) => srcPath(script.url) !== null).map((script) => ({ url: script.url.replace(/\?.*/, ''), functions: script.functions }));
  if (own.length > 0) processes.push({ key: `${testFile}\n${JSON.stringify(own)}`, scripts: own });
}
processes.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

const sameRange = (a, b) => a.startOffset === b.startOffset && a.endOffset === b.endOffset;
const contains = (a, b) => a.startOffset <= b.startOffset && a.endOffset >= b.endOffset;

/** Node's `mergeCoverageRanges`: the ranges of one function seen by two processes. */
function mergeRanges(oldFn, newFn) {
  const merged = new Set();
  for (const oldRange of oldFn.ranges) if (oldRange.count > 0) merged.add(oldRange);
  for (const newRange of newFn.ranges) {
    let exact = false;
    for (const oldRange of oldFn.ranges) {
      if (sameRange(newRange, oldRange)) {
        oldRange.count += newRange.count;
        merged.add(oldRange);
        exact = true;
        break;
      }
      if (oldRange.count === 0 && newRange.count === 0) {
        if (contains(oldRange, newRange)) merged.add(newRange);
        else if (contains(newRange, oldRange)) merged.add(oldRange);
      }
    }
    if (newRange.count > 0 && !exact) merged.add(newRange);
  }
  oldFn.ranges = [...merged];
}

/** Node's `mergeCoverageScripts`: the functions of one script seen by two processes. */
function mergeScripts(oldScript, newScript) {
  for (const newFn of newScript.functions) {
    const oldFn = oldScript.functions.find(
      (fn) => fn.functionName === newFn.functionName && fn.ranges?.[0].startOffset === newFn.ranges?.[0].startOffset && fn.ranges?.[0].endOffset === newFn.ranges?.[0].endOffset,
    );
    if (!oldFn) oldScript.functions.push(newFn);
    else if (newFn.isBlockCoverage) {
      if (oldFn.isBlockCoverage) mergeRanges(oldFn, newFn);
      else {
        oldFn.isBlockCoverage = true;
        oldFn.ranges = newFn.ranges;
      }
    }
  }
}

const merged = new Map();
for (const { scripts } of processes) {
  for (const script of scripts) {
    const old = merged.get(script.url);
    if (old) mergeScripts(old, script);
    else merged.set(script.url, script);
  }
}

/** Node's lines of a source: each with its offsets, and a count that is 1 for an empty line. */
function linesOf(source) {
  let offset = 0;
  return source.split(/(?<=\r?\n)/u).map((text, i) => {
    const newline = /\r?\n$/u.exec(text)?.[0].length ?? 0;
    const line = { line: i + 1, startOffset: offset, endOffset: offset + text.length - newline, count: 0 };
    line.count = line.startOffset === line.endOffset ? 1 : 0;
    offset += text.length;
    return line;
  });
}

/** Node's `mapRangeToLines`: a range sets the count of each line it covers whole, and gives the lines it touches. */
function mapRangeToLines(range, lines) {
  const touched = [];
  let start = 0;
  let end = lines.length;
  while (start <= end) {
    let mid = Math.floor((start + end) / 2);
    let line = lines[mid];
    if (range.startOffset >= line?.startOffset && range.startOffset <= line?.endOffset) {
      while (range.endOffset > line?.startOffset) {
        if (range.startOffset <= line.startOffset && range.endOffset >= line.endOffset) line.count = range.count;
        touched.push(line);
        mid++;
        line = lines[mid];
      }
      break;
    } else if (range.startOffset >= line?.endOffset) start = mid + 1;
    else end = mid - 1;
  }
  return touched;
}

/** The numbers of each file of `src/`, as Node's summary counts them (no file of `src/` has an ignore comment). */
const files = {};
for (const [url, script] of merged) {
  const lines = linesOf(readFileSync(fileURLToPath(url), 'utf8'));
  const f = { LF: lines.length, LH: 0, BRF: 0, BRH: 0, FNF: 0, FNH: 0 };
  script.functions.forEach((fn, j) => {
    for (const range of fn.ranges) {
      mapRangeToLines(range, lines);
      if (fn.isBlockCoverage) {
        f.BRF++;
        if (range.count !== 0) f.BRH++;
      }
    }
    if (j > 0 && fn.ranges.length > 0) {
      f.FNF++;
      if (fn.ranges[0].count !== 0) f.FNH++;
    }
  });
  f.LH = lines.filter((line) => line.count > 0).length;
  files[srcPath(url)] = f;
}
const total = { LF: 0, LH: 0, BRF: 0, BRH: 0, FNF: 0, FNH: 0 };
for (const f of Object.values(files)) for (const k of Object.keys(total)) total[k] += f[k];

const percent = (hit, found) => (found === 0 ? 100 : (hit / found) * 100);
const down = (n) => Math.floor(n * 10) / 10;
const summary = (f) => ({ lines: percent(f.LH, f.LF), branches: percent(f.BRH, f.BRF), functions: percent(f.FNH, f.FNF) });

const tap = readFileSync(join(temp, 'tests.tap'), 'utf8');
const count = (name) => Number(new RegExp(`^# ${name} (\\d+)`, 'm').exec(tap)?.[1] ?? NaN);
const failed = count('fail');
const perTestFile = JSON.parse(readFileSync(join(temp, 'tests.json'), 'utf8'));
const sum = (names) => names.reduce((n, name) => n + perTestFile[name], 0);
const isParity = (name) => name.startsWith('parity-');
const testFiles = Object.keys(perTestFile);
const tests = sum(testFiles.filter((name) => !isParity(name)));
const parity = sum(testFiles.filter(isParity));

if (process.argv.includes('--measure')) {
  const perFile = {};
  for (const [name, f] of Object.entries(files)) {
    const s = summary(f);
    perFile[name] = { lines: down(s.lines), branches: down(s.branches), functions: down(s.functions) };
  }
  writeFileSync(join(temp, 'measure.json'), JSON.stringify({ tests, total: summary(total), files: perFile }, null, 2));
  console.log('Measured values are in temp/measure.json');
  process.exit(0);
}

const floors = JSON.parse(readFileSync(join(root, 'tests', 'floors.json'), 'utf8'));
const problems = [];
if (count('tests') !== tests + parity) problems.push(`Node ran ${count('tests')} tests, and the files have ${tests + parity}.`);
if (failed !== 0) problems.push(`${failed} tests failed.`);
if (!(tests >= floors.tests)) problems.push(`Only ${tests} tests ran; the floor is ${floors.tests}.`);
const all = summary(total);
for (const kind of ['lines', 'branches', 'functions']) {
  if (!(all[kind] >= floors.global[kind])) problems.push(`Coverage of ${kind} is ${all[kind].toFixed(2)} %; the floor is ${floors.global[kind]} %.`);
}
for (const [name, floor] of Object.entries(floors.files)) {
  const f = files[name];
  if (!f) {
    problems.push(`${name} has a floor and no coverage: was the file removed?`);
    continue;
  }
  const s = summary(f);
  for (const kind of ['lines', 'branches', 'functions']) {
    if (!(s[kind] >= floor[kind])) problems.push(`${name}: coverage of ${kind} is ${s[kind].toFixed(2)} %; the floor is ${floor[kind]} %.`);
  }
}
for (const name of Object.keys(files)) if (!(name in floors.files)) problems.push(`${name} has no floor in tests/floors.json: add the one it measures.`);

console.log(`tests ${tests} (floor ${floors.tests}), and ${parity} of parity; lines ${all.lines.toFixed(2)} %, branches ${all.branches.toFixed(2)} %, functions ${all.functions.toFixed(2)} %`);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
