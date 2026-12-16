/**
 * Inline rolls of the Roll20 notation, `[[2d6]]`: what makes one and what stays a table of a note, where one
 * goes, what it is worth, and how it shows and colors.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { check, createRegistry, findLinks, isInlineRoll, reviewFormula, roll } from '../src/index.ts';
import type { DiceMessage, Outcome, RollRequest, TableSource } from '../src/index.ts';
import { parse } from '../src/roll20/parser.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { faces, resolver, rollFormula, script } from './helpers.ts';

/** Every table gives the text `target` with its target, and the targets that were asked for are kept. */
function tables(asked: string[] = []): NonNullable<RollRequest['table']> {
  return (target) => {
    asked.push(target);
    const source: TableSource = { pick: (random) => (random(), { text: target === '5' ? '5' : `row of ${target}` }) };
    return source;
  };
}

const fields = resolver({ dex: 3 });

/** The number a formula gives. */
function total(formula: string, random: () => number, extra: Partial<RollRequest> = {}): number {
  const { value } = rollFormula(formula, { random, resolve: fields, ...extra });
  assert.equal(value.kind, 'number', formula);
  return value.kind === 'number' ? value.value : NaN;
}

function failure(formula: string, request: Omit<RollRequest, 'notation'> = {}): DiceMessage {
  try {
    rollFormula(formula, { resolve: fields, ...request });
  } catch (e) {
    if (e instanceof DiceError) return e.detail;
    throw e;
  }
  throw new Error(`${formula} should fail`);
}

const node = (formula: string): unknown => parse(formula, BUILT_IN).node;

// What is a roll and what is a table

test('what is between the brackets decides: a roll, or a table of a note', () => {
  const rolls = ['3d6', '5+3', '2*3', '7%2', '2**3', '(1+2)*3', '1d6+[[2d6]]', ' 1d20 ', 'floor(5/2)', 'max(1, 2)', '{1d6, 2}kh1', '1d6[fire]', 'd20', '[[1d6]]', '3d6>[[1+3]]', 'dex+1d6'];
  for (const inside of rolls) assert.equal(isInlineRoll(inside), true, inside);
  // A table: a note, a heading or block, a column, a date, a number alone, a division, a sum of names.
  const tablesOf = ['Armas', 'Note#Heading', '#Heading', '#^bloco', '1d6|1', 'Arms#Damage|2', '5', '2026-12-16', '10/12', 'dex', 'Armas + Escudos', '1-3', '-5', '(5)', '', ' ', '1d6 fogo', '1d6 +', '2d6 2d6', '2d6 + 1d6 foo', '{1, 2}kh1', 'a|1d6', '1d6#x'];
  for (const inside of tablesOf) assert.equal(isInlineRoll(inside), false, inside);
});

test('a formula with a table in it reads it as a table, and a formula with a roll as a roll', () => {
  for (const formula of ['[[Armas]]', '[[5]]', '[[2026-12-16]]', '[[10/12]]', '[[dex]]', '[[Armas + Escudos]]', '[[Note#Heading]]', '[[1d6|1]]']) {
    assert.equal((node(formula) as { type: string }).type, 'table', formula);
  }
  for (const formula of ['[[2d6]]', '[[5+3]]', '[[ 3d6>[[1+3]] ]]']) {
    assert.equal((node(formula) as { type: string }).type, 'inline', formula);
  }
  const asked: string[] = [];
  for (const [formula, target] of [['[[5]]', '5'], ['[[2026-12-16]]', '2026-12-16'], ['[[10/12]]', '10/12'], ['[[dex]]', 'dex'], ['[[Armas + Escudos]]', 'Armas + Escudos'], ['[[1d6|1]]', '1d6']]) {
    asked.length = 0;
    rollFormula(formula, { random: script([0]), table: tables(asked), resolve: fields });
    assert.deepEqual(asked, [target], formula);
  }
});

test('links are found by counting the brackets, and the text left open is a label', () => {
  const found = findLinks('a [[1d6]]|x [[A|2]] [[ 3d6>[[1+3]] ]] [[1d6[fire]]] [[ ]] [[a[b]c]] [[fogo] 1d6');
  assert.deepEqual(
    found.map((link) => [link.inside, link.roll]),
    [['1d6', true], ['A|2', false], [' 3d6>[[1+3]] ', true], ['1d6[fire]', true], [' ', false]],
  );
  assert.deepEqual(findLinks('[[3d6>[[1+3]]]]').map((link) => [link.start, link.end]), [[0, 15]]);
  assert.deepEqual(findLinks('[[fogo] 1d6 [x]'), []);
});

// Reading

