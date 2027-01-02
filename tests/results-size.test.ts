/**
 * The size of a result and what a roll keeps in memory (Safeguard S30, Safeguard S31 and
 * Safeguard S28, docs/safeguards.md). The risk these tests watch is a `trace` that is big
 * even though the roll stays inside the limits: the heavy formulas below are the
 * largest ones that pass the default limits and the ceilings of `steps`, `output` and `results`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { BUILT_IN } from '../src/functions/registry.ts';
import { random, tryRoll } from './all.ts';
import type { FunctionContext, Outcome, RollOptions } from './all.ts';
import { fns } from './helpers.ts';

// `npm test` runs without --expose-gc: the flag is set here, and the function comes from a new context.
setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

const MB = 1024 * 1024;
const chain = (terms: number): string => Array(terms).fill('1').join('+');
/** The heaviest formula of its shape that passes the limits it is given: `repeat(k, max(repeat(k, 1+1+...)))` with a chain of 100 terms. */
const heavy = (k: number): string => `repeat(${k}, max(repeat(${k}, ${chain(100)})))`;

const CEILINGS = { steps: 1_000_000, output: 1_000_000, results: 1000 } as const;
/** The largest k that passes, found with `scripts/bench.mjs` (Node 22): one more fails with `tooManySteps` or `tooMuchOutput`. */
const AT_DEFAULTS = 22;
const AT_CEILINGS = 70;

const heap = (): number => {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
};

/** Rolls and gives the outcome, which has to be a success: to measure a failure says nothing. */
function worked(formula: string, options: RollOptions = {}): Outcome {
  const result = tryRoll(formula, { random: random.seeded(1), ...options });
  assert.ok(result.ok, result.ok ? '' : `${formula.slice(0, 60)}: ${result.error.code}`);
  return result;
}

/**
 * The heap that is alive when the evaluation is at its end, above what it was before the roll: `probe()` is the last
 * term, and when it runs, the parts of the formula that were rolled before it still hold whatever they keep for the tree.
 */
function liveHeap(formula: string, options: RollOptions): number {
  let alive = -1;
  const probe = { args: { min: 0, max: 0 }, evaluate: () => ((alive = heap()), 0) };
  const functions = fns([...BUILT_IN, ['probe', probe]] as never);
  const before = heap();
  worked(`${formula}+probe()`, { ...options, functions });
  assert.ok(alive >= 0, 'probe() did not run');
  return alive - before;
}

test('the heavy formulas are the largest that pass: one more gives tooManySteps or tooMuchOutput', () => {
  worked(heavy(AT_DEFAULTS));
  worked(heavy(AT_CEILINGS), { limits: CEILINGS });
  for (const [k, limits] of [[AT_DEFAULTS + 1, {}], [AT_CEILINGS + 1, CEILINGS]] as const) {
    const failed = tryRoll(heavy(k), { limits });
    assert.ok(!failed.ok && (failed.error.code === 'tooManySteps' || failed.error.code === 'tooMuchOutput'), `k = ${k}`);
  }
});

test('the heaviest results that pass the limits have at most 10 MB of JSON with detail full', () => {
  for (const [formula, options] of [[heavy(AT_DEFAULTS), {}], [heavy(AT_CEILINGS), { limits: CEILINGS }]] as const) {
    const out = worked(formula, { ...options, detail: 'full' });
    const size = JSON.stringify(out).length;
    assert.ok(size <= 10 * MB, `${size} characters`);
  }
});

test('the heaviest results with many dice have at most 10 MB of JSON with the default limits', () => {
  // The limit of steps lets 37 groups around the dice, and each one lists them again.
  const grouped = (depth: number): string => `${'{'.repeat(depth)}9999d6${'}'.repeat(depth)}`;
  for (const formula of ['9999d6', grouped(37)]) {
    const size = JSON.stringify(worked(formula, { detail: 'full' })).length;
    assert.ok(size <= 10 * MB, `${formula.length} characters of formula, ${size} of JSON`);
  }
  const more = tryRoll(grouped(38));
  assert.ok(!more.ok && more.error.code === 'tooManySteps');
});

test('the names that a function asks for keep the result within 10 MB of JSON, with many dice too', () => {
  const ask = (names: number, name: (i: number) => string) => ({ args: { min: 0, max: null }, evaluate: (_: unknown, ctx: FunctionContext) => (Array.from({ length: names }, (__, i) => ctx.resolve(name(i))), 1) });
  const long = (i: number): string => String(i).padEnd(MB, 'x');
  const cases: [string, ReturnType<typeof ask>, RollOptions['resolve']][] = [
    ['20 names of 1 MB', ask(20, long), () => 1],
    ['an error of 20 MB', ask(1, String), () => ({ error: 'x'.repeat(20 * MB) })],
    ['9 000 long formulas', ask(9000, String), (name) => ({ formula: name.padEnd(1000, '1'), notation: 'plain' })],
    ['what fits', ask(99, String), (name) => ({ formula: name.padEnd(990, '1'), notation: 'plain' })],
  ];
  for (const [what, own, resolve] of cases) {
    const size = JSON.stringify(worked(`own(1)+${'{'.repeat(25)}9999d6${'}'.repeat(25)}`, { detail: 'full', resolve, functions: fns([...BUILT_IN, ['own', own]] as never) })).length;
    assert.ok(size <= 10 * MB, `${what}: ${size} characters`);
  }
});

test('the heaviest formulas keep at most 200 MB alive with detail full, and 20 MB with detail none', () => {
  for (const [formula, options] of [[heavy(AT_DEFAULTS), {}], [heavy(AT_CEILINGS), { limits: CEILINGS }]] as const) {
    const full = liveHeap(formula, { ...options, detail: 'full' });
    assert.ok(full <= 200 * MB, `full: ${(full / MB).toFixed(1)} MB`);
    const none = liveHeap(formula, { ...options, detail: 'none' });
    assert.ok(none <= 20 * MB, `none: ${(none / MB).toFixed(1)} MB`);
  }
});

/** What one result of `10000d6` with `detail: 'none'` keeps, in bytes: the mean of 20 results kept at once. A function of its own, so nothing of an earlier measure is still alive. */
function measureRetained(): number {
  for (let i = 0; i < 5; i++) worked('10000d6', { detail: 'none' });
  const start = heap();
  const kept: Outcome[] = [];
  for (let i = 0; i < 20; i++) kept.push(worked('10000d6', { detail: 'none' }));
  const end = heap();
  assert.equal(kept.length, 20);
  return (end - start) / 20;
}

/** The median of three measures: one measure alone goes from -968 KB to 1 088 KB in the same roll. */
function retained(): number {
  const measures = [measureRetained(), measureRetained(), measureRetained()];
  return measures.sort((a, b) => a - b)[1];
}

test('a result of 10000d6 with detail none keeps at most 168 KB', () => {
  // 4 times 42 KB, which is what one roll of the engine that diceglot started from kept (about 30 KB by this method) plus the draws (one number for each die) and the text.
  const bytes = retained();
  assert.ok(bytes <= 168 * 1024, `${(bytes / 1024).toFixed(1)} KB`);
  // And the measure is not empty: the result keeps its draws at least, one number of 8 bytes for each die.
  assert.ok(bytes >= 80_000, `${(bytes / 1024).toFixed(1)} KB`);
});

test('with detail none a result has no tree, no texts and no dice, and the draws are all there', () => {
  const out = worked('10000d6', { detail: 'none' });
  assert.deepEqual([out.trace, out.texts, out.dice.length, out.draws.length], [null, [], 0, 10_000]);
});
