/**
 * What the formulas of the Dice Roller notation are worth: totals, breakdowns, highlights, averages and errors, with dice
 * that are chosen here. The number in each name is the rule of `specs/engines.md` that the test is about. How a formula is
 * read is in `notation.test.ts`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { obsidiandiceroller, random, roll, tryRoll } from './all.ts';
import type { Outcome, Resolved, RollOptions } from './all.ts';
import { english, faces, ranged } from './helpers.ts';

const DR: RollOptions = { notation: 'obsidiandiceroller' };

/** Rolls with exactly these random numbers: one that is missing or left over is a failure. */
function rolled(formula: string, numbers: number[], options: RollOptions = {}): Outcome {
  const outcome = roll(formula, { ...DR, random: random.sequence(numbers), ...options });
  assert.equal(outcome.draws.length, numbers.length, `${formula} left some dice out`);
  return outcome;
}

/** The total and the breakdown of a formula with these dice. */
function gives(formula: string, numbers: number[], total: number, breakdown: string, options: RollOptions = {}): void {
  const outcome = rolled(formula, numbers, options);
  assert.deepEqual([outcome.total, outcome.breakdown], [total, breakdown], formula);
}

/** The total of a formula with no dice. */
const worth = (formula: string): number | null => rolled(formula, []).total;

const highlight = (formula: string, ...numbers: number[][]): Outcome['highlight'] => rolled(formula, numbers.flat()).highlight;

/** The average and its breakdown: no random number is taken. */
function average(formula: string): [number | null, string] {
  const outcome = rolled(formula, [], { average: true });
  return [outcome.total, outcome.breakdown];
}

const fails = (formula: string, options: RollOptions = {}): string => {
  const result = tryRoll(formula, { ...DR, random: () => 0, ...options });
  assert.ok(!result.ok, `${formula} should fail`);
  return result.error.text;
};

/** Saved formulas of this notation, and numbers. */
const saved = (names: Record<string, string | number>) => (name: string): Resolved | undefined => {
  const found = Object.hasOwn(names, name) ? names[name] : undefined;
  return typeof found === 'string' ? { formula: found, notation: 'obsidiandiceroller' } : found;
};

test('the numbers of the helpers are in the middle of each face', () => {
  assert.deepEqual(faces(4, 1, 2, 4), [0.125, 0.375, 0.875]);
  assert.deepEqual(faces(8), []);
  // A face of a real die is the only one that its number gives.
  for (const sides of [2, 7, 100]) for (let face = 1; face <= sides; face++) assert.equal(Math.floor(faces(sides, face)[0] * sides) + 1, face);
});

// Rule 1

test('dice roller 1: the breakdown is the formula as written, with the dice in place of each term', () => {
  gives(' 2 d8 +  4 ', faces(8, 3, 7), 14, '[3, 7] +  4');
  gives('{d8}*{2}', faces(8, 5), 10, '{[5]}*{2}');
});

// Rule 2: calculations

test('dice roller 2: a calculation goes by the strength of its operators', () => {
  const cases: [string, number][] = [['7-3-2', 2], ['7-(3-2)', 6], ['2+3*4', 14], ['12/3/2', 2], ['18/4', 4.5], ['2*3^2', 18], ['2^2^3', 256], ['(2^2)^3', 64], ['.5*8', 4]];
  for (const [formula, total] of cases) assert.equal(worth(formula), total, formula);
});

test('dice roller 2: a sign before a power is of the power, and one after ^ is of what is raised', () => {
  const cases: [string, number][] = [['-4^2', -16], ['(-4)^2', 16], ['4^-1', 0.25], ['-2*-5', 10], ['3--2', 5], ['3-+2', 1], ['+-+6', -6]];
  for (const [formula, total] of cases) assert.equal(worth(formula), total, formula);
});

test('dice roller 2: a term of dice is a value like any other', () => {
  gives('3*2d4-d10', [...faces(4, 2, 3), ...faces(10, 9)], 6, '3*[2, 3]-[9]');
  gives('-(d4+1)*2', faces(4, 3), -8, '-([3]+1)*2');
  gives('2^d4', faces(4, 3), 8, '2^[3]');
});