test('an inline roll is a value, the quantity and the faces of dice, and a target', () => {
  const lone = node('[[ 2d6 ]]') as { type: string; expr: { type: string; start: number; end: number }; start: number; end: number };
  assert.deepEqual([lone.type, lone.expr.type, lone.expr.start, lone.expr.end, lone.start, lone.end], ['inline', 'dice', 3, 6, 0, 9]);
  const quantity = node('[[2d6]]d5') as { type: string; count: { type: string }; faces: unknown };
  assert.equal(quantity.type, 'dice');
  assert.equal(quantity.count.type, 'inline');
  const sides = node('1d[[2d4]]') as { faces: { kind: string; expr: { type: string } } };
  assert.equal(sides.faces.kind, 'expr');
  assert.equal(sides.faces.expr.type, 'inline');
  const target = node('3d6>[[1+3]]') as { steps: { type: string; hits: { value: { type: string } }[] }[] };
  assert.equal(target.steps[0].hits[0].value.type, 'inline');
  for (const formula of ['[[1d6]]+[[1d6]]', '2*[[1d6]]', '-[[1d6]]', '([[1d6]])', '{[[1d6]], 5}kh1', 'max([[1d6]], 3)', '[[1d6]][label]', '[x] [[1d6]]', 'd[[2d4]]', '1d6!>[[1+3]]', '1d6r<[[1+1]]']) {
    assert.ok('ok' in check(formula, { notation: 'roll20' }), formula);
  }
});

test('the spaces and the brackets around the formula inside do not matter', () => {
  const dice = [faces(6, 2, 5, 3)];
  for (const formula of ['[[ 3d6>[[1+3]] ]]', '[[3d6>[[1+3]]]]', '[[ 3d6>[[ 1+3 ]] ]]']) {
    assert.equal(total(formula, script(...dice)), 1, formula);
  }
  assert.equal(rollFormula('[[ 3d6>[[1+3]] ]]', { random: script(...dice) }).breakdown, '([2, 5*, 3])');
});

test('a label inside stays, and a label that is not closed with a table is still a label', () => {
  const outcome = rollFormula('[[1d6[fire]]]', { random: script(faces(6, 4)) });
  assert.equal(outcome.breakdown, '([4][fire])');
  for (const formula of ['[[fogo] 1d6', '1d6 [[fogo]', '[[fogo]1d6', '1d6[[fogo]']) assert.equal(total(formula, script(faces(6, 2))), 2, formula);
});

// What it is worth

test('an inline roll is worth its total, with its dice drawn in the order they appear', () => {
  assert.equal(total('[[3d6]]', script(faces(6, 2, 3, 4))), 9);
  assert.equal(total('[[5+3]]', script()), 8);
  assert.equal(total('[[3d6]]+[[1d4]]', script(faces(6, 1, 1, 1), faces(4, 4))), 7);
  // The quantity is rolled first, and then the dice.
  assert.equal(total('[[2d6]]d5', script(faces(6, 3, 4), faces(5, 2, 5, 1, 1, 4, 3, 5))), 21);
  assert.equal(rollFormula('[[2d6]]d5', { random: script(faces(6, 3, 4), faces(5, 2, 5, 1, 1, 4, 3, 5)) }).breakdown, '[2, 5, 1, 1, 4, 3, 5]');
  // The faces: `1d[[2d4]]` is a die of 4 faces here.
  assert.equal(total('1d[[2d4]]', script(faces(4, 1, 3), faces(4, 4))), 4);
  // Like `(2d6)d5` and `1d(2d4)`.
  assert.equal(total('(2d6)d5', script(faces(6, 3, 4), faces(5, 2, 5, 1, 1, 4, 3, 5))), 21);
  assert.equal(total('1d(2d4)', script(faces(4, 1, 3), faces(4, 4))), 4);
});

test('a target is an inline roll rolled once for the dice', () => {
  assert.equal(total('3d6>[[1+3]]', script(faces(6, 2, 5, 6))), 2);
  // The target is rolled before the dice, as `5d6>(1d6)` is.
  assert.equal(total('3d6>[[1d4]]', script(faces(4, 3), faces(6, 2, 5, 6))), 2);
  assert.equal(total('3d6!>[[1+4]]', script(faces(6, 2, 6, 1, 3))), 12);
});

test('in a group it is one number and not dice', () => {
  const outcome = rollFormula('{[[1d6]], 5}kh1', { random: script(faces(6, 3)) });
  assert.deepEqual(outcome.value, { kind: 'number', value: 5 });
  assert.equal(outcome.breakdown, '{([3]), 5}');
  assert.equal(total('{[[2d6]], 5}kl1', script(faces(6, 6, 6))), 5);
  assert.equal(total('{[[2d6]]}kh1', script(faces(6, 6, 6))), 12);
  // Dice of the group beside it are still dice of the group.
  assert.equal(total('{[[1d6]], 1d6, 2d6}kh2', script(faces(6, 1, 4, 3, 3))), 4 + 6);
});

