/** The RPG Dice Roller notation: what the parity with the library does not check, such as the breakdown, the errors and the comments. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { check, createEngine, edit, random } from './all.ts';
import type { Outcome } from './all.ts';

const engine = createEngine({ notation: 'rpgdiceroller' });

/** The random source that makes each die of `sides` faces show the given faces, in order; it fails when they are not used exactly. */
function faces(sides: number, ...values: number[]): () => number {
  const left = [...values];
  return () => {
    const value = left.shift();
    assert.ok(value !== undefined, 'more dice than expected');
    return (value - 0.5) / sides;
  };
}

const roll = (formula: string, sides = 6, ...values: number[]): Outcome => {
  const got = engine.roll(formula, { random: faces(sides, ...values) });
  assert.equal(got.draws.length, values.length, 'fewer dice than expected');
  return got;
};
const code = (formula: string): string => {
  const got = engine.tryRoll(formula, { random: () => 0.5 });
  return got.ok ? `ok: ${got.text}` : got.error.code;
};

test('it is a notation that a program can pick, and auto never picks it', () => {
  assert.equal(roll('1d6', 6, 3).notation, 'rpgdiceroller');
  assert.deepEqual(check('4d6kh3', { notation: 'rpgdiceroller' }), { ok: true, end: 6, notation: 'rpgdiceroller' });
  assert.equal(check('4d6!!p', { notation: 'auto' }).notation, 'plain');
});

test('the modifiers run in the order of the library, and not in the written one', () => {
  assert.equal(roll('2d6kh1!', 6, 6, 2, 3).breakdown, roll('2d6!kh1', 6, 6, 2, 3).breakdown);
  assert.equal(roll('2d6>3min4', 6, 1, 2).total, 2);
  assert.equal(roll('3d6kh1max4', 6, 6, 5, 1).total, 4);
});

test('s after a group puts the dice of each expression in order, and not the expressions', () => {
  const four = (formula: string): string => roll(formula, 6, 3, 5, 1, 6).breakdown;
  const six = (formula: string): string => roll(formula, 6, 3, 5, 1, 6, 2, 4).breakdown;
  assert.equal(four('{4d6}s'), '{[1, 3, 5, 6]}');
  assert.equal(four('{4d6}sa'), '{[1, 3, 5, 6]}');
  assert.equal(four('{4d6}sd'), '{[6, 5, 3, 1]}');
  assert.equal(six('{4d6 + 2d6}sd'), '{[6, 5, 3, 1] + [4, 2]}');
  assert.equal(six('{2d6, 4d6}s'), '{[3, 5], [1, 2, 4, 6]}');
  // The order of the group wins over the one of a die, and the marks go with the dice.
  assert.equal(four('{4d6sa}sd'), '{[6, 5, 3, 1]}');
  assert.equal(four('{4d6}kh3sd'), '{[6, 5, 3, 1d]}');
  assert.equal(six('{4d6}sd + 2d6'), '{[6, 5, 3, 1]} + [2, 4]');
  // Inside a function and parentheses too.
  assert.equal(four('{abs(4d6)}sd'), '{abs([6, 5, 3, 1])}');
  assert.equal(six('{max(2d6, 1) + (4d6)}s'), '{max([3, 5], 1) + ([1, 2, 4, 6])}');
  // Only the text changes: the dice of the result stay as they fell.
  assert.deepEqual(roll('{4d6}sd', 6, 3, 5, 1, 6).dice.map((die) => die.value), [3, 5, 1, 6]);
});

test('a modifier that is written again takes the place of the first, and kh and kl both act', () => {
  assert.equal(roll('4d6kh1kh3', 6, 1, 2, 3, 4).total, 9);
  // Each one drops what it does not keep.
  assert.equal(roll('4d6kh1kl1', 6, 1, 2, 3, 4).total, 0);
  assert.equal(roll('4d6kh3kl3', 6, 1, 2, 3, 4).total, 5);
  assert.equal(roll('2d6>1>5', 6, 2, 6).total, 1);
  assert.equal(roll('1d6min1min5', 6, 1).total, 5);
});

test('min and max change the value of a die, and the breakdown marks it', () => {
  assert.equal(roll('3d6min2max5', 6, 1, 3, 6).breakdown, '[2^, 3, 5v]');
  assert.equal(roll('1d6min-2', 6, 1).total, 1);
  assert.equal(roll('1d6min1.5', 6, 1).total, 1.5);
});

test('a penetrating die loses 1 on each extra die', () => {
  assert.equal(roll('1d6!p', 6, 6, 6, 3).total, 6 + 5 + 2);
  assert.equal(roll('1d6!!p', 6, 6, 6, 3).total, 6 + 5 + 2);
});

test('u draws again a value that came out before', () => {
  assert.equal(roll('3d6u', 6, 4, 4, 4, 2, 2, 5).total, 11);
  assert.equal(roll('2d6uo', 6, 4, 4, 4).total, 8);
});