test('dice roller 2: a division by zero is an error, also when a die gives the zero', () => {
  assert.equal(fails('4/(2-2)'), english('divZero'));
  assert.equal(fails('d8/(d4-1)'), english('divZero'));
});

test('dice roller 2: a result that is not finite is an error', () => {
  for (const formula of ['9^999', '(-2)^.5', '0^-2']) assert.equal(fails(formula), english('notFinite'), formula);
});

// Rule 3: parentheses

test('dice roller 3: a count in parentheses is rolled before its dice, and does not show', () => {
  gives('(d4+1)d8', [...faces(4, 2), ...faces(8, 5, 1, 6)], 12, '[5, 1, 6]');
});

test('dice roller 3: modifiers after the parentheses of a lone die are its own', () => {
  gives('(4d8)k2+1', faces(8, 3, 8, 1, 6), 15, '[3d, 8, 1d, 6]+1');
  gives('(3d8dl1)dl1', faces(8, 3, 8, 1), 8, '[3d, 8, 1d]');
  gives('(2d8!)dl1', faces(8, 8, 2, 5), 13, '[8!, 5, 2d]');
});

test('dice roller 3: parentheses with nothing after them show in the breakdown', () => {
  gives('(2d8k1)*2', faces(8, 3, 4), 8, '([3d, 4])*2');
});

// Rule 4: the dice

test('dice roller 4: one die with no count, and 100 faces with no faces', () => {
  gives('d12', faces(12, 11), 11, '[11]');
  gives('2d', faces(100, 64, 9), 73, '[64, 9]');
  gives('d%', faces(100, 100), 100, '[100]');
});

test('dice roller 4: the ends of a die', () => {
  assert.equal(roll('d12', { ...DR, random: () => 0 }).total, 1);
  assert.equal(roll('d12', { ...DR, random: () => 0.9999999 }).total, 12);
  assert.equal(roll('d[-4,6]', { ...DR, random: () => 0 }).total, -4);
  assert.equal(roll('d[-4,6]', { ...DR, random: () => 0.9999999 }).total, 6);
});

test('dice roller 4: the Fate die goes from -1 to 1', () => {
  gives('5dF', ranged(-1, 1, 1, 1, 0, -1, 1), 2, '[1, 1, 0, -1, 1]');
  gives('F-1', ranged(-1, 1, -1), -2, '[-1]-1');
});

test('dice roller 4: a die from one face to another', () => {
  gives('3d[4,7]', ranged(4, 7, 4, 7, 6), 17, '[4, 7, 6]');
  gives('d[-2-2]', ranged(-2, 2, -1), -1, '[-1]');
});

test('dice roller 4: a die of these faces only, where a face that is written twice comes out more', () => {
  // The number of a list says the place in it.
  gives('4d[2,20,2,7]', faces(4, 1, 2, 3, 4), 31, '[2, 20, 2, 7]');
});

test('dice roller 4: a die for each digit, read together', () => {
  gives('d48%', [...faces(4, 3), ...faces(8, 6)], 36, '[3,6]');
  gives('2d34%', [...faces(3, 1), ...faces(4, 4), ...faces(3, 2), ...faces(4, 1)], 35, '[1,4 | 2,1]');
});

test('dice roller 4: a digit 0 is always 0 and takes no random number', () => {
  gives('d305%', [...faces(3, 2), ...faces(5, 4)], 204, '[2,0,4]');
  gives('d07%', faces(7, 5), 5, '[5]');
  gives('3d0%', [], 0, '[0 | 0 | 0]');
});

test('dice roller 4: d48 has 48 faces, and d48% has a die of 4 and one of 8', () => {
  gives('d48', faces(48, 39), 39, '[39]');
});

test('dice roller 4: a stunt die is three dice, and doubles give the points of the third', () => {
  const plain = rolled('dS+2', faces(6, 1, 4, 6));
  assert.deepEqual([plain.total, plain.breakdown, plain.notes], [13, '[1, 4], 6+2', []]);
  // Any two of them are a double.
  for (const [dice, shown, points] of [[[4, 4, 1], '[4, 4], 1S', 1], [[2, 5, 5], '[2, 5], 5S', 5], [[3, 1, 3], '[3, 1], 3S', 3]] as const) {
    const outcome = rolled('1dS', faces(6, ...dice));
    assert.equal(outcome.breakdown, shown);
    assert.deepEqual(outcome.notes.map((note) => note.text), [english('stuntPoints', { points })]);
  }
});

