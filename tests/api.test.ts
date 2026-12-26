/**
 * The final shape of the API (decision D1): `roll` throws and gives the outcome, `tryRoll` gives the union,
 * `rollTotal` gives a number, and the methods of an engine work on their own.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DiceError, createEngine, random, roll, rollTotal, tryRoll } from './all.ts';
import { english } from './helpers.ts';
import { evalCounts } from '../src/evaluator/index.ts';
import type { RollOptions } from './all.ts';

test('roll throws a DiceError that has the code of the failure', () => {
  assert.throws(
    () => roll('1d6+'),
    (e: unknown) => e instanceof DiceError && e.code === 'endsEarly' && e.detail.code === 'endsEarly' && e.otherNotation === undefined,
  );
});

test('roll tells the other notation that would read the formula, when there is one', () => {
  assert.throws(
    () => roll('1dS'),
    (e: unknown) => e instanceof DiceError && e.otherNotation === 'obsidiandiceroller',
  );
  const failure = tryRoll('1dS');
  assert.ok(!failure.ok && failure.otherNotation === 'obsidiandiceroller');
  // A failure of a saved formula is not a failure of reading the formula of the roll: no suggestion.
  assert.throws(
    () => roll('x', { resolve: () => ({ formula: '1d6+', notation: 'plain' }) }),
    (e: unknown) => e instanceof DiceError && e.code === 'savedFormula' && e.otherNotation === undefined,
  );
});

test('roll gives the outcome, and tryRoll gives it with ok, or the failure', () => {
  const rolled = roll('2d6+3', { random: random.seeded(1) });
  assert.equal(rolled.ok, true);
  const tried = tryRoll('2d6+3', { random: random.seeded(1) });
  assert.ok(tried.ok && tried.total === rolled.total && tried.text === rolled.text);
  const failed = tryRoll('1d6+');
  assert.ok(!failed.ok && failed.error.code === 'endsEarly');
});

test('rollTotal gives a number, and throws notANumber for a list, a text and a tally', () => {
  const total = rollTotal('2d6+3');
  assert.ok(Number.isInteger(total) && total >= 5 && total <= 15);
  for (const [formula, notation] of [['repeat(3, 1d6)', 'plain'], ['2g1y', 'signs']] as const) {
    assert.throws(
      () => rollTotal(formula, { notation }),
      (e: unknown) => e instanceof DiceError && e.code === 'notANumber' && e.message === 'The result is not one number.',
      formula,
    );
  }
  assert.throws(() => rollTotal('1d6+'), (e: unknown) => e instanceof DiceError && e.code === 'endsEarly');
});

test('rollTotal keeps no detail of the roll, whatever the config says, and gives the same number as roll', () => {
  const same = (options: RollOptions): number => rollTotal('10000d6', { random: random.seeded('total'), ...options });
  const expected = roll('10000d6', { random: random.seeded('total'), detail: 'full' });
  assert.ok(evalCounts.traceNodes > 0, 'a roll with the full detail makes a trace');
  assert.equal(same({ detail: 'full' }), expected.total);
  assert.equal(evalCounts.traceNodes, 0, 'rollTotal made no node of the trace');
  assert.equal(same({}), expected.total);
  assert.equal(createEngine({ detail: 'full' }).rollTotal('10000d6', { random: random.seeded('total') }), expected.total);
  assert.equal(evalCounts.traceNodes, 0);
});

test('the methods of an engine work when they are taken out of it', () => {
  const { roll: rollHere, tryRoll: tryHere, rollTotal: totalHere, check, with: derive } = createEngine({ notation: 'obsidiandiceroller', random: () => 0.5 });
  // The plain notation does not read `1dS` and the Dice Roller notation does, so the notation of the engine decides.
  assert.equal(rollHere('d6').total, 4);
  assert.ok(tryHere('d6').ok);
  assert.equal(check('d6').ok && check('d6').notation, 'obsidiandiceroller');
  assert.equal(totalHere('d6'), 4);
  assert.equal(derive({ notation: 'plain' }).check('1dS').ok, false);
  assert.equal(check('1dS').ok, true);
  const { roll: loose } = createEngine({ notation: 'obsidiandiceroller' });
  assert.equal(loose('d6', { random: random.sequence([0]) }).notation, 'obsidiandiceroller');
});

test('roll with a signal throws a TypeError: only rollAsync can be stopped', () => {
  const signal = { aborted: false, addEventListener() {}, removeEventListener() {} };
  // Safeguard S32 (docs/safeguards.md) is what this test protects.
  for (const call of [() => roll('2d6', { signal } as RollOptions), () => tryRoll('2d6', { signal } as RollOptions), () => rollTotal('2d6', { signal } as RollOptions), () => createEngine().roll('2d6', { signal } as RollOptions)]) {
    assert.throws(call, (e: unknown) => e instanceof TypeError && /`signal` only works with rollAsync/.test(e.message));
  }
});

/** The codes of the first version. A program may compare `error.code` with any of them. */
const FIRST_CODES = [
  'argInteger', 'averageSymbols', 'averageTable', 'conditionNumber', 'conditionsRegular', 'criticalFailure', 'divZero', 'empty', 'endsEarly',
  'facesShape', 'faceTooLarge', 'failureAlone', 'functionArgs', 'functionFailed', 'functionResult', 'groupShape', 'listHere', 'listSizes', 'missing',
  'missingBracket', 'missingClose', 'missingFaces', 'modifierGroup', 'modifiersRegular', 'needsDice', 'noAverage', 'noFaces', 'noTables', 'notFinite',
  'notNumber', 'notParts', 'oneWildDie', 'repeatedModifier', 'savedFormula', 'selfRef', 'stuntOne', 'stuntPoints', 'tableCell', 'tableNotLoaded',
  'tableShape', 'text', 'textLooksLikeDice', 'tooDeep', 'tooLarge', 'tooLong', 'tooManyDice', 'tooManyNames', 'tooManyResults', 'unexpected',
  'unknownCondition', 'unknownFunction', 'unknownModifier', 'unknownName', 'unmatchedClose', 'usePower', 'wholeDice',
] as const;

test('Safeguard S45: no code of a message of the first version is gone', () => {
  assert.equal(FIRST_CODES.length, 56);
  // A code with no text of its own would fail to give a message.
  for (const code of FIRST_CODES) assert.ok(english(code, { message: 'x', text: 'x' }).length > 0, code);
});
