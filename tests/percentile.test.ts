/** `bonus` and `penalty`, and `ctx.throwDice`, which they are made with. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random } from './all.ts';
import type { DieRequest, FunctionContext, RollFunction } from './all.ts';

const engine = createEngine({ notation: plain });
/** The random numbers of ten-sided dice, by the position of their faces from 0. */
const tenths = (...positions: number[]) => random.sequence(positions.map((position) => position / 10 + 0.05));
const roll = (formula: string, ...positions: number[]) => engine.roll(formula, { random: tenths(...positions) });

test('bonus takes the lowest of the tens and penalty the highest, and the others are dropped', () => {
  const low = roll('bonus(1)+2', 7, 4, 3);
  assert.equal(low.total, 45);
  assert.equal(low.breakdown, 'bonus(1)[70d, 40, 3]+2');
  assert.deepEqual(low.dice.map((die) => [die.value, die.kept, die.min, die.max, die.origin]), [[70, false, 0, 90, 'function'], [40, true, 0, 90, 'function'], [3, true, 0, 9, 'function']]);
  assert.deepEqual(low.dice[2].faces, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(roll('penalty(1)', 7, 4, 3).total, 73);
  assert.equal(roll('bonus(2)', 7, 4, 1, 3).total, 13);
  assert.equal(roll('penalty(2)', 1, 4, 8, 3).total, 83);
});

test('00 and 0 are 100, the worst roll and not the best', () => {
  const low = roll('bonus(1)', 0, 4, 0);
  assert.deepEqual([low.total, low.breakdown], [40, 'bonus(1)[0d, 40, 0]']);
  const high = roll('penalty(1)', 0, 9, 0);
  assert.deepEqual([high.total, high.highlight, high.breakdown], [100, 'max', 'penalty(1)[0, 90d, 0]']);
  assert.deepEqual([roll('bonus(1)', 0, 0, 1).total, roll('bonus(1)', 0, 0, 1).highlight], [1, 'min']);
  // A 0 on one die is no critical failure.
  assert.equal(roll('bonus(1)', 0, 5, 7).highlight, null);
  // On a tie, the first one stays.
  assert.equal(roll('bonus(1)', 4, 4, 2).breakdown, 'bonus(1)[40, 40d, 2]');
});

test('every pair of tens and every unit give the odds of the game', () => {
  let low = 0;
  let high = 0;
  for (let i = 0; i < 1000; i++) {
    const faces = [Math.floor(i / 100), Math.floor(i / 10) % 10, i % 10];
    const [a, b] = [faces[0], faces[1]].map((tens) => tens * 10 + faces[2] || 100);
    low += roll('bonus(1)', ...faces).total as number;
    high += roll('penalty(1)', ...faces).total as number;
    assert.equal(roll('bonus(1)', ...faces).total, Math.min(a, b));
    assert.equal(roll('penalty(1)', ...faces).total, Math.max(a, b));
  }
  // The average of the engine is the real one.
  const average = (formula: string): number => engine.roll(formula, { average: true }).total as number;
  assert.ok(Math.abs(average('bonus(1)') - low / 1000) < 1e-9);
  assert.ok(Math.abs(average('penalty(1)') - high / 1000) < 1e-9);
  assert.ok(average('bonus(2)') < average('bonus(1)') && average('penalty(2)') > average('penalty(1)'));
});

test('the number of dice goes from 1 to 10', () => {
  for (const formula of ['bonus(0)', 'penalty(11)', 'bonus(1.5)']) {
    const result = engine.tryRoll(formula);
    assert.equal(result.ok ? null : result.error.code, 'argInteger', formula);
  }
  for (const formula of ['bonus()', 'bonus(1, 2)']) assert.equal(engine.tryRoll(formula).ok, false, formula);
  assert.equal(engine.roll('penalty(10)').dice.length, 12);
});

test('dice from outside are asked for together, with the numbers on their faces', () => {
  const asked: DieRequest[][] = [];
  const out = engine.roll('penalty(1)', { rollDice: (dice) => (asked.push([...dice]), [10, 3, 6]) });
  assert.equal(out.total, 95);
  assert.deepEqual(asked.map((group) => group.map((die) => [die.sides, die.min, die.max, die.faces?.[1], die.reason])), [[[10, 0, 90, 10, 'throw'], [10, 0, 90, 10, 'throw'], [10, 0, 9, 1, 'throw']]]);
  assert.deepEqual(out.dice.map((die) => die.thrownIds), [[0], [1], [2]]);
  assert.equal(engine.roll('penalty(1)', { random: random.sequence(out.draws) }).text, out.text);
});

test('an edit keeps the dice of a part that did not change', () => {
  const out = roll('bonus(1)+2', 7, 4, 3);
  const parts = engine.edit(out);
  assert.deepEqual(parts[0].dice?.map((die) => [die.die, die.rolls]), [['d[0,10,20,30,40,50,60,70,80,90]', [70]], ['d[0,10,20,30,40,50,60,70,80,90]', [40]], ['d[0,1,2,3,4,5,6,7,8,9]', [3]]]);
  const again = engine.roll([parts[0], { op: '+', text: '5' }]);
  assert.equal(again.total, 48);
  assert.deepEqual(again.dice.map((die) => [die.value, die.kept, die.reused]), [[70, false, true], [40, true, true], [3, true, true]]);
});

test('without the details the roll is the same', () => {
  const out = engine.roll('bonus(1)', { random: tenths(7, 4, 3), detail: 'none' });
  assert.deepEqual([out.total, out.breakdown, out.dice.length], [43, 'bonus(1)[70d, 40, 3]', 0]);
  const more = createEngine({ notation: plain, functions: { add: { luck: { args: { min: 0, max: 0 }, evaluate: (_, ctx) => ctx.rollDie(10) } } } });
  assert.equal(more.roll('luck()', { random: tenths(6), detail: 'none' }).breakdown, 'luck()[7]');
});

const withDice = (evaluate: (ctx: FunctionContext) => ReturnType<Extract<RollFunction, { evaluate: unknown }>['evaluate']>) => createEngine({ notation: plain, functions: { add: { f: { args: { min: 0, max: 0 }, evaluate: (_, ctx) => evaluate(ctx) } } } });

test('throwDice: a die that is in no result is dropped, and with a number every die counts', () => {
  const best = withDice((ctx) => {
    const [a, b] = ctx.throwDice([10, 10]);
    const die = a.value >= b.value ? a : b;
    return { items: [{ value: { kind: 'number', value: die.value }, dice: [die] }] };
  });
  assert.deepEqual([best.roll('f()', { random: tenths(2, 9) }).breakdown, best.roll('f()', { random: tenths(2, 9) }).highlight], ['f()[3d, 10]', null]);
  const sum = withDice((ctx) => ctx.throwDice([10, [5, 7]]).reduce((total, die) => total + die.value, 0));
  assert.deepEqual([sum.roll('f()', { random: tenths(2, 9) }).total, sum.roll('f()', { random: tenths(2, 9) }).breakdown], [10, 'f()[3, 7]']);
});

test('throwDice counts in the limits, and refuses a die with no faces', () => {
  const dice = (faces: readonly (number | readonly number[])[]) => withDice((ctx) => ctx.throwDice(faces).length);
  const code = (faces: readonly (number | readonly number[])[], limit = 100): string | null => {
    const result = dice(faces).tryRoll('f()', { limits: { dice: limit } });
    return result.ok ? null : result.error.code;
  };
  assert.equal(code([6, 6, 6], 3), null);
  assert.equal(code([6, 6, 6, 6], 3), 'tooManyDice');
  assert.equal(code(Array.from({ length: 2 }, () => 6), 1), 'tooManyDice');
  for (const bad of [0, 1.5, [], [1, NaN]]) assert.equal(code([bad]), 'noFaces', JSON.stringify(bad));
  assert.equal(dice([]).roll('f()').total, 0);
  // A die of one face is not thrown.
  const one = dice([1, [4]]).roll('f()', { rollDice: () => assert.fail('rollDice was called') });
  assert.deepEqual(one.dice.map((die) => [die.value, die.thrownIds]), [[1, []], [4, []]]);
  assert.deepEqual(dice([[4]]).edit(dice([[4]]).roll('f()'))[0].dice?.map((die) => die.die), ['d[4-4]']);
});