// Rule 5: explosions

test('dice roller 5: ! throws one more die for each one with the largest face, once', () => {
  gives('3d8!', faces(8, 8, 4, 8, 8, 1), 29, '[8!, 8, 4, 8!, 1]');
});

test('dice roller 5: a number after ! is the most explosions of each die', () => {
  // The first die stops at the 2, and the second one after three more dice.
  gives('2d8!3', faces(8, 8, 8, 8, 8, 2, 8, 8, 8), 58, '[8!, 8!, 8!, 2, 8!, 8!, 8!, 8]');
});

test('dice roller 5: !! adds the explosions to the die', () => {
  gives('2d8!!', faces(8, 8, 5, 8), 21, '[16!, 5]');
  gives('2d8!!4', faces(8, 8, 1, 8, 8, 3), 28, '[27!, 1]');
});

test('dice roller 5: !i goes on until the die stops, or 100 times', () => {
  gives('d8!i', faces(8, 8, 8, 8, 5), 29, '[8!, 8!, 8!, 5]');
  assert.equal(rolled('d1!i', Array<number>(101).fill(0.5)).total, 101);
  assert.equal(rolled('d1!!5000', Array<number>(101).fill(0.5)).breakdown, '[101!]');
});

test('dice roller 5: ! and !! together act in the order they are written', () => {
  // The 8 is 10 with its explosion, and no die shows 8 any more.
  gives('2d8!!!', faces(8, 8, 3, 2), 13, '[10!, 3]');
  gives('2d8!!!!', faces(8, 8, 3, 2), 13, '[10!, 3]');
});

test('dice roller 5: a repeated ! keeps only the last one', () => {
  gives('d8!4!', faces(8, 8, 8), 16, '[8!, 8]');
  gives('2d8!>1!>6', faces(8, 7, 4, 2), 13, '[7!, 2, 4]');
});

test('dice roller 5: zero explosions are one', () => {
  gives('1d8!0', faces(8, 8, 1), 9, '[8!, 1]');
});

// Rule 5: rerolls

test('dice roller 5: r throws again a die with the smallest face, once', () => {
  gives('3d8r', faces(8, 1, 6, 1, 1, 7), 14, '[1r, 6, 7r]');
});

test('dice roller 5: a number after r is the most times of each die, and i is up to 100', () => {
  gives('2d8r2', faces(8, 1, 1, 1, 1, 4), 5, '[1r, 4r]');
  gives('d8ri', faces(8, 1, 1, 1, 1, 3), 3, '[3r]');
  assert.equal(rolled('d1ri', Array<number>(101).fill(0.5)).total, 1);
});

test('dice roller 5: an r after a ! also sees the dice of the explosions', () => {
  gives('2d8!r', faces(8, 8, 5, 1, 3), 16, '[8!, 3r, 5]');
});

test('dice roller 5: a ! after an r explodes the dice as they are after it', () => {
  gives('2d8r!', faces(8, 1, 5, 8, 2), 15, '[8r!, 2, 5]');
});

// Rule 5: unique and sort

test('dice roller 5: u throws again the dice that repeat a value', () => {
  gives('4d8u', faces(8, 6, 6, 2, 6, 2, 3, 5), 16, '[6, 2u, 3u, 5u]');
});

test('dice roller 5: unique tries 100 times to separate equal dice, and then keeps what it has', () => {
  // Safeguard S8 (docs/safeguards.md): two dice, and one more throw in each of the 100 rounds.
  gives('2d8u', faces(8, ...Array<number>(102).fill(4)), 8, '[4, 4u]');
});

test('dice roller 5: u does nothing when there are more dice than different faces', () => {
  gives('3d2u', faces(2, 1, 1, 2), 4, '[1, 1, 2]');
  // Two of the three faces are the same.
  gives('3d[5,5,9]u', faces(3, 1, 2, 3), 19, '[5, 5, 9]');
});

