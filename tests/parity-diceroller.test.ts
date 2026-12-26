/**
 * Pins the Dice Roller notation to what it did, recorded in
 * fixtures/parity-diceroller.json (the results of Dice Rolls 0.3.0) and
 * fixtures/parity-diceroller-more.json (this notation on 2026-12-15). A guard against
 * regressions, not parity with Dice Roller (see parity-diceroller-source.test.ts):
 * a formula is recorded again only when parity with Dice Roller asks for another result.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { tryRoll as roll } from './all.ts';
import type { Outcome } from './all.ts';

interface Result {
  value: number;
  breakdown: string;
  highlight: Outcome['highlight'];
  notes?: string[];
}

interface ParityFile {
  names: Record<string, number | string>;
  cases: { formula: string; runs: (Result & { seed: number })[]; average?: Result }[];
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
    return typeof found === 'string' ? { formula: found, notation: 'obsidiandiceroller' as const } : found;
  };
  return roll(formula, { notation: 'obsidiandiceroller', random: options.random, resolve, average: options.average });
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

/** How many cases and errors ran, by file, checked at the end. */
const ran: Record<string, { cases: number; errors: number }> = {};
const expected: Record<string, { cases: number; errors: number }> = {};

for (const [file, minimum] of Object.entries(files)) {
  const parity = read(file);
  ran[file] = { cases: 0, errors: 0 };
  expected[file] = { cases: parity.cases.length, errors: parity.errors.length };
  const resolve = (name: string) => parity.names[name];

  test(`${file} has the cases and errors it should`, () => {
    assert.ok(parity.cases.length >= minimum);
    assert.ok(parity.errors.length > 0);
  });

  for (const c of parity.cases) {
    test(`Dice Roller notation: ${c.formula}`, () => {
      ran[file].cases++;
      for (const run of c.runs) {
        const rolled = tryRoll(c.formula, { random: seeded(run.seed), resolve });
        assert.ok(rolled.ok, `seed ${run.seed}: ${rolled.ok ? '' : rolled.error.text}`);
        const { seed, ...expected } = run;
        assert.deepEqual(seen(rolled), expected, `seed ${seed}`);
      }
      if (c.average) {
        const rolled = tryRoll(c.formula, { random: seeded(1), resolve, average: true });
        assert.ok(rolled.ok, `average: ${rolled.ok ? '' : rolled.error.text}`);
        assert.deepEqual(seen(rolled), c.average, 'average');
      }
    });
  }

  for (const c of parity.errors) {
    test(`Dice Roller notation refuses: ${JSON.stringify(c.formula)}`, () => {
      ran[file].errors++;
      const rolled = tryRoll(c.formula, { random: seeded(1), resolve });
      assert.deepEqual(rolled.ok ? rolled : { error: rolled.error.text }, { error: c.error });
    });
  }
}

test('every case and error of every file ran', () => {
  assert.deepEqual(ran, expected);
});