test('its dice count toward the limit, and a list does not fit', () => {
  assert.equal(failure('[[10001d6]]').code, 'tooManyDice');
  assert.equal(failure('[[5000d6]]d6', { random: () => 0.99 }).code, 'tooManyDice');
  assert.equal(failure('5000d6+[[5001d6]]', { random: () => 0.5 }).code, 'tooManyDice');
  assert.equal(failure('[[repeat(2, 1d6)]]').code, 'listHere');
  assert.equal(failure('[[repeat(2, 1d6)]]d6').code, 'listHere');
  assert.equal(failure('1d[[repeat(2, 1d6)]]').code, 'listHere');
  assert.equal(failure('3d6>[[repeat(2, 1d6)]]').code, 'listHere');
});

test('the average applies inside it', () => {
  const outcome = rollFormula('[[2d6]]+1', { average: true });
  assert.deepEqual(outcome.value, { kind: 'number', value: 8 });
  assert.equal(outcome.breakdown, '([3.5, 3.5])+1');
  assert.equal(total('[[2d6]]d6', () => 0, { average: true }), 24.5);
});

test('a table inside an inline roll is a table, and a cell that is a roll is a number', () => {
  const asked: string[] = [];
  assert.equal(failure('[[ [[Armas]] + 1 ]]', { random: script([0]), table: tables(asked) }).code, 'notNumber');
  assert.deepEqual(asked, ['Armas']);
  assert.equal(total('[[ [[5]] + 1 ]]', script([0]), { table: tables() }), 6);
});

// Breakdown

test('the breakdown shows an inline roll in parentheses, and keeps the form when it is the whole formula', () => {
  const show = (formula: string, ...dice: number[][]): string => rollFormula(formula, { random: script(...dice) }).breakdown;
  assert.equal(show('[[3d6]]', faces(6, 1, 3, 5)), '([1, 3, 5])');
  assert.equal(show('1d6+[[2d6]]', faces(6, 2, 3, 4)), '[2]+([3, 4])');
  assert.equal(show('[[2d6]]+1', faces(6, 3, 4)), '([3, 4])+1');
  assert.equal(show('[[5+3]]'), '(5+3)');
  assert.equal(show('[[1d6 + [[1d4]]]]', faces(6, 2), faces(4, 3)), '([2] + ([3]))');
});

// Highlight

test('the dice of an inline roll color the result it is part of, as in Roll20', () => {
  const colored = (formula: string, ...dice: number[][]): Outcome['highlight'] => rollFormula(formula, { random: script(...dice) }).highlight;
  assert.equal(colored('[[1d20]]', faces(20, 20)), 'max');
  assert.equal(colored('[[1d20]]', faces(20, 1)), 'min');
  assert.equal(colored('[[1d20]]', faces(20, 10)), null);
  assert.equal(colored('[[2d6]]', faces(6, 6, 1)), 'mixed');
  // Checked in Roll20: a 20 colors the total, inside (`/roll [[1d20]]+1`) and outside (`/roll [[1d1]]+1d20`).
  assert.equal(colored('[[1d20]]+1', faces(20, 20)), 'max');
  assert.equal(colored('1+[[1d20]]', faces(20, 1)), 'min');
  assert.equal(colored('[[1d20]]+1', faces(20, 10)), null);
  assert.equal(colored('[[1d6]]+1d20', faces(6, 3), faces(20, 20)), 'max');
  // A d1 is at its largest and at its smallest face, as in `1d1+1d20`.
  assert.equal(colored('[[1d1]]+1d20', faces(1, 1), faces(20, 20)), 'mixed');
  assert.equal(colored('[[1d20]]+[[1d20]]', faces(20, 20, 1)), 'mixed');
  assert.equal(colored('-[[1d20]]', faces(20, 20)), 'max');
  assert.equal(colored('([[1d20]])', faces(20, 20)), 'max');
  assert.equal(colored('[[ [[1d20]]+1 ]]+1', faces(20, 20)), 'max');
  assert.equal(colored('floor([[1d20]]/2)', faces(20, 20)), 'max');
  assert.equal(colored('[[1d20cs>19]]+1', faces(20, 19)), 'max');
  // The dice discarded, inside or by a group or a function around it, do not count.
  assert.equal(colored('[[2d20kh1]]+1', faces(20, 1, 12)), null);
  assert.equal(colored('{[[1d20]], 5}kh1', faces(20, 20)), 'max');
  assert.equal(colored('{[[1d20]], 5}kh1', faces(20, 1)), null);
  assert.equal(colored('max([[1d20]], 5)', faces(20, 1)), null);
  // As the quantity, the faces or a target, a roll colors nothing, like `(1d1)d6`.
  assert.equal(colored('[[1d1]]d6', faces(1, 1), faces(6, 6)), 'max');
  assert.equal(colored('1d[[1d1]]', faces(1, 1), faces(1, 1)), 'mixed');
  assert.equal(colored('3d6>[[1d1]]', faces(6, 3, 4, 5), faces(1, 1)), null);
});