test('dice roller 5: s and sa go up, sd goes down, and the last one counts', () => {
  gives('4d8s', faces(8, 5, 2, 8, 3), 18, '[2, 3, 5, 8]');
  gives('4d8sa', faces(8, 5, 2, 8, 3), 18, '[2, 3, 5, 8]');
  gives('4d8sd', faces(8, 5, 2, 8, 3), 18, '[8, 5, 3, 2]');
  gives('4d8sds', faces(8, 5, 2, 8, 3), 18, '[2, 3, 5, 8]');
});

test('dice roller 5: a modifier after an s acts on the dice in their new order', () => {
  gives('3d8s!', faces(8, 8, 3, 8, 1, 2), 22, '[3, 8!, 1, 8!, 2]');
  gives('3d8!s', faces(8, 8, 3, 8, 1, 2), 22, '[1, 2, 3, 8!, 8!]');
});

// Rule 5: keep and drop

test('dice roller 5: kh and k keep the highest dice, and kl the lowest', () => {
  gives('4d12kh2', faces(12, 7, 11, 2, 9), 20, '[7d, 11, 2d, 9]');
  gives('4d12k', faces(12, 7, 11, 2, 9), 11, '[7d, 11, 2d, 9d]');
  gives('4d12kl3', faces(12, 7, 11, 2, 9), 18, '[7, 11d, 2, 9]');
});

test('dice roller 5: dl drops the lowest dice, and dh the highest', () => {
  gives('4d12dl', faces(12, 7, 11, 2, 9), 27, '[7, 11, 2d, 9]');
  gives('4d12dh3', faces(12, 7, 11, 2, 9), 2, '[7d, 11d, 2, 9d]');
});

test('dice roller 5: keeping or dropping more dice than there are, or none', () => {
  gives('2d12kh5', faces(12, 7, 3), 10, '[7, 3]');
  gives('2d12kl0', faces(12, 7, 3), 0, '[7d, 3d]');
  gives('2d12dh0', faces(12, 7, 3), 10, '[7, 3]');
  gives('2d12dl4', faces(12, 7, 3), 0, '[7d, 3d]');
});

test('dice roller 5: among equal dice the first one written stays', () => {
  for (const modifier of ['kh2', 'kl2', 'dl1', 'dh1']) gives(`3d12${modifier}`, faces(12, 6, 6, 6), 12, '[6, 6, 6d]');
});

test('dice roller 5: each keep and each drop works on what the ones before it left', () => {
  gives('5d12kh4dh1dl1', faces(12, 4, 12, 1, 8, 6), 14, '[4d, 12d, 1d, 8, 6]');
  gives('5d12kh3kl1', faces(12, 4, 12, 1, 8, 6), 6, '[4d, 12d, 1d, 8d, 6]');
});

test('dice roller 5: keep and drop wait for the other modifiers, also when they are written before', () => {
  gives('2d8kh1!', faces(8, 8, 3, 6), 8, '[8!, 6d, 3d]');
  gives('3d8dl1r', faces(8, 1, 4, 5, 7), 12, '[7r, 4d, 5]');
});

// Rule 6: the count

test('dice roller 6: a lone die is not kept or dropped away', () => {
  for (const modifier of ['dl1', 'dh3', 'kh0', 'kl1', 'k0']) gives(`d12${modifier}+1`, faces(12, 5), 6, '[5]+1');
  gives('(6-5)d12dl1', faces(12, 5), 5, '[5]');
  gives('1d8!!dl', faces(8, 8, 3), 11, '[11!]');
});

test('dice roller 6: a die that exploded is not alone', () => {
  gives('d8!dl1', faces(8, 8, 3), 8, '[8!, 3d]');
});

test('dice roller 6: a calculated count is cut, and not rounded', () => {
  gives('(11/4)d8', faces(8, 4, 7), 11, '[4, 7]');
  gives('(-11/4)d8', faces(8, 4, 7), -11, '-[4, 7]');
  gives('(3/4)d8+5', [], 5, '[]+5');
});

test('dice roller 6: a negative count subtracts its dice', () => {
  gives('20+(1-3)d8', faces(8, 4, 7), 9, '20+-[4, 7]');
  gives('(-3)d8kh1', faces(8, 4, 7, 2), -7, '-[4d, 7, 2d]');
});

test('dice roller 6: no dice are worth 0', () => {
  gives('0d8+3', [], 3, '[]+3');
  gives('(4-4)d8>2', [], 0, '[]');
});