test('a target counts, and a failure takes 1', () => {
  const got = roll('4d6>4f<2', 6, 6, 5, 1, 3);
  assert.equal(got.total, 1);
  assert.equal(got.breakdown, '[6*, 5*, 1-, 3]');
});

test('cs and cf only mark, and with no target they are the highest and the lowest face', () => {
  assert.equal(roll('1d20cs>=18', 20, 18).highlight, 'max');
  assert.equal(roll('1d20cs>=18', 20, 18).total, 18);
  assert.equal(roll('1d20cf<=3', 20, 3).highlight, 'min');
  assert.equal(roll('1d20cs', 20, 20).highlight, 'max');
  assert.equal(roll('1dF', 3, 3).highlight, null);
  assert.equal(roll('1dFcs', 3, 3).highlight, 'max');
  assert.equal(roll('1dFcf', 3, 1).highlight, 'min');
});

test('a calculation of numbers can be the count and the faces, and a fraction is cut', () => {
  assert.equal(roll('(1+1)d(2*3)', 6, 4, 5).total, 9);
  assert.equal(roll('(5/2)d6', 6, 4, 5).total, 9);
  assert.equal(roll('((1+1)*2-1)d(12/2)', 6, 1, 2, 3).total, 6);
  assert.equal(roll('(-1+3)d6', 6, 4, 5).total, 9);
  for (const formula of ['(1d4)d6', '(1-1)d6', '(1-3)d6', '1d(1d6)', '(floor(2))d6', '1d(floor(6))', '({1}+1)d6', '(1+1d4)d6', '(-1d4)d6', '(-(1d4))d6']) assert.equal(code(formula), 'unexpected', formula);
  assert.equal(code('1d(1-3)'), 'noFaces');
  assert.equal(code('(1/0)d6'), 'divZero');
  assert.equal(code('1d2000000000'), 'tooLarge');
  assert.equal(code('1d(1000000000*2)'), 'faceTooLarge');
  assert.equal(code('(1000000000*2)d6'), 'tooManyDice');
});

test('an explosion, a reroll and a different value stop at 1000 for each die (Safeguard S67)', () => {
  const draws = (formula: string, value: number): number => engine.roll(formula, { random: () => value }).draws.length;
  assert.equal(draws('1d1!', 0.5), 1001);
  assert.equal(draws('1d1!!', 0.5), 1001);
  assert.equal(draws('1d6r<=6', 0.5), 1001);
  assert.equal(draws('2d6u', 0.5), 1002);
});

test('the comment after the formula is the comment of the roll, and a label stays in the breakdown', () => {
  const label = roll('1d6 [fire] + 2 # the big one', 6, 4);
  assert.equal(label.breakdown, '[4] [fire] + 2 # the big one');
  assert.equal(label.comment, 'the big one');
  assert.equal(roll('1d6 // 2d6', 6, 4).comment, '2d6');
  assert.equal(roll('1d6 #', 6, 4).comment, null);
  assert.equal(roll('1d6 /* a */', 6, 4).comment, null);
  assert.equal(roll('1d6 # one\n + 1 # two', 6, 4).comment, 'two');
  assert.equal(roll('1d6 # one\n + 1 # two', 6, 4).total, 5);
  assert.equal(code('1d6 [fire'), 'missingBracket');
  assert.equal(code('1d6 /* fire'), 'missing');
});

test('a wrong formula says what is wrong and where', () => {
  const wrong: [string, string][] = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['1d6+', 'endsEarly'],
    ['(1d6', 'missingClose'],
    ['1d6)', 'unmatchedClose'],
    ['()', 'unmatchedClose'],
    ['{1d6', 'missing'],
    ['{1d6)', 'unexpected'],
    ['1d', 'missingFaces'],
    ['1d +2', 'missingFaces'],
    ['1dx', 'unexpected'],
    ['1.5d6', 'wholeDice'],
    ['0d6', 'unexpected'],
    ['dF.3', 'unexpected'],
    ['4d6x', 'unknownModifier'],
    ['{4d6}min2', 'unknownModifier'],
    ['4d6>', 'conditionNumber'],
    ['4d6>2f', 'endsEarly'],
    ['4d6kh', 'endsEarly'],
    ['4d6min', 'endsEarly'],
    ['4d6min-', 'endsEarly'],
    ['foo(1)', 'unknownFunction'],
    ['foo+1', 'unexpected'],
    ['floor()', 'functionArgs'],
    ['floor( )', 'functionArgs'],
    ['max(1)', 'functionArgs'],
    ['max(1,2,3)', 'functionArgs'],
    ['--1d6', 'unexpected'],
    ['-', 'endsEarly'],
    ['- 2', 'unexpected'],
    ['{{1d6}}', 'unexpected'],
    ['1/0', 'divZero'],
  ];
  for (const [formula, expected] of wrong) assert.equal(code(formula), expected, formula);
  const at = engine.tryRoll('4d6 kh3');
  assert.ok(!at.ok);
  assert.equal(at.error.text, '"k" does not fit at position 5.');
});

