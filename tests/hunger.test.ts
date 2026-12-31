/** `hunger`: a test with Hunger dice. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random } from './all.ts';
import { english, faces } from './helpers.ts';

const engine = createEngine({ notation: plain });
const roll = (formula: string, ...shown: number[]) => engine.roll(formula, { random: random.sequence(faces(10, ...shown)) });
/** The successes, the highlight and the notes. */
const said = (formula: string, ...shown: number[]) => {
  const { total, highlight, notes } = roll(formula, ...shown);
  return [total, highlight, notes.map(({ code }) => code)];
};

test('each die of 6 or more is a success, and each pair of 10 is worth four', () => {
  assert.deepEqual(said('hunger(4d10, 2d10)', 6, 5, 9, 1, 8, 2), [3, null, []]);
  assert.deepEqual(said('hunger(4d10, 2d10)', 10, 5, 3, 2, 4, 2), [1, null, []]);
  assert.deepEqual(said('hunger(4d10, 2d10)', 10, 10, 7, 2, 4, 2), [5, 'max', ['criticalSuccess']]);
  // A third 10 is one success more, and a fourth makes another pair.
  assert.deepEqual(said('hunger(4d10, 2d10)', 10, 10, 10, 2, 4, 2), [5, 'max', ['criticalSuccess']]);
  assert.deepEqual(said('hunger(4d10, 2d10)', 10, 10, 10, 10, 4, 2), [8, 'max', ['criticalSuccess']]);
});

test('a critical with a 10 of Hunger is a messy one', () => {
  assert.deepEqual(said('hunger(4d10, 2d10)', 10, 7, 3, 2, 10, 4), [5, 'mixed', ['messyCritical']]);
  assert.deepEqual(said('hunger(1d10, 2d10)', 3, 10, 10), [4, 'mixed', ['messyCritical']]);
  assert.deepEqual(said('hunger(2d10, 1d10)', 10, 10, 10), [5, 'mixed', ['messyCritical']]);
  // One 10 alone is no critical.
  assert.deepEqual(said('hunger(1d10, 1d10)', 7, 10), [2, null, []]);
});

test('a failure with a 1 of Hunger is a bestial one', () => {
  assert.deepEqual(said('hunger(2d10, 2d10)', 5, 2, 1, 3), [0, 'min', ['bestialFailure']]);
  // The 1 of a normal die is nothing.
  assert.deepEqual(said('hunger(2d10, 2d10)', 1, 1, 2, 3), [0, null, []]);
  // With a success and no difficulty, nobody knows if it failed.
  assert.deepEqual(said('hunger(2d10, 2d10)', 6, 2, 1, 3), [1, null, []]);
});

test('the difficulty says what fails', () => {
  assert.deepEqual(said('hunger(2d10, 2d10, 2)', 6, 2, 1, 3), [1, 'min', ['bestialFailure']]);
  assert.deepEqual(said('hunger(2d10, 2d10, 2)', 6, 7, 1, 3), [2, null, []]);
  // A critical that does not reach it is a failure like any other.
  assert.deepEqual(said('hunger(2d10, 2d10, 5)', 10, 10, 2, 3), [4, null, []]);
  assert.deepEqual(said('hunger(1d10, 3d10, 5)', 10, 10, 1, 3), [4, 'min', ['bestialFailure']]);
  assert.deepEqual(said('hunger(2d10, 2d10, 4)', 10, 2, 10, 1), [4, 'mixed', ['messyCritical']]);
  for (const wrong of ['0', '1.5', '101']) {
    assert.throws(() => roll(`hunger(1d10, 1d10, ${wrong})`, 2, 3), { message: english('argInteger', { index: 3, name: 'hunger', min: 1, max: 100 }) });
  }
});

test('a target in an argument marks the dice', () => {
  const { breakdown, total, dice } = roll('hunger(4d10>=6, 2d10>=6)', 10, 7, 3, 2, 10, 4);
  assert.equal(breakdown, 'hunger([10*, 7*, 3, 2], [10*, 4])');
  assert.equal(total, 5);
  assert.deepEqual(dice.map((die) => die.success), [true, true, false, false, true, false]);
  assert.equal(roll('hunger(4d10, 2d10)', 10, 7, 3, 2, 10, 4).breakdown, 'hunger([10, 7, 3, 2], [10, 4])');
  // What is written counts: another target, or something added to the successes.
  assert.deepEqual(said('hunger(2d10>=8, 1d10>=8)', 7, 8, 9), [2, null, []]);
  assert.deepEqual(said('hunger(2d10>=6+1, 1d10)', 7, 2, 3), [2, null, []]);
  // Also when the successes are as many as the faces add up to.
  for (let face = 1; face <= 10; face++) assert.deepEqual(said('hunger(1d10>=6+1, 1d10)', face, 5), [face >= 6 ? 2 : 1, null, []], `${face}`);
  assert.deepEqual(said('hunger(2d10>=1, 1d10)', 1, 1, 5), [2, null, []]);
});

