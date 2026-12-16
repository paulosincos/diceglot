import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { reviewFormula } from '../src/index.ts';

interface ParityFile {
  cases: { formula: string; roll20: 'same' | 'changed' | 'invalid' }[];
  errors: { formula: string; error: string }[];
}

const parity = JSON.parse(readFileSync(new URL('./fixtures/parity-diceroller.json', import.meta.url), 'utf8')) as ParityFile;

test('every recorded Dice Roller formula is reviewed as its roll20 field says', () => {
  const counts = { same: 0, changed: 0, invalid: 0 };
  for (const c of parity.cases) {
    const got = reviewFormula(c.formula);
    counts[c.roll20]++;
    if (c.roll20 === 'same') assert.equal(got, null, c.formula);
    else if (c.roll20 === 'changed') assert.deepEqual(got, { reason: 'changed' }, c.formula);
    else {
      assert.equal(got?.reason, 'invalid', c.formula);
      assert.ok(got && 'error' in got && got.error.text !== '', c.formula);
    }
  }
  assert.equal(counts.same + counts.changed + counts.invalid, parity.cases.length);
});

test('a formula the Dice Roller notation refuses is not reviewed: it never worked', () => {
  for (const { formula } of parity.errors) assert.equal(reviewFormula(formula), null, formula);
  // A repeated `!i` is the last one now, so it is read, and the Roll20 notation has no `!i`.
  assert.equal(reviewFormula('1d1!i!i')?.reason, 'invalid');
});

test('the formulas that look the same and mean something else are changed', () => {
  const table = [
    '1d6!', '1d6!3', '2d6!!', '2d6!!3', '2d8r', '2d8r2', '3d6>3', '1d6!>5', '1d20r<2',
    '(5/2)d6', '(1-3)d6', '3d6>1d6', '1d6dl1', '1d20dh1', '1d6kl0', '(1d4)d6dl1', '4d6dl1kh2', '2d6 r', '3d6 u',
  ];
  for (const formula of table) assert.deepEqual(reviewFormula(formula), { reason: 'changed' }, formula);
});

test('a lone F is changed, and the names that start with F and the dF dice are not', () => {
  for (const formula of ['F', 'F+2', '2+F', ' F ', '(F)']) assert.deepEqual(reviewFormula(formula), { reason: 'changed' }, formula);
  for (const formula of ['dF', '4dF', 'Foo', 'F1', 'F_x', '1d20+Fe']) assert.equal(reviewFormula(formula), null, formula);
  // A parenthesis with modifiers after it is only read by the Dice Roller notation.
  assert.equal(reviewFormula('(4d6)kh3')?.reason, 'invalid');
});

test('braces, a signed count, a % die and a rolled target are changed', () => {
  for (const formula of ['{4d6+3d8}k4', '{5d6!!}>8', '(-2)d6', '2d66%+1', 'dS', 'dS+2', '3d6=1d6', '3d6<=1d6', '2d6+1d6!', '(1d4+(1d6/2))d6']) {
    assert.deepEqual(reviewFormula(formula), { reason: 'changed' }, formula);
  }
});

test('formulas that read the same are left alone', () => {
  for (const formula of ['2d6+3', '4d6kh3', '3d6>=3', '3d6<=3', '3d6=3', '4d6dl1', '4d6kh2', '1d20kh1', '2d6dl1', '1d6dl0', '(2*3)d6', '(1d4)d6', 'ataque+dex', '1d20+5', 'd%', '2dF']) {
    assert.equal(reviewFormula(formula), null, formula);
  }
});

test('a formula the Roll20 notation does not read is invalid, with its error', () => {
  const got = reviewFormula('2^3');
  assert.equal(got?.reason, 'invalid');
  assert.ok(got && 'error' in got && got.error.text.includes('**'));
});