// Rule 7: the conditions

test('dice roller 7: a condition counts the dice that meet it', () => {
  const dice = faces(8, 2, 5, 5, 8);
  gives('4d8>5', dice, 1, '[2, 5, 5, 8*]');
  gives('4d8>=5', dice, 3, '[2, 5*, 5*, 8*]');
  gives('4d8=>5', dice, 3, '[2, 5*, 5*, 8*]');
  gives('4d8<5', dice, 1, '[2*, 5, 5, 8]');
  gives('4d8<=5', dice, 3, '[2*, 5*, 5*, 8]');
  gives('4d8=<5', dice, 3, '[2*, 5*, 5*, 8]');
  gives('4d8=5', dice, 2, '[2, 5*, 5*, 8]');
  gives('4d8=!5', dice, 2, '[2*, 5, 5, 8*]');
});

test('dice roller 7: a die that meets two conditions counts once', () => {
  gives('3d8>2>5', faces(8, 1, 4, 7), 2, '[1, 4*, 7*]');
});

test('dice roller 7: -= takes a success away, and the total can be negative', () => {
  gives('4d8>=6-=1', faces(8, 6, 1, 8, 3), 1, '[6*, 1-, 8*, 3]');
  gives('3d8=-2', faces(8, 2, 2, 5), -2, '[2-, 2-, 5]');
});

test('dice roller 7: a die that is a success and a failure is only a failure', () => {
  gives('2d8<4-=1', faces(8, 1, 3), 0, '[1-, 3*]');
});

test('dice roller 7: only the dice that are kept count', () => {
  gives('4d8kh2>=3', faces(8, 3, 4, 1, 3), 2, '[3*, 4*, 1d, 3d]');
  gives('3d8>=7!', faces(8, 8, 7, 2, 7), 3, '[8!*, 7*, 7*, 2]');
});

test('dice roller 7: ! and !! explode on their conditions, and on any of them', () => {
  gives('3d8!<3', faces(8, 2, 8, 5, 1), 16, '[2!, 1, 8, 5]');
  gives('2d8!=4=6', faces(8, 4, 6, 6, 8), 24, '[4!, 6, 6!, 8]');
  gives('2d8!!3>5', faces(8, 7, 2, 6, 1), 16, '[14!, 2]');
});

test('dice roller 7: r throws again on its conditions', () => {
  gives('3d8r<=2', faces(8, 2, 3, 1, 2, 8), 13, '[2r, 3, 8r]');
  gives('2d8ri=!8', faces(8, 8, 3, 5, 8), 16, '[8, 8r]');
});

test('dice roller 7: the negative condition never matches in ! and r, and its die is rolled all the same', () => {
  gives('2d8!-=8', faces(8, 8, 1), 9, '[8, 1]');
  gives('d8r-=1d4', [...faces(8, 1), ...faces(4, 1)], 1, '[1]');
});

test('dice roller 7: a die in a condition is rolled again for each die that is checked', () => {
  gives('3d8>d4', [...faces(8, 3, 3, 3), ...faces(4, 1, 3, 2)], 2, '[3*, 3, 3*]');
  // All of its conditions, in the written order, and not only the ones that decide.
  gives('2d8>d6-=d4', [...faces(8, 5, 2), ...faces(6, 1), ...faces(4, 1), ...faces(6, 6), ...faces(4, 2)], 0, '[5*, 2-]');
});

test('dice roller 7: a dropped die does not roll the condition', () => {
  gives('3d8>1d4k1', [...faces(8, 3, 7, 2), ...faces(4, 4)], 1, '[3d, 7*, 2d]');
});

test('dice roller 7: in ! and r the die of a condition is rolled at each check', () => {
  gives('d8!i>d6', [...faces(8, 5), ...faces(6, 4), ...faces(8, 3), ...faces(6, 2), ...faces(8, 1), ...faces(6, 6)], 9, '[5!, 3!, 1]');
  gives('2d8r<d6', [...faces(8, 2, 6), ...faces(6, 3), ...faces(8, 4), ...faces(6, 1)], 10, '[4r, 6]');
});