test('the difficulty is read before the dice are thrown', async () => {
  const thrown: number[] = [];
  const rollDice = (dice: readonly unknown[]) => {
    thrown.push(dice.length);
    return dice.map(() => 7);
  };
  const wrong = await engine.tryRollAsync('hunger(4d10, 2d10, 0)', { rollDice });
  assert.ok(!wrong.ok && wrong.error.code === 'argInteger');
  assert.deepEqual(thrown, []);
  const right = await engine.rollAsync('hunger(4d10, 2d10, 3)', { rollDice });
  assert.deepEqual([right.total, right.breakdown, thrown], [6, 'hunger([7, 7, 7, 7], [7, 7], 3)', [4, 2]]);
});

test('with a target or with none, the successes are the same', () => {
  // A die that explodes with penetration is worth 1 less than its face.
  assert.deepEqual(said('hunger(1d10!p, 1d10)', 10, 6, 2), said('hunger(1d10!p10>=6, 1d10)', 10, 6, 2));
  for (let a = 1; a <= 10; a++) for (let b = 1; b <= 10; b++) for (let c = 1; c <= 10; c++) assert.deepEqual(said('hunger(2d10, 1d10)', a, b, c), said('hunger(2d10>=6, 1d10>=6)', a, b, c));
});

test('one of the two can have no dice, but not both', () => {
  assert.deepEqual(said('hunger(2d10, 0d10)', 10, 10), [4, 'max', ['criticalSuccess']]);
  assert.deepEqual(said('hunger(0d10, 2d10)', 1, 3), [0, 'min', ['bestialFailure']]);
  assert.deepEqual(said('hunger(2d10>=6, 0d10>=6)', 1, 6), [1, null, []]);
  assert.throws(() => roll('hunger(0d10, 0d10)'), { message: english('needsDice', { name: 'hunger' }) });
});

test('it refuses what is not d10, a bonus, and the average', () => {
  const zero = { random: () => 0 };
  for (const formula of ['hunger(4d6, 2d10)', 'hunger(4d10, 1d100)']) assert.throws(() => engine.roll(formula, zero), { message: english('onlyD10', { name: 'hunger' }) }, formula);
  for (const formula of ['hunger(4, 2d10)', 'hunger(4d10, 2)']) assert.throws(() => engine.roll(formula, zero), { message: english('needsDice', { name: 'hunger' }) }, formula);
  for (const formula of ['hunger(4d10+1, 2d10)', 'hunger(4d10, 2d10-1d10)', 'hunger(4d10, 2d10*2)']) assert.throws(() => engine.roll(formula, zero), { message: english('notParts', { name: 'hunger' }) }, formula);
  assert.throws(() => engine.roll('hunger(4d10, 2d10)', { average: true }), { message: english('noAverage') });
  for (const formula of ['hunger(4d10)', 'hunger(4d10, 2d10, 3, 1)']) assert.equal(engine.tryRoll(formula, zero).ok, false, formula);
});

test('a bonus is refused in a group and in a function too, and so are successes added to faces', () => {
  const refused = { message: english('notParts', { name: 'hunger' }) };
  for (const formula of ['max(2d10+3, 0)', '{2d10+3, 0}', 'repeat(1, 2d10+3)', '{2d10*2, 0}', 'max(0*2d10, 0)', '{2d10>=6+1d10, 0}', 'max(2d10>=6+1d10, 0)', 'hunger(1d10, 1d10)']) {
    for (const face of [1, 7, 10]) assert.throws(() => roll(`hunger(${formula}, 1d10)`, face, face, face, face), refused, `${formula} ${face}`);
  }
  // With nothing added to them, they are dice like any other.
  for (const formula of ['max(2d10, 0)', '{1d10, 1d10}', 'repeat(2, 1d10)', 'each(2d10)', '{2d10, 0}', 'max(2d10>=6, 0)', '{2d10}>=6', '{1d10>=6, 1d10}']) {
    assert.deepEqual(said(`hunger(${formula}, 1d10)`, 10, 10, 2), [4, 'max', ['criticalSuccess']], formula);
  }
  // After a target, what is added is successes.
  assert.deepEqual(said('hunger({2d10>=6+1, 0}, 1d10)', 7, 2, 3), [2, null, []]);
});

test('a die that is dropped does not count, and a bonus goes outside', () => {
  assert.deepEqual(said('hunger(3d10kh2, 1d10)', 10, 6, 10, 2), [4, 'max', ['criticalSuccess']]);
  assert.deepEqual(said('hunger(2d10, 1d10)+1', 7, 2, 3), [2, null, []]);
  // Dice written apart are still dice.
  assert.deepEqual(said('hunger(2d10+1d10, 1d10)', 10, 2, 10, 3), [4, 'max', ['criticalSuccess']]);
});

test('the trace keeps the two kinds of dice apart, and the roll can be replayed', () => {
  const out = roll('hunger(2d10, 1d10)', 7, 2, 10);
  assert.ok(out.trace?.kind === 'call');
  assert.deepEqual(out.trace.args.map(({ evaluations }) => evaluations.map((node) => node.kind === 'dice' && node.dice.length)), [[2], [1]]);
  assert.equal(engine.roll('hunger(2d10, 1d10)', { random: random.sequence(out.draws) }).text, out.text);
});
