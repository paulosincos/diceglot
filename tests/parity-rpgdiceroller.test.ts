/**
 * Parity with the library RPG Dice Roller. `scripts/record-rpg-dice-roller.mjs` recorded what it gives: the total and
 * how many random numbers it takes, with the same numbers that we use here.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { tryRoll } from './all.ts';
import type { TryRollResult } from './all.ts';

interface Fixture {
  cases: [formula: string, seed: number, draws: number, total: number][];
  refused: string[];
  differences: { formula: string; seed: number; library: number | string; here: number | string | null; why: string }[];
}
const fixture = JSON.parse(readFileSync(new URL('./fixtures/rpgdiceroller/recorded.json', import.meta.url), 'utf8')) as Fixture;

/** The random numbers of a seed, as in the script that recorded the cases. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

const roll = (formula: string, seed: number): TryRollResult => tryRoll(formula, { notation: 'rpgdiceroller', random: numbers(seed) });

/** The library rounds a total to two decimals. A total of many digits has the error of the last one too. */
const close = (ours: number | null, theirs: number): boolean => ours !== null && Math.abs(ours - theirs) <= 0.00501 + Math.abs(theirs) * 1e-12;

test('every recorded roll has the same total, with the same random numbers', () => {
  assert.ok(fixture.cases.length > 1900);
  const wrong: string[] = [];
  for (const [formula, seed, draws, total] of fixture.cases) {
    const got = roll(formula, seed);
    if (!got.ok) wrong.push(`${formula}: ${got.error.text}`);
    else if (!close(got.total, total) || got.draws.length !== draws) wrong.push(`${formula} (seed ${seed}): ${got.total} with ${got.draws.length} draws; the library gives ${total} with ${draws}`);
  }
  assert.deepEqual(wrong, []);
});

test('what the library refuses is refused', () => {
  assert.ok(fixture.refused.length > 130);
  assert.deepEqual(
    fixture.refused.filter((formula) => roll(formula, 1).ok),
    [],
  );
});

test('the differences are the ones we chose, and each one is still a difference', () => {
  for (const { formula, seed, library, here, why } of fixture.differences) {
    const got = roll(formula, seed);
    if (typeof here === 'string') {
      assert.ok(!got.ok && got.error.code === here, `${formula}: ${why}`);
      continue;
    }
    assert.ok(got.ok, `${formula}: ${why}`);
    if (typeof here === 'number') assert.equal(got.total, here, `${formula}: ${why}`);
    // `here` is null when what matters is that we read it.
    if (here === null) assert.equal(typeof library, 'string', formula);
    else assert.notEqual(got.total, library, formula);
  }
});