test('dice roller 7: the die of a condition can have several dice, 100 faces, or its own faces', () => {
  gives('2d8<2d4', [...faces(8, 5, 5), ...faces(4, 3, 3, 1, 1)], 1, '[5*, 5]');
  gives('d8<1d', [...faces(8, 7), ...faces(100, 60)], 1, '[7*]');
  gives('d8=1d[6,8]', [...faces(8, 7), ...ranged(6, 8, 7)], 1, '[7*]');
  gives('2d8>1d20%', [...faces(8, 8, 8), ...faces(2, 1, 1)], 0, '[8, 8]');
});

// Rule 9: the defaults

test('dice roller 9: the defaults of a program are what a die leaves out', () => {
  const own = { notation: obsidiandiceroller.with({ count: 2, faces: 8 }) };
  gives('d+1d', faces(8, 3, 4, 5), 12, '[3, 4]+[5]', own);
  gives('F+d%', [...ranged(-1, 1, 1, 0), ...faces(100, 50, 7)], 58, '[1, 0]+[50, 7]', own);
});

// The highlight

test('dice roller 2: the highlight needs all the dice that count at one end', () => {
  assert.equal(highlight('2d8', faces(8, 8, 8)), 'max');
  assert.equal(highlight('2d8', faces(8, 1, 1)), 'min');
  assert.equal(highlight('2d8', faces(8, 8, 7)), null);
  assert.equal(highlight('2d8', faces(8, 8, 1)), null);
  assert.equal(highlight('d8+d4-2', faces(8, 8), faces(4, 4)), 'max');
  assert.equal(highlight('d8+d4-2', faces(8, 8), faces(4, 3)), null);
  assert.equal(highlight('7+2'), null);
});

test('dice roller 5: a dropped die has no part in the highlight', () => {
  assert.equal(highlight('2d8kh1', faces(8, 8, 1)), 'max');
  assert.equal(highlight('2d8dh1', faces(8, 8, 1)), 'min');
});

test('dice roller 4: the ends of a range or of a list of faces give the highlight, and a die of one face gives none', () => {
  assert.equal(highlight('d[4,7]', ranged(4, 7, 7)), 'max');
  assert.equal(highlight('d[9,2,5]', faces(3, 1)), 'max');
  assert.equal(highlight('d[9,2,5]', faces(3, 2)), 'min');
  assert.equal(highlight('3d1', faces(1, 1, 1, 1)), null);
});

test('dice roller 4: Fate dice, stunt dice and digit dice give no highlight, and do not take the one of others', () => {
  assert.equal(highlight('2dF', ranged(-1, 1, 1, 1)), null);
  assert.equal(highlight('d48%', faces(4, 4), faces(8, 8)), null);
  assert.equal(highlight('d8+dF', faces(8, 8), ranged(-1, 1, 0)), 'max');
  assert.equal(highlight('d8+d48%', faces(8, 1), faces(4, 3), faces(8, 3)), 'min');
});

test('dice roller 7: dice that are counted give no highlight', () => {
  assert.equal(highlight('2d8>3', faces(8, 8, 8)), null);
  assert.equal(highlight('2d8!!', faces(8, 8, 8, 8, 8)), null);
});

// The average

test('dice roller 4: the average is the middle of the faces, and takes no random number', () => {
  assert.deepEqual(average('3d8+2'), [15.5, '[4.5, 4.5, 4.5]+2']);
  assert.deepEqual(average('2dF'), [0, '[0, 0]']);
  assert.deepEqual(average('d[4,7]'), [5.5, '[5.5]']);
  assert.deepEqual(average('d[1,1,7]'), [3, '[3]']);
  assert.deepEqual(average('d%'), [50.5, '[50.5]']);
});

test('dice roller 4: the average of digit dice and of a stunt die', () => {
  // 2.5 tens and 4.5 units.
  assert.deepEqual(average('d48%'), [29.5, '[29.5]']);
  assert.deepEqual(average('d40%'), [25, '[25]']);
  assert.equal(average('dS')[0], 10.5);
});

test('dice roller 5: in an average, keep and drop act and the others do not', () => {
  assert.deepEqual(average('4d8!r2ukh3'), [13.5, '[4.5, 4.5, 4.5, 4.5d]']);
  assert.deepEqual(average('d8dl1'), [4.5, '[4.5]']);
});

