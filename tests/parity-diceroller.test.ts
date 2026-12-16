/**
 * Pins the Dice Roller notation to what it did, recorded in
 * fixtures/parity-diceroller.json (commit 9f1cc26) and
 * fixtures/parity-diceroller-more.json (commit 9839e54). A guard against
 * regressions, not parity with Dice Roller (see parity-diceroller-source.test.ts):
 * only the formulas a task of the parity plan changes are recorded again.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { roll } from '../src/index.ts';
import type { Outcome } from '../src/index.ts';

interface Result {
  /** Infinity and NaN are recorded as text, since JSON has no such numbers. */
  value: number | string;
  breakdown: string;
  highlight: Outcome['highlight'];
  notes?: string[];
}

interface ParityFile {
  names: Record<string, number | string>;
  cases: { formula: string; roll20?: 'same' | 'changed' | 'invalid'; runs: (Result & { seed: number })[]; average?: Result }[];
  errors: { formula: string; error: string }[];
}

const files: Record<string, number> = { 'parity-diceroller.json': 90, 'parity-diceroller-more.json': 450 };
const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as ParityFile;

/** The random source each recorded run was made with. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The Dice Roller notation, with a text name read as a saved formula of its own notation. */
function tryRoll(formula: string, options: { random: () => number; resolve: (name: string) => number | string | undefined; average?: boolean }) {
  const resolve = (name: string) => {
    const found = options.resolve(name);
    return typeof found === 'string' ? { formula: found, notation: 'diceroller' as const } : found;
  };
  return roll(formula, { notation: 'diceroller', random: options.random, resolve, average: options.average });
}

function seen(outcome: Outcome): Result {
  assert.equal(outcome.value.kind, 'number');
  const result: Result = {
    // `+ 0` turns a -0 total into 0, as JSON recorded it.
    value: (outcome.value.kind === 'number' ? outcome.value.value : NaN) + 0,
    breakdown: outcome.breakdown,
    highlight: outcome.highlight,
  };
  if (outcome.notes.length > 0) result.notes = outcome.notes.map((note) => note.text);
  return result;
}

/** A recorded `"Infinity"` or `"NaN"` is the number the engine gives. */
const decoded = (r: Result): Result => (typeof r.value === 'string' ? { ...r, value: Number(r.value) } : r);

/**
 * The text a recorded error has now. The engine no longer says where a name can be
 * found, because that depends on the program that uses them: `unknownName` is the one text that differs.
 */
const SAVED_OR_FIELD = /^(".*") is not a saved formula or a number field of this note\.$/;
const expectedError = (text: string): string => text.replace(SAVED_OR_FIELD, '$1 is not a known name.');

for (const [file, minimum] of Object.entries(files)) {
  const parity = read(file);
  const resolve = (name: string) => parity.names[name];

  test(`${file} has the cases and errors it should`, () => {
    assert.ok(parity.cases.length >= minimum);
    assert.ok(parity.errors.length > 0);
  });

  for (const c of parity.cases) {
    test(`Dice Roller notation: ${c.formula}`, () => {
      for (const run of c.runs) {
        const rolled = tryRoll(c.formula, { random: seeded(run.seed), resolve });
        assert.ok('outcome' in rolled, `seed ${run.seed}: ${'error' in rolled ? rolled.error.text : ''}`);
        const { seed, ...expected } = run;
        assert.deepEqual(seen(rolled.outcome), decoded(expected), `seed ${seed}`);
      }
      if (c.average) {
        const rolled = tryRoll(c.formula, { random: seeded(1), resolve, average: true });
        assert.ok('outcome' in rolled, `average: ${'error' in rolled ? rolled.error.text : ''}`);
        assert.deepEqual(seen(rolled.outcome), decoded(c.average), 'average');
      }
    });
  }

  for (const c of parity.errors) {
    test(`Dice Roller notation refuses: ${JSON.stringify(c.formula)}`, () => {
      const rolled = tryRoll(c.formula, { random: seeded(1), resolve });
      assert.deepEqual('error' in rolled ? { error: rolled.error.text } : rolled, { error: expectedError(c.error) });
    });
  }
}