test('a formula of another notation says which one reads it, and no error suggests this one', () => {
  const other = (formula: string, notation: 'plain' | 'obsidiandiceroller' | 'rpgdiceroller'): string | undefined => {
    const got = check(formula, { notation });
    assert.ok(!got.ok, formula);
    return got.otherNotation;
  };
  assert.equal(other('4d6r1', 'rpgdiceroller'), 'plain');
  assert.equal(other('1d66%', 'rpgdiceroller'), 'obsidiandiceroller');
  assert.equal(other('2g1y', 'rpgdiceroller'), undefined);
  assert.equal(other('4d6!!p', 'plain'), undefined);
  assert.equal(other('4d6uo', 'obsidiandiceroller'), undefined);
});

test('the limits of length and of depth are the ones of the other notations (Safeguards S5, S6 and S21)', () => {
  assert.equal(code(`1${'+1'.repeat(500)}`), 'tooLong');
  assert.equal(code(`${'('.repeat(100)}1${')'.repeat(100)}`), 'tooDeep');
  assert.equal(code(`${'('.repeat(99)}1${')'.repeat(99)}`).slice(0, 2), 'ok');
  assert.equal(code(`${'abs('.repeat(100)}1${')'.repeat(100)}`), 'tooDeep');
  assert.equal(code(`${'('.repeat(98)}1+1${')'.repeat(98)}d6`).slice(0, 2), 'ok');
  assert.equal(code(`1${'^1'.repeat(499)}`).slice(0, 2), 'ok');
  // A long chain of numbers is a count, and it does not use the stack.
  const long = createEngine({ notation: 'rpgdiceroller', limits: { length: 10000 } });
  assert.equal(long.roll(`(1${'+0'.repeat(4990)})d6`, { random: () => 0.5 }).total, 4);
});

test('the average uses the picks and leaves out the explosions and the rerolls', () => {
  const average = (formula: string): number | null => engine.roll(formula, { average: true }).total;
  assert.equal(average('4d6kh3'), 10.5);
  assert.equal(average('2d6!+1'), 8);
  assert.equal(average('2d6r<3'), 7);
  assert.equal(average('4dF.1'), 0);
});

test('a comment in the middle of a formula does not go into the parts of a roll, and a label does', () => {
  const parts = edit(roll('1d6 # a - b\n - 1d6 /* c + d */ [e-f] // g\n+ 2 [h] # i', 6, 4, 1));
  assert.deepEqual(
    parts.map(({ op, text }) => [op, text]),
    [
      ['+', '1d6'],
      ['-', '1d6 /* c + d */ [e-f]'],
      ['+', '2 [h]'],
    ],
  );
  // Any part can be the first one.
  const moved = engine.roll([parts[1], parts[0], parts[2]], { random: () => 0.99 });
  assert.deepEqual([moved.text, moved.draws.length], ['-1d6 /* c + d */ [e-f]+1d6+2 [h] = -[1] /* c + d */ [e-f]+[4]+2 [h] = 5', 2]);
  // Without this error, the comment would hide the next part.
  const hidden = engine.tryRoll([{ text: '1d6 # a' }, { text: '5' }]);
  assert.ok(!hidden.ok);
  assert.equal(hidden.error.text, 'Part 1: "#" does not fit at position 5.');
});

test('a part with a remainder keeps its sign in parentheses, because the remainder has the sign of the divisor', () => {
  const got = roll('1d6 + -3%7 - 2*9%5 - 4', 6, 2);
  const parts = edit(got);
  assert.deepEqual(
    parts.map(({ op, text }) => [op, text]),
    [
      ['+', '1d6'],
      ['+', '(-3%7)'],
      ['-', '(2*9%5)'],
      ['-', '4'],
    ],
  );
  assert.equal(got.total, 2 + 4 - 3 - 4);
  assert.equal(engine.roll(parts).total, got.total);
  assert.equal(engine.roll([parts[2], parts[3], parts[1], parts[0]]).total, got.total);
});

const recorded = (JSON.parse(readFileSync(new URL('./fixtures/rpgdiceroller/recorded.json', import.meta.url), 'utf8')) as { cases: [string, number][] }).cases;

test('rollAsync, dice from outside that are left to the engine, and an edit with no change give the same roll', async () => {
  let edited = 0;
  for (const [formula, seed] of recorded) {
    const source = () => ({ random: random.seeded(seed), rollId: 'x' });
    const got = engine.roll(formula, source());
    assert.equal((await engine.rollAsync(formula, source())).text, got.text, formula);
    const outside = engine.tryRoll(formula, { ...source(), rollDice: (dice) => dice.map(() => null) });
    if (outside.ok) assert.equal(outside.total, got.total, formula);
    // Dice that can never be different, 1000 times and with an attempt for each, are more work than a roll may take (Safeguard S34).
    else assert.deepEqual([formula, outside.error.code], ['4dFu', 'tooManySteps']);
    const again = engine.roll(edit(got), {
      random: () => {
        throw new Error(`${formula}: a die was rolled again`);
      },
    });
    assert.equal(again.total, got.total, formula);
    if (again.dice.length > 0) edited++;
  }
  assert.ok(edited > 1500);
});
