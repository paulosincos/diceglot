/**
 * 2,000 rolls of random formulas of the Dice Roller notation, recorded in fixtures/obsidiandiceroller/recorded.json from
 * the engine diceglot started from. Each one stays the same: the formula, the seed, how many numbers it took, the total,
 * the breakdown, the highlight and the notes, or the code of the error. A guard against regressions, like
 * parity-diceroller.test.ts. Safeguard S11 (docs/safeguards.md): the file does not change to make a test pass.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createEngine, obsidiandiceroller, random } from '../src/index.ts';

interface Recorded {
  names: Record<string, number | string>;
  rolls: [formula: string, seed: number, ...rest: unknown[]][];
}

const { names, rolls } = JSON.parse(readFileSync(new URL('./fixtures/obsidiandiceroller/recorded.json', import.meta.url), 'utf8')) as Recorded;

const engine = createEngine({
  notation: obsidiandiceroller,
  resolve: (name) => {
    const found = Object.hasOwn(names, name) ? names[name] : undefined;
    return typeof found === 'string' ? { formula: found, notation: 'obsidiandiceroller' } : found;
  },
});

/**
 * The total to compare. JavaScript leaves the last digits of a power to each version of V8, and Node 24 gives another last
 * digit than Node 22, which recorded the file. So a total of a formula with `^` that is this close is the recorded one.
 */
const sameTotal = (formula: string, now: unknown, before: unknown): unknown =>
  formula.includes('^') && typeof now === 'number' && typeof before === 'number' && Math.abs(now - before) <= Math.abs(before) * 1e-12 ? before : now;

test('every recorded roll is the same', () => {
  const wrong: string[] = [];
  for (const row of rolls) {
    const [formula, seed] = row;
    const got = engine.tryRoll(formula, { random: random.seeded(seed, 'mulberry32') });
    const now = got.ok
      ? [formula, seed, got.draws.length, sameTotal(formula, got.value.kind === 'number' && got.value.value, row[3]), got.breakdown, got.highlight, ...(got.notes.length > 0 ? [got.notes.map((note) => note.text)] : [])]
      : [formula, seed, got.error.code];
    if (JSON.stringify(now) !== JSON.stringify(row)) wrong.push(`${JSON.stringify(row)} is now ${JSON.stringify(now)}`);
  }
  assert.equal(rolls.length, 2000);
  assert.deepEqual(wrong.slice(0, 5), []);
});
