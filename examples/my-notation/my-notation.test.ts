// How to test a notation: what it gives with fixed dice, what it refuses, and the tree that `read` makes.
//
//   node --test examples/my-notation/my-notation.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, random, readContext } from 'diceglot';
import type { DiceModifier } from 'diceglot';
import { myNotation } from './my-notation.ts';

const engine = createEngine({ notation: myNotation });

/** The random numbers that make dice of `sides` faces show these values. */
const faces = (sides: number, ...values: number[]) => random.sequence(values.map((value) => (value - 0.5) / sides));

test('each formula gives the result it should, with fixed dice', () => {
  const dice = faces(6, 3, 5, 1, 6);
  assert.equal(engine.roll('4d6kh3 + 2 # strength', { random: dice }).text, '4d6kh3 + 2 = [3, 5, 1d, 6] + 2 = 16 (strength)');
  assert.equal(engine.roll('10 - (2d6 - 1)', { random: faces(6, 3, 5) }).total, 3);
  assert.equal(engine.roll('d6 # luck', { random: faces(6, 4) }).comment, 'luck');
});

test('it reads names, tables, functions and modifiers', () => {
  assert.equal(engine.roll('attack + 1', { resolve: () => ({ formula: 'd20', notation: 'my-notation' }), random: faces(20, 7) }).total, 8);
  assert.equal(engine.roll('1 + [[Loot]]', { table: () => ({ pick: () => ({ text: '4' }) }) }).total, 5);
  assert.equal(engine.roll('max(d6, d6)', { random: faces(6, 2, 5) }).total, 5);
  const top = { takes: 'number', required: true, groups: false, average: false, apply() {} } as const;
  assert.equal(engine.roll('2d6top3', { modifiers: { add: { top } }, random: faces(6, 2, 5) }).total, 7);
});

test('a modifier of the program can take a condition', () => {
  const top: DiceModifier = {
    takes: 'target',
    required: true,
    groups: false,
    average: false,
    apply(dice, { test }) {
      for (const piece of dice.kept) if (!test?.(piece.value)) dice.discard(piece);
    },
  };
  const total = (formula: string) => engine.roll(formula, { modifiers: { add: { top } }, random: faces(6, 2, 5, 4) }).total;
  assert.deepEqual(['3d6top>4', '3d6top>=4', '3d6top<3', '3d6top=4', '3d6top4'].map(total), [5, 9, 2, 4, 4]);
  for (const wrong of ['3d6top', '3d6top>']) assert.throws(() => total(wrong), { code: 'conditionNumber' });
});

test('a wrong formula says what is wrong', () => {
  const code = (formula: string) => {
    const result = engine.tryRoll(formula);
    return result.ok ? null : result.error.code;
  };
  const wrong = { '': 'empty', '2d6+': 'endsEarly', '2d0': 'noFaces', '(1': 'missing', '1 $': 'unexpected', '2d6x': 'unknownModifier', 'f(1)': 'unknownFunction', 'floor(1, 2)': 'functionArgs', 'max()': 'unexpected', '[[a': 'missing' };
  for (const [formula, expected] of Object.entries(wrong)) assert.equal(code(formula), expected, formula);
  assert.equal(code('('.repeat(200) + '1' + ')'.repeat(200)), 'tooDeep');
});

test('the engine checks what a modifier of the program needs', () => {
  const top = { takes: 'number', required: true, groups: false, average: false, apply() {} } as const;
  const wrong = engine.tryRoll('2d6top', { modifiers: { add: { top } } });
  assert.equal(wrong.ok ? null : wrong.error.code, 'conditionNumber');
});

test('no text makes it throw anything but the error of a formula', () => {
  const next = random.seeded(1);
  const pieces = ['d', '6', '2', 'kh', '+', '-', '(', ')', '[[', ']]', ',', '#', ' ', 'max', 'x', '$'];
  for (let i = 0; i < 2000; i++) {
    const formula = Array.from({ length: 6 }, () => pieces[Math.floor(next.next() * pieces.length)]).join('');
    // `tryRoll` gives a failure for a wrong formula. A mistake of the notation, such as a tree the engine refuses, is thrown.
    engine.tryRoll(formula);
  }
});

test('the tree is the one that the notation means', () => {
  assert.equal(myNotation.read('2d6', readContext()).tree.type, 'dice');
});
