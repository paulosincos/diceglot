/**
 * The depth of the trace (Safeguard S29, docs/safeguards.md). A trace that is
 * too deep breaks `JSON.stringify` and `structuredClone` of the result, and
 * the roll has to stop it while it goes on. Each test has two seconds.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { tryRoll } from './all.ts';
import type { Outcome, Resolved, RollOptions } from './all.ts';
import { levelsOf } from './helpers.ts';

const chain = (terms: number): string => Array(terms).fill('1').join('+');
const zero = (): number => 0.5;

/** Rolls and gives the outcome, which has to work. */
function rolled(formula: string, options: RollOptions = {}): Outcome {
  const result = tryRoll(formula, { random: zero, ...options });
  assert.ok(result.ok, result.ok ? '' : result.error.text);
  return result;
}

/** A result that goes through JSON and through the structured clone of a Worker as it is. */
function travels(out: Outcome): void {
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
  assert.deepEqual(structuredClone(out), out);
}

/** The deepest level of objects of the trace by the count of D51, the `omitted` node being a level. */
function depthOf(out: Outcome): number {
  assert.ok(out.trace);
  return Math.max(...levelsOf(out.trace).map((level) => level.level));
}

/** Ten saved formulas, each one using the next. `wrap` makes the formula of one name from the name of the next one. */
function nested(wrap: (next: string) => string, last: string): (name: string) => Resolved | undefined {
  const formulas: Record<string, string> = {};
  for (let i = 0; i < 10; i++) formulas[`n${i}`] = i < 9 ? wrap(`n${i + 1}`) : last;
  return (name) => (name in formulas ? { formula: formulas[name], notation: 'plain' } : undefined);
}

/** A chain as long as a formula may be, with the name of the next formula at the start. */
const longest = (rest: string): string => `${rest}+${chain(Math.floor((1000 - rest.length - 1) / 2))}`;

/** Runs `work` and fails when it takes two seconds or more. */
function inTime<T>(work: () => T): T {
  const start = process.hrtime.bigint();
  const value = work();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 2000, `${ms} ms`);
  return value;
}

test('ten nested saved formulas, each a chain as long as it may be, give the same value with detail full and none, and no tooDeep', () => {
  const resolve = nested(longest, chain(499));
  const full = inTime(() => rolled('n0', { resolve, detail: 'full' }));
  const none = inTime(() => rolled('n0', { resolve, detail: 'none' }));
  assert.deepEqual(full.value, none.value);
  assert.equal(full.breakdown, none.breakdown);
  assert.ok(full.trace);
  assert.equal(none.trace, null);
});

test('a chain of 10 000 characters and ten nested saved formulas go through JSON and structuredClone', () => {
  const long = chain(4990);
  assert.ok(long.length <= 10_000);
  const alone = inTime(() => rolled(long, { limits: { length: 10_000 } }));
  inTime(() => travels(alone));
  const resolve = nested(longest, chain(499));
  const names = inTime(() => rolled('n0', { resolve }));
  inTime(() => travels(names));
});

test('the depth of the trace, in levels of objects, never goes past 1 000', () => {
  const resolve = nested(longest, chain(499));
  const cases: Outcome[] = [rolled(chain(4990), { limits: { length: 10_000 } }), rolled('n0', { resolve }), rolled(`-${'-'.repeat(98)}1`), rolled(`${'('.repeat(99)}1${')'.repeat(99)}`)];
  for (const out of cases) assert.ok(depthOf(out) <= 1000, `${depthOf(out)}`);
  // A chain this long reaches the edge: the node of the last level is left out.
  assert.equal(depthOf(cases[0]), 1000);
  assert.ok(levelsOf(cases[0].trace as NonNullable<Outcome['trace']>).some((level) => level.level === 1000 && level.node.kind === 'omitted'));
});

test('ten saved formulas, each with 99 abs( around the next one, go through JSON and structuredClone with detail full, and leave a node out', () => {
  const wrap = (next: string): string => `${'abs('.repeat(99)}${next}${')'.repeat(99)}`;
  const resolve = nested(wrap, '1');
  assert.equal(wrap('n1').length, 497);
  const out = inTime(() => rolled('n0', { resolve, detail: 'full' }));
  assert.deepEqual(out.value, { kind: 'number', value: 1 });
  inTime(() => travels(out));
  assert.ok(out.trace);
  const nodes = levelsOf(out.trace);
  assert.ok(nodes.some((level) => level.node.kind === 'omitted'));
  assert.ok(Math.max(...nodes.map((level) => level.level)) <= 1000);
  // The same roll without the tree gives the same value.
  assert.deepEqual(rolled('n0', { resolve, detail: 'none' }).value, out.value);
});
