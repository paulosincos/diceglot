/** `RolledDie.counted`: what a function knows of how its dice made the value. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random } from './all.ts';
import { faces } from './helpers.ts';
import type { DiceModifier } from '../src/modifiers/types.ts';
import type { RollFunction, RolledItem } from '../src/functions/types.ts';

/** What `spy(...)` saw of its argument. */
let seen: RolledItem[] = [];
const spy: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate([arg]) {
    seen = arg.roll().items;
    return { items: seen };
  },
};
const fresh: RollFunction = {
  args: { min: 0, max: 0 },
  evaluate(_, ctx) {
    const dice = ctx.throwDice([10, 10]);
    return { items: [{ value: { kind: 'number', value: 1 }, dice }] };
  },
};
const points: DiceModifier = { takes: 'nothing', required: false, groups: false, average: false, apply: (dice) => dice.score((value) => value * 2) };
const engine = createEngine({ notation: plain, functions: { add: { spy, fresh } }, modifiers: { add: { points } } });
const counted = (formula: string, ...shown: number[]): boolean[] => {
  engine.roll(`spy(${formula})`, { random: random.sequence(faces(10, ...shown)) });
  return seen.flatMap(({ dice }) => dice.map((die) => die.counted));
};

test('dice that are added up are not counted', () => {
  assert.deepEqual(counted('2d10', 3, 7), [false, false]);
  assert.deepEqual(counted('3d10kh2', 3, 7, 1), [false, false, false]);
  assert.deepEqual(counted('{2d10, 1d10}kh1', 3, 7, 1), [false, false, false]);
  // `m` only marks the dice that repeat, and the total is still the sum.
  assert.deepEqual(counted('2d10m', 3, 3), [false, false]);
  assert.deepEqual(counted('fresh()', 3, 7), [false, false]);
});

test('a target counts each die it looked at, a success or not', () => {
  assert.deepEqual(counted('2d10>=6', 3, 7), [true, true]);
  assert.deepEqual(counted('2d10>=6f1', 1, 7), [true, true]);
  assert.deepEqual(counted('2d10>=6+1', 1, 7), [true, true]);
  assert.deepEqual(counted('{2d10, 1d10}>=6', 3, 7, 1), [true, true, true]);
  assert.deepEqual(counted('{2d10}>=6', 3, 7), [true, true]);
  assert.deepEqual(counted('2d10>=6+1d10', 3, 7, 5), [true, true, false]);
});

test('a die that is dropped is still of the count, and a function that counts by itself does not change its dice', () => {
  assert.deepEqual(counted('4d10kh2>=6', 7, 8, 9, 2), [true, true, true, true]);
  assert.deepEqual(seen[0].dice.map((die) => die.kept), [false, true, true, false]);
  assert.deepEqual(counted('hunger(2d10, 1d10)', 7, 2, 8), [false, false, false]);
  assert.deepEqual(counted('hunger(2d10>=6, 1d10)', 7, 2, 8), [true, true, false]);
});

test('the matches that are counted, and the points of a modifier, are not a sum either', () => {
  assert.deepEqual(counted('2d10mt', 3, 3), [true, true]);
  assert.deepEqual(counted('2d10points', 3, 7), [true, true]);
});
