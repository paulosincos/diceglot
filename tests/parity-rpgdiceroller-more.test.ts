/**
 * More parity with the library RPG Dice Roller (D109). In the first file, the first random number of a roll is always low,
 * so a die that opens a formula never shows a high face (C7). Here the numbers go over the whole range.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { tryRoll } from './all.ts';

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/rpgdiceroller/recorded-more.json', import.meta.url), 'utf8')) as { cases: [formula: string, seed: number, draws: number, total: number][] };

/** The random numbers of a seed, as in the script that recorded the cases. */
function numbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The library rounds a total to two decimals. A total of many digits has the error of the last one too. */
const close = (ours: number | null, theirs: number): boolean => ours !== null && Math.abs(ours - theirs) <= 0.00501 + Math.abs(theirs) * 1e-12;

test('every roll of the second file has the same total, with the same random numbers', () => {
  assert.ok(cases.length > 1900);
  const wrong: string[] = [];
  for (const [formula, seed, draws, total] of cases) {
    const got = tryRoll(formula, { notation: 'rpgdiceroller', random: numbers(seed) });
    if (!got.ok) wrong.push(`${formula}: ${got.error.text}`);
    else if (!close(got.total, total) || got.draws.length !== draws) wrong.push(`${formula} (seed ${seed}): ${got.total} with ${got.draws.length} draws; the library gives ${total} with ${draws}`);
  }
  assert.deepEqual(wrong, []);
});

test('the first number of the second file goes over the whole range', () => {
  const tenths = new Array<number>(10).fill(0);
  for (const [, seed, draws] of cases) if (draws > 0) tenths[Math.floor(numbers(seed)() * 10)]++;
  for (const [i, count] of tenths.entries()) assert.ok(count > 100, `${count} rolls start from ${i / 10}`);
});
