/**
 * The length and the depth of a formula are limited in every notation, and a
 * formula over the limits is an error: `check` and `roll` never throw.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { check, roll } from '../src/index.ts';
import type { SelectableNotation } from '../src/index.ts';

/** The error code of `check` and `roll` for a formula (they must agree), or null for no error. */
function code(formula: string, notation: SelectableNotation): string | null {
  const checked = check(formula, { notation });
  const rolled = roll(formula, { notation });
  const a = 'error' in checked ? checked.error.code : null;
  const b = 'error' in rolled ? rolled.error.code : null;
  assert.equal(a, b);
  return a;
}

const nested = (n: number): string => `${'('.repeat(n)}1${')'.repeat(n)}`;

test('a formula over 1000 characters is too long, in Roll20 and Dice Roller', () => {
  for (const notation of ['roll20', 'diceroller'] as const) {
    assert.equal(code('1+'.repeat(20000) + '1', notation), 'tooLong', notation);
    assert.equal(code(nested(3000), notation), 'tooLong', notation);
    assert.equal(code('-'.repeat(5000) + '1', notation), 'tooLong', notation);
  }
});

test('a huge narrative formula is an error, not a throw', () => {
  for (const formula of ['1+'.repeat(20000) + '1', nested(3000), '-'.repeat(5000) + '1']) {
    assert.notEqual(code(formula, 'narrative'), null);
  }
});

test('roll20 too long does not suggest the other notation', () => {
  for (const formula of ['1+'.repeat(20000) + '1', nested(3000)]) {
    const result = check(formula, { notation: 'roll20' });
    assert.ok('error' in result);
    assert.equal(result.error.code, 'tooLong');
    assert.equal('otherNotation' in result, false);
  }
});

test('the limits of Dice Roller are those of Roll20', () => {
  for (const notation of ['roll20', 'diceroller'] as const) {
    assert.equal(code('+1'.repeat(500), notation), null, notation);
    assert.equal(code('+1'.repeat(500) + '1', notation), 'tooLong', notation);
    assert.equal(code(nested(99), notation), null, notation);
    assert.equal(code(nested(100), notation), 'tooDeep', notation);
    assert.equal(code(`${'-'.repeat(99)}1`, notation), null, notation);
    assert.equal(code(`${'-'.repeat(101)}1`, notation), 'tooDeep', notation);
    assert.equal(code(`${'+'.repeat(101)}1`, notation), 'tooDeep', notation);
  }
});

test('Dice Roller counts the spaces and braces in the length, and ignores them in the depth', () => {
  assert.equal(code(' '.repeat(1001) + '1', 'diceroller'), 'tooLong');
  assert.equal(code('', 'diceroller'), 'empty');
  assert.equal(code('   ', 'diceroller'), 'empty');
});

test('long chains that stay under the limits do not overflow', () => {
  assert.equal(code('1^'.repeat(499) + '1', 'diceroller'), null);
  assert.equal(code('1+'.repeat(499) + '1', 'diceroller'), null);
  assert.equal(code('(' + '1+'.repeat(100) + '1)d6', 'diceroller'), null);
});
