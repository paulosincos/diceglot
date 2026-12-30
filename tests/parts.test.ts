/**
 * The parts that a function gets, in a notation whose sort changes the order of the dice, and where a count below zero is
 * subtracted. The two are in the contract of a notation, and the plain one of the tests has neither.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random } from './all.ts';
import type { Build, Notation } from '../src/index.ts';
import type { RollFunction, RolledItem } from '../src/functions/types.ts';
import { faces } from './helpers.ts';

/** The plain notation, with `sorts: 'dice'` and `negativeCount: 'subtract'` in every term of dice. */
const other: Notation = {
  ...plain,
  name: 'other',
  read(text, context) {
    const dice: Build['dice'] = (input) =>
      context.build.dice({ ...input, negativeCount: 'subtract', steps: input.steps?.map((step) => (step.type === 'sort' ? { ...step, sorts: 'dice' as const } : step)) });
    const build = new Proxy(context.build, { get: (target, name) => (name === 'dice' ? dice : (Reflect.get(target, name, target) as unknown)) });
    return plain.read(text, { ...context, build });
  },
};
let seen: RolledItem[] = [];
const spy: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate([arg]) {
    seen = arg.roll().parts ?? [];
    return { items: seen };
  },
};
const engine = createEngine({ notation: other, functions: { add: { spy } } });
const roll = (formula: string, ...draws: number[][]) => engine.roll(formula, { random: random.sequence(draws.flat()) });

test('the 1 of an explosion is no natural 1, also when the notation sorts the dice', () => {
  for (const sort of ['', 'sa', 'sd']) {
    const trait = roll(`wild(1d8!${sort}, 1d6!)`, faces(8, 8, 1), faces(6, 1));
    assert.deepEqual([trait.totals, trait.highlight, trait.notes], [[9], null, []], sort);
    const wild = roll(`wild(1d8!, 1d6!${sort})`, faces(8, 1), faces(6, 6, 1));
    assert.deepEqual([wild.totals, wild.highlight, wild.notes], [[7], null, []], sort);
    // A die that was written with a 1 still counts.
    assert.equal(roll(`wild(1d8!${sort}, 1d6!${sort})`, faces(8, 1), faces(6, 1)).highlight, 'min', sort);
  }
});

test('the first die of a part is never an extra: in dice, in a list and in a group', () => {
  const first = (formula: string, ...draws: number[]) => {
    roll(`spy(${formula})`, faces(6, ...draws));
    return seen.map(({ dice }) => dice.map((die) => die.natural));
  };
  assert.deepEqual(first('1d6!sa', 6, 1), [[6, 1]]);
  assert.deepEqual(first('repeat(2, 1d6!sa)', 6, 1, 6, 2), [[6, 1], [6, 2]]);
  assert.deepEqual(first('{1d6!sa, 1d6!sa}', 6, 1, 6, 2), [[6, 1], [6, 2]]);
});

test('dice that are subtracted are subtracted in the parts too', () => {
  const draws = faces(6, 2, 5);
  assert.equal(roll('(1-3)d6', draws).total, -7);
  assert.deepEqual(roll('each((1-3)d6)', draws).totals, [-2, -5]);
  assert.deepEqual(roll('each({(1-3)d6})', draws).totals, [-2, -5]);
  // Beside dice that are added, each die keeps its own sign.
  assert.deepEqual(roll('each((1-3)d6+1d6)', faces(6, 2, 5, 4)).totals, [-2, -5, 4]);
  assert.deepEqual(roll('each((1-2)d6!)', faces(6, 6, 3)).totals, [-9]);
  assert.deepEqual(roll('wild((1-3)d6, 1d6)', faces(6, 2, 5, 4)).totals, [-2, 4]);
});

test('hunger takes away the successes of dice that are subtracted, with a target and without one', () => {
  for (const target of ['', '>=6']) assert.equal(roll(`hunger((1-3)d10${target}, 1d10)`, faces(10, 7, 3, 8)).total, 0, target);
});
