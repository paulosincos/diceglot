/**
 * The dice of a result (`dice`), the faces drawn for each one (`rolls`), the
 * random numbers used (`draws`) and the option `detail`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILT_IN } from '../src/functions/registry.ts';
import { check, random, tryRoll } from './all.ts';
import type { FunctionContext, Outcome, RollOptions } from './all.ts';
import { faces, fns, unnamed } from './helpers.ts';

/** Rolls with the faces of dice of `sides` faces and gives the outcome. */
function rolled(formula: string, source: number[], options: RollOptions = {}, notation: string = 'plain'): Outcome {
  const result = tryRoll(formula, { notation, random: random.sequence(source), ...options });
  assert.ok(result.ok, result.ok ? '' : result.error.text);
  return result;
}

test('a reroll keeps the face it replaced: 2d6r1 with 1, 4, 5', () => {
  const { dice } = rolled('2d6r1', faces(6, 1, 4, 5));
  assert.equal(dice.length, 2);
  assert.deepEqual([dice[0].rolls, dice[0].natural, dice[0].rerolled], [[1, 4], 4, true]);
  assert.deepEqual([dice[1].rolls, dice[1].natural, dice[1].rerolled], [[5], 5, false]);
});

test('an explosion is a die of its own, and points to the die that exploded: 1d6! with 6, 3', () => {
  const { dice } = rolled('1d6!', faces(6, 6, 3));
  assert.equal(dice.length, 2);
  assert.deepEqual([dice[0].id, dice[0].from, dice[0].exploded, dice[0].rolls], [0, null, true, [6]]);
  assert.deepEqual([dice[1].id, dice[1].from, dice[1].exploded, dice[1].rolls], [1, 0, false, [3]]);
});

test('a compounding explosion is one die with every face: 1d6!! with 6, 3', () => {
  const { dice } = rolled('1d6!!', faces(6, 6, 3));
  assert.equal(dice.length, 1);
  assert.deepEqual([dice[0].rolls, dice[0].value, dice[0].natural, dice[0].exploded], [[6, 3], 9, 6, true]);
});

test('a die that is dropped is not kept: 4d6kh3 with 1, 3, 5, 1', () => {
  const out = rolled('4d6kh3', faces(6, 1, 3, 5, 1));
  assert.equal(out.breakdown, '[1, 3, 5, 1d]');
  assert.deepEqual(out.dice.map((die) => die.kept), [true, true, true, false]);
});

test('a die that counts is a success or a failure, and a critical one says so', () => {
  assert.deepEqual(rolled('3d6>4', faces(6, 1, 3, 5)).dice.map((die) => die.success), [false, false, true]);
  assert.deepEqual(rolled('3d6>4f1', faces(6, 1, 3, 5)).dice.map((die) => [die.success, die.failure]), [[false, true], [false, false], [true, false]]);
  assert.deepEqual(rolled('2d6cs>5', faces(6, 6, 2)).dice.map((die) => [die.criticalSuccess, die.criticalFailure]), [[true, false], [false, false]]);
  assert.deepEqual(rolled('2d6', faces(6, 6, 1)).dice.map((die) => [die.criticalSuccess, die.criticalFailure]), [[true, false], [false, true]]);
  assert.deepEqual(rolled('3d6m', faces(6, 2, 2, 5)).dice.map((die) => die.matched), [true, true, false]);
});

test('the modifier u draws again the dice that repeat: 4d6u in the Dice Roller notation', () => {
  const { dice } = rolled('4d6u', faces(6, 3, 3, 1, 2, 4), {}, 'obsidiandiceroller');
  assert.deepEqual(dice.map((die) => die.rolls), [[3], [3, 4], [1], [2]]);
  assert.deepEqual(dice.map((die) => die.unique), [false, true, false, false]);
});

test('a die of digits has one face, the digits read together, and a draw for each digit that is not 0', () => {
  const two = rolled('d66%', [...faces(6, 3), ...faces(6, 4)], {}, 'obsidiandiceroller');
  assert.equal(two.dice.length, 1);
  assert.deepEqual([two.dice[0].rolls, two.dice[0].natural, two.dice[0].min, two.dice[0].max], [[34], 34, 11, 66]);
  assert.equal(two.draws.length, 2);
  const three = rolled('d606%', [...faces(6, 5), ...faces(6, 4)], {}, 'obsidiandiceroller');
  assert.deepEqual(three.dice[0].rolls, [504]);
  assert.equal(three.draws.length, 2);
});

test('d66 without % is an ordinary die of 66 faces, in both notations', () => {
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    const out = rolled('d66', faces(66, 27), {}, notation);
    assert.equal(out.dice.length, 1);
    assert.deepEqual([out.dice[0].rolls, out.dice[0].min, out.dice[0].max], [[27], 1, 66], notation);
    assert.equal(out.draws.length, 1);
  }
});

test('d66% is not a die in the plain notation and with auto: endsEarly, read as plain, and the Dice Roller notation is suggested', () => {
  for (const notation of ['plain', 'auto'] as const) {
    const failed = tryRoll('d66%', { notation });
    assert.ok(!failed.ok, notation);
    assert.equal(failed.error.code, 'endsEarly');
    assert.equal(failed.notation, 'plain');
    assert.equal(failed.otherNotation, 'obsidiandiceroller');
  }
  assert.ok(check('d66%', { notation: 'obsidiandiceroller' }).ok);
});

