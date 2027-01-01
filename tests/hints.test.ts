/** What an error says to write in the place of a character (D104), and the errors of parentheses, of faces and of names inside names. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { basic, createEngine, DiceError, message, obsidiandiceroller, rpgdiceroller } from './all.ts';
import type { Notation, TryRollResult } from './all.ts';
import { readCounts } from '../src/readers.ts';

const said = (result: TryRollResult): unknown[] => (result.ok ? ['ok'] : [result.error.code, ...Object.values(result.error.vars as object)]);
const tried = (notation: Notation, formula: string): unknown[] => said(createEngine({ notation }).tryRoll(formula));

test('a character that another one can replace has a hint, in every notation', () => {
  const cases: [string, string, number, string][] = [
    ['2d6\u00d72', '\u00d7', 4, '*'],
    ['2d6x2', 'x', 4, '*'],
    ['2d6\u00f72', '\u00f7', 4, '/'],
    ['2d6\u22122', '\u2212', 4, '-'],
    ['2d6\u20132', '\u2013', 4, '-'],
    ['2w6', 'w', 2, 'd'],
  ];
  for (const notation of [rpgdiceroller, obsidiandiceroller]) {
    for (const [formula, char, pos, instead] of cases) {
      const got = tried(notation, formula);
      // A letter can be a name or a modifier of the notation, and then the error is another one.
      if (/[xw]/.test(char) && got[0] !== 'useInstead') continue;
      assert.deepEqual(got, ['useInstead', char, pos, instead], `${notation.name}: ${formula}`);
    }
  }
  assert.deepEqual(tried(rpgdiceroller, '2w6'), ['useInstead', 'w', 2, 'd']);
  // Compromise C17: a comma in a number has no hint.
  assert.deepEqual(tried(rpgdiceroller, '1,5*2'), ['unexpected', ',', 2]);
  const result = createEngine({ notation: rpgdiceroller }).tryRoll('2d6\u00d72');
  assert.equal(!result.ok && result.error.text, '"\u00d7" does not fit at position 4. Write "*" in its place.');
});

test('the first wrong character has the hint, when all of them can be replaced', () => {
  assert.deepEqual(tried(rpgdiceroller, '2d6 \u00d7 2 \u2013 1'), ['useInstead', '\u00d7', 5, '*']);
  assert.deepEqual(tried(rpgdiceroller, '2d6 \u00d7 2 ? 1')[0], 'unexpected');
});

test('there is no hint when the formula does not work with the other character', () => {
  for (const formula of ['2d6\u00d7', '\u00d72', '2d6$', '2d6\u00d7)', '2d6,']) assert.notEqual(tried(rpgdiceroller, formula)[0], 'useInstead', formula);
  // What comes after would be a comment, so the character that was replaced is in no formula.
  const comments: Notation = {
    ...rpgdiceroller,
    name: 'comments',
    read: (text, context) => {
      if (text.includes('X')) throw new DiceError(message('unexpected', { char: 'X', pos: text.indexOf('X') + 1 }));
      return { ...rpgdiceroller.read(text.slice(0, 3), context), end: 3 };
    },
  };
  assert.deepEqual(tried(comments, '2d6 X'), ['unexpected', 'X', 5]);
});

test('the hint is in check, in an error that is thrown, in a saved formula and in a part', () => {
  const engine = createEngine({ notation: rpgdiceroller });
  const checked = engine.check('2d6\u00d72');
  assert.equal(!checked.ok && checked.error.code, 'useInstead');
  assert.throws(() => engine.roll('2d6\u00d72'), (e) => e instanceof DiceError && e.detail.code === 'useInstead');
  const saved = createEngine({ notation: obsidiandiceroller, resolve: () => ({ formula: '2d6\u00d72', notation: 'obsidiandiceroller' }) }).tryRoll('attack');
  assert.ok(!saved.ok && saved.error.code === 'savedFormula' && saved.error.vars.message.code === 'useInstead');
  const part = engine.tryRoll([{ text: '1d4' }, { text: '2d6\u00d72' }]);
  assert.ok(!part.ok && part.error.code === 'part');
  assert.deepEqual([part.error.vars.index, part.error.vars.message.code, part.error.vars.message.vars], [2, 'useInstead', { char: '\u00d7', pos: 4, instead: '*' }]);
});

test('a formula with many wrong characters is read at most 9 times (Safeguard S71)', () => {
  let reads = 0;
  const counted: Notation = { ...rpgdiceroller, name: 'counted', suggestsOthers: false, read: (text, context) => (reads++, rpgdiceroller.read(text, context)) };
  const engine = createEngine({ notation: counted });
  assert.equal(said(engine.tryRoll(`1${'\u00d71'.repeat(8)}`))[0], 'useInstead');
  assert.equal(reads, 9);
  reads = 0;
  assert.equal(said(engine.tryRoll(`1${'\u00d71'.repeat(400)}`))[0], 'unexpected');
  assert.equal(reads, 9);
  // A formula that is right, or that is wrong in another way, is read once.
  for (const formula of ['1', '2d6$']) {
    reads = 0;
    engine.tryRoll(formula);
    assert.equal(reads, 1, formula);
  }
  readCounts.main = 0;
  engine.tryRoll('2d6\u00d72');
  assert.equal(readCounts.main, 1);
});

test('a wrong character inside parentheses is the error, and not the parentheses', () => {
  for (const notation of [basic, rpgdiceroller]) {
    assert.deepEqual(tried(notation, '(5 ? 2)'), ['unexpected', '?', 4], notation.name);
    assert.deepEqual(tried(notation, '()'), ['unexpected', ')', 2], notation.name);
    assert.deepEqual(tried(notation, '(5'), ['missingClose'], notation.name);
  }
  for (const notation of [rpgdiceroller, obsidiandiceroller]) for (const formula of [')', '(1)+)']) assert.deepEqual(tried(notation, formula), ['unmatchedClose'], formula);
  // Compromise C16: the recorded errors of Dice Roller blame the parentheses.
  assert.deepEqual(['(5 ? 2)', '()'].map((formula) => tried(obsidiandiceroller, formula)), [['missingClose'], ['unmatchedClose']]);
});

test('RPG Dice Roller blames the zero before a die, and says that a die has no faces', () => {
  assert.deepEqual(tried(rpgdiceroller, '02d6'), ['unexpected', '0', 1]);
  assert.deepEqual(tried(rpgdiceroller, '1+0d6'), ['unexpected', '0', 3]);
  for (const formula of ['1d', '1d 6', '1d+2', '(1d)', '1d\t', 'd*2']) assert.equal(tried(rpgdiceroller, formula)[0], 'missingFaces', formula);
  for (const formula of ['1dx', '1d$', '1d{']) assert.equal(tried(rpgdiceroller, formula)[0], 'unexpected', formula);
});

test('a name inside itself is a self reference, and a chain that is too long is not, with tables too', () => {
  const links: Record<string, string> = { a: 'b', b: 'a' };
  for (let i = 1; i < 12; i++) links[`n${i}`] = `n${i + 1}+1`;
  const engine = createEngine({ notation: obsidiandiceroller, resolve: (name) => ({ formula: links[name], notation: 'obsidiandiceroller' }) });
  const codes = (name: string): unknown => {
    const result = engine.tryRoll(name);
    let error = result.ok ? null : result.error;
    while (error?.code === 'savedFormula') error = error.vars.message;
    return error?.code;
  };
  assert.deepEqual(['a', 'b', 'n1', 'a+n1'].map(codes), ['selfRef', 'selfRef', 'namesTooDeep', 'selfRef']);
});

test('null in the place of an object is named in the error', () => {
  const engine = createEngine({ notation: rpgdiceroller });
  assert.throws(() => createEngine({ notation: null as never }), /it is null/);
  assert.throws(() => engine.with({}, null as never), /^TypeError: The options must be an object\.$/);
  for (const bad of [null, undefined, 1, []]) assert.throws(() => obsidiandiceroller.with(bad as never), /^TypeError: The defaults must be an object\.$/);
});

test('an error that names another character than the one of the text has no hint', () => {
  const odd: Notation = { ...rpgdiceroller, name: 'odd', read: (_, { limits }) => { throw new DiceError(message('unexpected', { char: '\u00d7', pos: limits.depth })); } };
  assert.equal(tried(odd, '2d6\u00d72')[0], 'unexpected');
  // A capital letter with a small one of another size is only a letter that does not fit.
  assert.equal(tried(rpgdiceroller, '2d6\u0130')[0], 'unexpected');
});