test('dice roller 7: in an average, the conditions are ignored and the dice are added', () => {
  assert.deepEqual(average('2d8>3-=1'), [9, '[4.5, 4.5]']);
  assert.deepEqual(average('2d8!>1d6'), [9, '[4.5, 4.5]']);
});

// Names

test('dice roller 2: a name is a number, or a saved formula rolled in its place', () => {
  const resolve = saved({ str: 4, hit: '2d8+str', flat: '6-1' });
  gives('d8+str*2', faces(8, 3), 11, '[3]+4*2', { resolve });
  gives('hit*2', faces(8, 3, 5), 24, '([3, 5]+4)*2', { resolve });
  gives('hit', faces(8, 3, 5), 12, '[3, 5]+4', { resolve });
  // A saved formula with no dice shows its total.
  gives('flat+1', [], 6, '5+1', { resolve });
});

test('dice roller 3: a name can be the number of dice', () => {
  gives('(str)d8', faces(8, 6, 2), 8, '[6, 2]', { resolve: saved({ str: 2 }) });
});

test('dice roller 2: a name that is not known, that is wrong or that uses itself is an error', () => {
  const resolve = saved({ loop: 'loop+1', bad: '2d8+' });
  assert.equal(fails('d8+ghost'), english('unknownName', { name: 'ghost' }));
  assert.equal(fails('loop', { resolve }), english('selfRef', { name: 'loop' }));
  assert.equal(fails('bad*2', { resolve }), english('savedFormula', { name: 'bad', message: english('endsEarly') }));
});

// Rule 10: the safeguards

test('dice roller 10: too many dice is refused before rolling them', () => {
  const never = (): number => assert.fail('a die was rolled');
  for (const formula of ['10001d8', '(5000*3)d8', '1000000000d2', '(-10001)d8']) assert.equal(fails(formula, { random: never }), english('tooManyDice', { max: 10_000 }), formula);
});

test('dice roller 10: the dice of all the terms and of the explosions count for the limit', () => {
  const limits = { dice: 20 };
  assert.equal(roll('15d8+5d8', { ...DR, limits, random: () => 0 }).total, 20);
  assert.equal(fails('15d8+6d8', { limits }), english('tooManyDice', { max: 20 }));
  assert.equal(fails('d1!i', { limits }), english('tooManyDice', { max: 20 }));
  assert.equal(fails('11d23%', { limits }), english('tooManyDice', { max: 20 }));
});

test('dice roller 8: a formula that is wrong is an error with its text, and nothing is rolled', () => {
  const never = (): number => assert.fail('a die was rolled');
  const cases: [string, string][] = [
    ['d8+', english('endsEarly')],
    ['(d8', english('missingClose')],
    ['d8)', english('unmatchedClose')],
    ['d8z', english('unknownModifier', { name: 'z', pos: 3 })],
    ['d8+4dS', english('stuntOne')],
    ['d48%kl', english('modifiersRegular')],
    ['dS>9', english('conditionsRegular')],
    ['d8>=', english('conditionNumber', { condition: '>=' })],
    ['1.5d8', english('wholeDice')],
    ['d[7]', english('facesShape', { inside: '7' })],
  ];
  for (const [formula, text] of cases) assert.equal(fails(formula, { random: never }), text, formula);
});

test('dice roller 4: a Fate die written alone takes modifiers and conditions, as `dF` does', () => {
  for (const rest of ['>0', '!', '=<0', '!i>0']) {
    const [alone, die] = [`F${rest}`, `dF${rest}`].map((formula) => roll(formula, { notation: obsidiandiceroller, random: () => 0.5 }));
    assert.deepEqual([alone.value, alone.breakdown], [die.value, die.breakdown], rest);
  }
});

test('dice roller 3: after a modifier of a parenthesis, a condition counts its dice', () => {
  assert.deepEqual(roll('(3d6)kh2>3', { notation: obsidiandiceroller, random: () => 0.9 }).value, { kind: 'number', value: 2 });
  for (const formula of ['(3d6)>3', '(+3d6)kh2', '((3d6))kh2']) assert.throws(() => roll(formula, { notation: obsidiandiceroller, random: () => 0.9 }), { name: 'DiceError' }, formula);
});