test('a die a function rolls with ctx.rollDie is listed, with its origin', () => {
  const functions = fns([...BUILT_IN, ['f', { args: { min: 0, max: 0 }, evaluate: (_args: unknown, ctx: FunctionContext) => ctx.rollDie(6) }]] as never);
  const out = rolled('1d6+f()', [...faces(6, 2), ...faces(6, 5)], { functions });
  assert.deepEqual(out.dice.map((die) => [die.id, die.origin, die.rolls]), [[0, 'dice', [2]], [1, 'function', [5]]]);
  assert.deepEqual([out.dice[1].min, out.dice[1].max, out.dice[1].value, out.dice[1].kept], [1, 6, 5, true]);
  assert.equal(out.draws.length, 2);
});

test('the dice of saved formulas and of each roll of an argument are listed, in the order they were made', () => {
  const resolve = (name: string) => (name === 'x' ? { formula: '1d6', notation: 'plain' as const } : undefined);
  const out = rolled('x+repeat(2, 1d4)', [...faces(6, 4), ...faces(4, 2, 3)], { resolve });
  assert.deepEqual(out.dice.map((die) => [die.id, die.max]), [[0, 6], [1, 4], [2, 4]]);
});

test('an average draws nothing: the dice have no faces and there are no draws', () => {
  const out = rolled('2d6', [], { average: true });
  assert.deepEqual(out.dice.map((die) => [die.value, die.rolls]), [[3.5, []], [3.5, []]]);
  assert.deepEqual(out.draws, []);
});

test('draws are the numbers the source gave, in order, and they roll the same again', () => {
  for (const formula of ['4d6kh3', '3d6!', '1d6r1+1d20!!', 'repeat(3, 1d6)']) {
    const recorder = random.record(random.seeded(11));
    const first = tryRoll(formula, { random: recorder });
    assert.ok(first.ok, formula);
    assert.deepEqual(first.draws, recorder.draws, formula);
    const again = tryRoll(formula, { random: random.sequence(first.draws) });
    assert.deepEqual(unnamed(again), unnamed(first), formula);
  }
});

test('the result is plain data: it goes through JSON as it is', () => {
  for (const formula of ['4d6kh3', '3d6!', '{4d6}kh2*0', '-1d6+1d4*0', '[[2d6]]+1', 'repeat(2, 1d6!)']) {
    const out = tryRoll(formula, { random: random.seeded(3) });
    assert.ok(out.ok, formula);
    assert.deepEqual(JSON.parse(JSON.stringify(out)), out, formula);
    assert.equal(Object.is(out.dice[0]?.value, -0), false, formula);
  }
});

test('an inline roll keeps its dice as they were inside, and the group around it can drop its own copy', () => {
  const out = rolled('{[[2d6]], 5}kh1', faces(6, 3, 4));
  assert.deepEqual(out.dice.map((die) => [die.id, die.rolls, die.kept]), [[0, [3], true], [1, [4], true]]);
});

test('detail dice and full both give the dice, and none gives none', () => {
  for (const detail of ['full', 'dice'] as const) assert.equal(rolled('2d6', faces(6, 1, 2), { detail }).dice.length, 2, detail);
  const out = rolled('2d6', faces(6, 1, 2), { detail: 'none' });
  assert.deepEqual(out.dice, []);
  assert.equal(out.draws.length, 2);
  assert.equal(out.total, 3);
});

test('detail is a scalar of the layers, checked when it is given', () => {
  assert.throws(() => tryRoll('1d6', { detail: 'all' as never }), RangeError);
  assert.equal(tryRoll('2d6', { random: random.sequence(faces(6, 1, 2)), detail: 'none' }).ok, true);
});

test('with detail none the result has no dice and no die keeps its faces, and the draws are still there', () => {
  // A function sees the real dice of its argument, so it can look at what they keep.
  const seen: number[][] = [];
  const spy = {
    args: { min: 1, max: 1 },
    evaluate: (args: { tryRoll(): { items: { value: { kind: string; value: number }; dice: readonly object[] }[] } }[]) => {
      const rolledArg = args[0].roll();
      for (const die of rolledArg.items[0].dice) seen.push([...(die as { rolls: number[] }).rolls]);
      return rolledArg as never;
    },
  };
  const functions = fns([...BUILT_IN, ['spy', spy]] as never);
  const none = tryRoll('spy(2d6r1!)', { functions, detail: 'none', random: random.seeded(5) });
  assert.ok(none.ok);
  assert.deepEqual(none.dice, []);
  assert.ok(none.draws.length >= 2);
  assert.ok(seen.length >= 2 && seen.every((rolls) => rolls.length === 0));
  seen.length = 0;
  const full = tryRoll('spy(2d6r1!)', { functions, detail: 'full', random: random.seeded(5) });
  assert.ok(full.ok);
  assert.ok(seen.every((rolls) => rolls.length >= 1));
  assert.deepEqual(full.draws, none.draws);
  assert.equal(full.total, none.total);
});
