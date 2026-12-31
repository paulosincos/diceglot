/**
 * The steps of a term and of a group act in the order of the list, as the guide of the notations says. The notations of
 * the package write their steps in one order only, so these trees come from a notation made for each test.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEngine, random } from '../src/index.ts';
import type { Build, DiceModifier, DieRequest, FormulaNode, Outcome, RollOptions, StepInput } from '../src/index.ts';

const TEXT = 'a, b, c steps';
const all = { start: 0, end: TEXT.length };

/** Rolls the tree that `make` gives, with dice of six faces that show `values`, and fails if one of them is left over. */
function roll(make: (build: Build) => FormulaNode, values: number[], options: RollOptions = {}): Outcome {
  const engine = createEngine({ notation: { name: 'made', read: (_text, { build }) => ({ tree: make(build), end: TEXT.length }) } });
  const outcome = engine.roll(TEXT, { random: random.sequence(values.map((value) => (value - 0.5) / 6)), ...options });
  if (values.length > 0) assert.equal(outcome.draws.length, values.length);
  return outcome;
}

/** Three dice, each one an element of a group. */
const three = (...steps: StepInput[]) => (build: Build): FormulaNode =>
  build.group({ args: [0, 3, 6].map((start) => ({ expr: build.dice({ faces: 6, start, end: start + 1 }), start, end: start + 1 })), steps, stepsStart: 7, ...all });

/** Four dice in one term. */
const four = (...steps: StepInput[]) => (build: Build): FormulaNode => build.dice({ count: build.number({ value: 4, start: 0, end: 1 }), faces: 6, steps, ...all });

/** The same as a `drop` of the highest, written as a program writes it. */
const dropHighest: DiceModifier = {
  takes: 'nothing',
  required: false,
  groups: true,
  average: true,
  apply: (dice) => dice.discard(dice.kept.reduce((best, piece) => (piece.value > best.value ? piece : best))),
};

const keepHigh: StepInput = { type: 'keep', which: 'high' };
const dropHigh: StepInput = { type: 'drop', which: 'high' };
const custom: StepInput = { type: 'custom', name: 'x', modifier: dropHighest };

test('a group keeps and drops in the order of the list, as a term of dice does', () => {
  assert.equal(roll(three(dropHigh, keepHigh), [1, 2, 6]).total, 2);
  assert.equal(roll(three(dropHigh, keepHigh), [1, 2, 6]).breakdown, '[1d], [2], [6d]');
  assert.equal(roll(three(keepHigh, dropHigh), [1, 2, 6]).total, 0);
  assert.equal(roll(three({ type: 'keep', which: 'high', count: 2 }, { type: 'drop', which: 'low' }), [1, 2, 6]).total, 6);
  // The dice of one expression.
  const one = (...steps: StepInput[]) => (build: Build): FormulaNode => {
    const expr = build.dice({ count: build.number({ value: 3, start: 0, end: 1 }), faces: 6, start: 0, end: 1 });
    return build.group({ args: [{ expr, start: 0, end: 1 }], steps, ...all });
  };
  assert.equal(roll(one(dropHigh, keepHigh), [1, 2, 6]).total, 2);
  assert.equal(roll(one(keepHigh, dropHigh), [1, 2, 6]).total, 0);
});

test('an external modifier of a group acts in its place in the list, in an average too', () => {
  assert.equal(roll(three(custom, keepHigh), [1, 2, 6]).total, 2);
  assert.equal(roll(three(keepHigh, custom), [1, 2, 6]).total, 0);
  assert.equal(roll(three(custom, custom, keepHigh), [1, 2, 6]).total, 1);
  assert.equal(roll(three(custom, keepHigh), [], { average: true }).total, 3.5);
});

test('with `among: kept`, a die that is out does not explode, and is not rolled again', () => {
  const ones = [{ op: '=' as const, value: 1 }];
  const step = (type: 'explode' | 'reroll', among?: 'kept' | 'all') => (build: Build): FormulaNode =>
    four(keepHigh, { type, targets: ones.map(({ op, value }) => ({ op, value: build.number({ value, start: 8, end: 9 }), start: 8, end: 9 })), ...(among && { among }) })(build);
  assert.equal(roll(step('explode', 'kept'), [1, 2, 3, 4]).total, 4);
  assert.equal(roll(step('reroll', 'kept'), [1, 2, 3, 4]).breakdown, '[1d, 2d, 3d, 4]');
  // A die that is kept does.
  assert.equal(roll(step('explode', 'kept'), [1, 1, 1, 1, 5]).total, 6);
  assert.equal(roll(step('reroll', 'kept'), [1, 1, 1, 1, 5]).total, 5);
  // Said or left out, `all` draws what it drew before (Safeguard S10).
  for (const among of ['all', undefined] as const) {
    assert.equal(roll(step('explode', among), [1, 2, 3, 4, 5]).total, 9);
    assert.equal(roll(step('reroll', among), [1, 2, 3, 4, 5]).breakdown, '[5dr, 2d, 3d, 4]');
  }
});

test('with dice from outside, nobody is asked for a die that `among: kept` does not throw', () => {
  const asked = (among: 'kept' | 'all'): number => {
    let count = 0;
    const faces = [6, 6, 2, 2, 3, 3];
    const rollDice = (dice: readonly DieRequest[]): number[] => dice.map(() => faces[count++]);
    const outcome = roll(four(keepHigh, { type: 'explode', among }), [], { rollDice });
    assert.equal(outcome.draws.length, count);
    return count;
  };
  assert.equal(asked('kept'), 5);
  assert.equal(asked('all'), 6);
});

test('a sort after a group reaches the dice of a saved formula, and each use of it has its own order', () => {
  const engine = createEngine({
    resolve: (name) => (name === 'saved' ? { formula: 'saved', notation: 'made' } : undefined),
    notation: {
      name: 'made',
      read: (text, { build }) => {
        const node = (start: number, end: number): FormulaNode => build.name({ name: 'saved', start, end });
        if (text === 'saved') return { tree: build.dice({ count: build.number({ value: 2, start: 0, end: 1 }), faces: 6, start: 0, end: 5 }), end: 5 };
        const sorted = build.group({ args: [{ expr: node(1, 2), start: 1, end: 2 }], steps: [{ type: 'sort', order: 'desc' }], stepsStart: 3, start: 0, end: 5 });
        return { tree: build.binary({ op: '+', left: sorted, right: node(6, 7) }), end: 7 };
      },
    },
  });
  const outcome = engine.roll('{a}sd+a', { random: random.sequence([1, 6, 2, 5].map((value) => (value - 0.5) / 6)) });
  assert.equal(outcome.breakdown, '{[6, 1]}+[2, 5]');
});
