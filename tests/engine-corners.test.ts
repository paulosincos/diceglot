/**
 * Corners of the engine that no notation of the package writes, or that only a notation of another package reaches:
 * groups inside groups, counts of a number, faces that are calculated, and what a notation reads with.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEngine, isNameStart, isSpace, isWord, obsidiandiceroller, random, readContext } from '../src/index.ts';
import type { RandomSource, RollFunction } from '../src/index.ts';
import { positionsOf } from '../src/parts/terms.ts';
import { plain } from './plain.ts';

const engine = createEngine({ notation: [plain, obsidiandiceroller] });
/** The numbers that make dice show these faces: `[sides, face]` for each die. */
const dice = (...faces: [sides: number, face: number][]): RandomSource => random.sequence(faces.map(([sides, face]) => (face - 0.5) / sides));
const code = (formula: string, options = {}): string | null => {
  const result = engine.tryRoll(formula, options);
  return result.ok ? null : result.error.code;
};

test('readContext takes the functions, the modifiers and the limits of a program, over the ones of the package', () => {
  const twice: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([arg]) => arg.number().value * 2 };
  const context = readContext({ limits: { depth: 3 }, functions: { add: { twice } } });
  assert.equal(context.limits.depth, 3);
  assert.equal(context.limits.length, readContext().limits.length);
  assert.ok(context.functions.has('twice') && context.functions.has('floor'));
  assert.equal(engine.roll('twice(3)', { functions: { add: { twice } } }).total, 6);
  assert.ok(!readContext().functions.has('twice'), 'the options of one call do not stay for the next');
  assert.throws(() => plain.read('((((1))))', context), { code: 'tooDeep' });
  // The options are checked as the ones of an engine are.
  assert.throws(() => readContext({ limits: { depth: -1 } }), RangeError);
  assert.throws(() => readContext({ limit: {} } as never), TypeError);
});

test('a character that is not ASCII is a letter only for a person, and a space when it is one', () => {
  for (const c of ['é', 'ß', '٣', '骰']) assert.ok(!isWord(c) && !isNameStart(c) && !isSpace(c), c);
  for (const c of ['\u00a0', '\u2003', '\ufeff']) assert.ok(isSpace(c) && !isWord(c), JSON.stringify(c));
});

test('a count over a number, with no dice, looks at the number', () => {
  assert.equal(engine.roll('{5}>3').total, 1);
  assert.equal(engine.roll('{5}>7').total, 0);
  // Keeping has nothing to act on.
  assert.equal(engine.roll('{5}kh1').total, 5);
});

test('a group inside a group is one piece, and it is worth 0 when the group outside drops it', () => {
  assert.equal(engine.roll('{{2d6}+1d8}kh1', { random: dice([6, 1], [6, 2], [8, 7]) }).total, 7);
  assert.equal(engine.roll('{{2d6}+1d8}kh1', { random: dice([6, 5], [6, 6], [8, 7]) }).total, 11);
  assert.equal(engine.roll('{{2d6}+1d8}kh2', { random: dice([6, 1], [6, 2], [8, 7]) }).total, 10);
});

test('a count over a group inside a group, and over a sum with a minus, sees each piece with the calculation around it', () => {
  assert.equal(engine.roll('{{2d6}+1}>5', { random: dice([6, 3], [6, 2]) }).total, 1);
  assert.equal(engine.roll('{-1d6}>(0-3)', { random: dice([6, 2]) }).total, 1);
  assert.equal(engine.roll('{-3d6}kh1', { random: dice([6, 2], [6, 5], [6, 1]) }).total, -5);
});

test('faces that are calculated have to be 1 or more', () => {
  assert.equal(code('2d(1-1)'), 'noFaces');
  assert.equal(code('0d(1-1)'), null);
});

test('the place of each thrown die in a face: digit dice, ranges and lists', () => {
  assert.deepEqual(positionsOf('d606%', 304, []), [3, 4]);
  assert.equal(positionsOf('d606%', 314, []), null, 'the digit 0 of a digit die only shows 0');
  assert.equal(positionsOf('d66%', 71, []), null);
  assert.deepEqual(positionsOf('d6', 6, []), [6]);
  assert.equal(positionsOf('d6', 7, []), null);
  assert.deepEqual(positionsOf('d[3-5]', 4, []), [2]);
  assert.equal(positionsOf('d[1,3,5]', 2, []), null);
});

test('a die with one face is nothing to throw, in an edited roll too', () => {
  for (const formula of ['1d[3-3]+1d6', '1d11%+1d6', '1d1+1d6']) {
    const parts = engine.edit(engine.roll(formula, { notation: 'obsidiandiceroller', random: random.seeded(1) }));
    const again = engine.roll(parts, { random: random.sequence([]) });
    assert.equal(again.dice.at(-1)?.reused, true, formula);
  }
});
