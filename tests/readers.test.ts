/**
 * Inside one roll, each text is read once: a saved formula by notation and
 * text, a table cell by notation and text, in two memos that never meet. The memo is
 * never kept between rolls, and a reading that fails is not kept at all. And what
 * the engine asks the object of each notation (D66).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DiceError } from '../src/errors.ts';
import { fns } from './helpers.ts';
import { ALL, random, tryRoll } from './all.ts';
import type { DiceMessage, FunctionArg, RollFunction } from './all.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { DEFAULT_SETTINGS } from '../src/config/resolve.ts';
import { evaluateFormula } from '../src/evaluator/index.ts';
import { detect, notationNamed } from '../src/notations.ts';
import { readCounts, readWith, readersOf } from '../src/readers.ts';

const ALL_SETTINGS = { ...DEFAULT_SETTINGS, notations: ALL, notation: 'plain' };

const saved = (text: string) => (name: string) => (name === 'x' ? { formula: text, notation: 'plain' as const } : undefined);

/** A table with one cell: `text`. */
const oneCell =
  (text: string) =>
  (target: string): { pick: () => { text: string } } | undefined =>
    target === 'T' ? { pick: () => ({ text }) } : undefined;

const reset = (): void => {
  readCounts.formula = 0;
  readCounts.cell = 0;
  readCounts.main = 0;
};

test('a saved formula used five times in one roll is read once', () => {
  reset();
  const rolled = tryRoll('repeat(5, x)', { notation: 'plain', resolve: saved('1d6+2') });
  assert.ok(rolled.ok);
  assert.equal(readCounts.formula, 1);
});

test('the memo lives for one roll: two rolls read the text twice', () => {
  reset();
  tryRoll('repeat(5, x)', { notation: 'plain', resolve: saved('1d6+2') });
  tryRoll('repeat(5, x)', { notation: 'plain', resolve: saved('1d6+2') });
  assert.equal(readCounts.formula, 2);
});

test('a reading that fails is not kept: a function that catches it and tries again reads again, and gets the same error', () => {
  const errors: DiceMessage[] = [];
  const safe: RollFunction = {
    args: { min: 1, max: 1 },
    evaluate([arg]: FunctionArg[]) {
      try {
        return { items: arg.roll().items };
      } catch (e) {
        if (!(e instanceof DiceError)) throw e;
        errors.push(e.detail);
        return 0;
      }
    },
  };
  const functions = fns([...BUILT_IN, ['safe', safe]]);
  reset();
  const rolled = tryRoll('repeat(2, safe(x))', { notation: 'plain', functions, resolve: saved('1d6+') });
  assert.ok(rolled.ok);
  assert.equal(readCounts.formula, 2);
  assert.equal(errors.length, 2);
  assert.equal(errors[0].code, errors[1].code);
  assert.equal(errors[0].text, errors[1].text);
});

test('a table cell of text that reads as a formula is read once, however many times it is drawn', () => {
  reset();
  const rolled = tryRoll('repeat(3, [[T]])', { notation: 'plain', table: oneCell('1d6') });
  assert.ok(rolled.ok);
  assert.equal(readCounts.cell, 1);
});

test('a saved formula used three times is rolled three times', () => {
  const rolled = tryRoll('repeat(3, x)', { notation: 'plain', resolve: saved('2d6+1d4'), random: random.seeded(11) });
  assert.ok(rolled.ok);
  assert.equal(rolled.breakdown, 'repeat(3, [5, 1]+[2]; [4, 4]+[2]; [1, 3]+[1])');
  assert.equal(rolled.draws.length, 9);
});

test('a saved formula and a table cell with the same text are not mixed', () => {
  // As a saved formula the text has free text after the formula; as a cell it is read to the end, so it is plain text.
  for (const formula of ['x+[[T]]', '[[T]]+x']) {
    const rolled = tryRoll(formula, { notation: 'plain', resolve: saved('1d6 fire'), table: oneCell('1d6 fire') });
    assert.equal(!rolled.ok && rolled.error.code, 'notNumber', formula);
  }
  // On its own, each one reads its text in its own way.
  const alone = (formula: string): unknown => {
    const rolled = tryRoll(formula, { notation: 'plain', resolve: saved('1d6 fire'), table: oneCell('1d6 fire'), random: () => 0 });
    return rolled.ok && rolled.value;
  };
  assert.deepEqual(alone('x'), { kind: 'number', value: 1 });
  assert.deepEqual(alone('[[T]]'), { kind: 'text', text: '1d6 fire' });
});

test('a notation is found by its name, and what a notation reads has its name in the rules', () => {
  assert.throws(() => notationNamed('dnd', ALL), { name: 'TypeError', message: /"dnd" here; there is "plain", / });
  for (const definition of ALL) {
    assert.equal(notationNamed(definition.name, ALL), definition);
    const formula = definition.name === 'signs' ? '2g' : '2d6';
    assert.equal(readWith(definition, formula, DEFAULT_SETTINGS).rules.notation, definition.name);
  }
});

test("'auto' picks the notation that knows the formula by its look, and else the first of the list", () => {
  for (const formula of ['2g1y', '1r']) assert.equal(detect(formula, ALL), 'signs', formula);
  for (const formula of ['2d6', 'w', '', '1d66%', '2d6!p']) assert.equal(detect(formula, ALL), 'plain', formula);
  // Only the ones that are there count.
  assert.equal(detect('2g1y', ALL.slice(0, 2)), 'plain');
  assert.equal(detect('2d6', ALL.slice(1)), 'obsidiandiceroller');
  assert.throws(() => detect('2d6', []), /There is no notation/);
});

test('the cell of a table is read with the notation of the formula that asked for it', () => {
  // The notations of the package write no table, so their trees are made by hand. `1d66%` is a die only in Dice Roller.
  const table = oneCell('1d66%');
  const settings = { ...ALL_SETTINGS, table, random: () => 0 };
  const rolled = (notation: 'plain' | 'obsidiandiceroller') => {
    const { rules } = readWith(notationNamed(notation, ALL), '1d6', settings);
    const { read, readCell } = readersOf(settings);
    return evaluateFormula({ node: { type: 'table', name: 'T', column: null, start: 0, end: 5 }, end: 5, rules }, '[[T]]', settings, read, readCell);
  };
  const dice = rolled('obsidiandiceroller');
  assert.equal(dice.total, 11);
  assert.ok(dice.trace?.kind === 'table');
  assert.equal(dice.trace.formula?.notation, 'obsidiandiceroller');
  assert.deepEqual(rolled('plain').value, { kind: 'text', text: '1d66%' });
});

test('one memo keeps the same cell apart for each notation', () => {
  reset();
  const { readCell } = readersOf(ALL_SETTINGS);
  assert.equal(readCell('1d66%', 'plain'), null);
  const read = readCell('1d66%', 'obsidiandiceroller');
  assert.equal(read?.rules.notation, 'obsidiandiceroller');
  assert.equal(readCell('1d66%', 'plain'), null);
  assert.equal(readCell('1d66%', 'obsidiandiceroller'), read);
  assert.equal(readCounts.cell, 2);
});
