/**
 * Two copies of the package in one program: the engine takes only the errors of its own copy, so a notation that uses
 * another one is a mistake of the program. It has to say so, and not at the first wrong formula with an error that looks
 * like a failure of the formula.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, DiceError, obsidiandiceroller, random } from './all.ts';
import type { Notation } from './all.ts';
import { plain } from './plain.ts';

/** The class of another copy of the package: the same file, as another module. */
const file: string = '../src/errors.ts?another-copy';
const { DiceError: OtherError } = (await import(file)) as { DiceError: typeof DiceError };

/** The notation as a package that has its own copy of diceglot gives it. */
const foreign: Notation = {
  ...plain,
  name: 'foreign',
  read: (formula, context) => {
    try {
      return plain.read(formula, context);
    } catch (e) {
      throw e instanceof DiceError ? new OtherError(e.detail) : e;
    }
  },
};
const engine = createEngine({ notation: [foreign, obsidiandiceroller], random: random.seeded(1) });
const says = { name: 'TypeError', message: 'The notation "foreign" uses another copy of diceglot, and a program must have only one. `npm ls diceglot` shows them.' };

test('a wrong formula in a notation with another copy of diceglot says that there are two', () => {
  assert.notEqual(OtherError, DiceError);
  assert.ok(engine.tryRoll('1d6', { notation: 'foreign' }).ok);
  for (const call of [() => engine.tryRoll('2d6+', { notation: 'foreign' }), () => engine.roll('2d6+', { notation: 'foreign' }), () => engine.check('2d6+', { notation: 'foreign' })]) assert.throws(call, says);
  assert.throws(() => engine.tryRoll([{ text: '1d6' }, { text: '2d' }], { notation: 'foreign' }), says);
});

test('a saved formula and a table of that notation say it too', () => {
  const resolve = () => ({ formula: '2d6+', notation: 'foreign' });
  assert.throws(() => engine.tryRoll('attack+1', { notation: 'obsidiandiceroller', resolve }), says);
  const table = () => ({ pick: () => ({ text: '2d6+' }) });
  assert.throws(() => engine.tryRoll('[[Table]]', { notation: 'foreign', table }), says);
});

test('a notation whose own code breaks is not taken for another copy', () => {
  for (const error of [new Error('broken'), Object.assign(new Error('broken'), { name: 'DiceError' }), 'broken']) {
    const broken: Notation = {
      ...foreign,
      read: () => {
        throw error;
      },
    };
    assert.throws(() => createEngine({ notation: broken }).tryRoll('1d6'), (e: unknown) => e === error);
  }
});