test('what is around an inline roll does not change its breakdown', () => {
  const show = (formula: string, ...dice: number[][]): string => rollFormula(formula, { random: script(...dice) }).breakdown;
  assert.equal(show('{[[1d6]], 5}kh1', faces(6, 1)), '{([1]), 5}');
  assert.equal(show('max([[1d6]], 5)', faces(6, 1)), 'max(([1]), 5)');
  assert.equal(show('{[[2d6>5]], 5}>3', faces(6, 5, 2)), '{([5*, 2]), 5}');
});

test('the highlight a function sets inside an inline roll goes out with it', () => {
  const functions = createRegistry([['fumble', { args: { min: 1, max: 1 }, evaluate: ([arg]) => ({ items: arg.roll().items.map((item) => ({ ...item, highlight: 'min' as const })) }) }]]);
  assert.equal(rollFormula('[[fumble(1d20)]]+1', { random: script(faces(20, 20)), functions }).highlight, 'min');
});

// Errors

test('an unclosed roll is a label, and the errors inside are the errors of the formula inside', () => {
  assert.equal(failure('[[2d6').code, 'missingBracket');
  assert.equal(failure('[[2d6]').code, 'endsEarly');
  assert.equal(failure('1d6 [[2d6').code, 'missingBracket');
  assert.equal(failure('[[ 1d0 + [[1d6]] ]]').code, 'noFaces');
  assert.equal(failure('[[ [[1d6]] / 0 ]]').code, 'divZero');
  assert.deepEqual(failure('[[ [[1d6]] x ]]').vars, { char: 'x', pos: 12 });
  assert.equal(failure('[[ [[1d6]] + ]]').code, 'unexpected');
  assert.equal(failure('[[1d6]] [[1d6]]').code, 'unexpected');
  assert.equal(failure('1d6 [[2d6]]').code, 'unexpected');
  assert.equal(failure('[[2d6]]3').code, 'unexpected');
});

test('nothing, or only spaces, between the brackets is not a table', () => {
  for (const formula of ['[[ ]]', '1+[[ ]]', '[[  ]]']) assert.equal(failure(formula).code, 'tableShape', formula);
});

test('inline rolls too deep are an error, and a text with many brackets is read quickly', () => {
  const nested = (n: number): string => '[['.repeat(n) + '1d6' + ']]'.repeat(n);
  assert.equal(total(nested(30), script(faces(6, 4))), 4);
  assert.equal(failure(nested(150)).code, 'tooDeep');
  for (const formula of [`${'[[a'.repeat(200)}${']]'.repeat(200)}`, `${'[[1d6'.repeat(150)}${']]'.repeat(150)}`, `${'[['.repeat(300)}${']]'.repeat(299)}`, `${'[[1d6]]'.repeat(100)}`, `1d6${'+[[1d6]]'.repeat(100)}`, `[[${'1+'.repeat(400)}1]]`]) {
    const started = performance.now();
    const result = check(formula, { notation: 'roll20' });
    assert.ok('ok' in result || 'error' in result);
    assert.ok(performance.now() - started < 5000, `${formula.slice(0, 20)}... took too long`);
  }
});

// The other notation

test('the Dice Roller notation does not read an inline roll, and says the Roll20 one does', () => {
  for (const formula of ['[[2d6]]', '[[2d6]]d5', '1d[[2d4]]', '[[5+3]]']) {
    const result = roll(formula, { notation: 'diceroller', random: () => 0.5 });
    assert.ok('error' in result, formula);
    assert.equal(result.otherNotation, 'roll20', formula);
    const checked = check(formula, { notation: 'diceroller' });
    assert.ok('error' in checked && checked.otherNotation === 'roll20', formula);
  }
  // Nothing of it was ever written in that notation, so there is nothing to review.
  assert.equal(reviewFormula('[[2d6]]'), null);
  assert.equal(reviewFormula('2d6+3'), null);
});
