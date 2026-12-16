import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_DICE } from '../src/evaluator/index.ts';
import { formatNumber, roll as rollOutcome } from '../src/index.ts';
import type { Outcome as RolledOutcome, Resolved } from '../src/index.ts';
import { english, faces, ranged, script } from './helpers.ts';

interface RollOptions {
  random?: () => number;
  average?: boolean;
  /** A number is a note field, and a text is a saved formula of the Dice Roller notation. */
  resolve?: (name: string) => number | string | undefined;
}

/** One die as the breakdown shows it: its value, and the marks after it. */
interface Shown {
  value: number;
  marks: string;
}

/** What these tests read of a roll of the Dice Roller notation, through the facade. */
interface Rolled {
  total: number;
  breakdown: string;
  /** The dice of each term of the breakdown, as shown. */
  dice: Shown[][];
  allMax: boolean;
  allMin: boolean;
  notes: string[];
  average: boolean;
}

const resolved = (resolve: RollOptions['resolve']): ((name: string) => Resolved | undefined) | undefined =>
  resolve &&
  ((name) => {
    const found = resolve(name);
    return typeof found === 'string' ? { formula: found, notation: 'diceroller' } : found;
  });

/** The terms of a breakdown, such as `[6, 1d, 4, 5]`, as dice with their marks. */
function termsOf(breakdown: string): Shown[][] {
  return [...breakdown.matchAll(/\[([^\]]*)\]/g)].map(([, inside]) =>
    inside === '' ? [] : inside.split(', ').map((text) => ({ value: Number(/^-?[\d.]+/.exec(text)?.[0]), marks: text.replace(/^-?[\d.]+/, '') })),
  );
}

function outcomeOf(outcome: RolledOutcome): Rolled {
  assert.equal(outcome.value.kind, 'number');
  return {
    total: outcome.value.kind === 'number' ? outcome.value.value : NaN,
    breakdown: outcome.breakdown,
    dice: termsOf(outcome.breakdown),
    allMax: outcome.highlight === 'max',
    allMin: outcome.highlight === 'min',
    notes: outcome.notes.map((note) => note.text),
    average: outcome.average,
  };
}

const tryRoll = (formula: string, options: RollOptions = {}): { outcome: Rolled } | { error: string } => {
  const result = rollOutcome(formula, { notation: 'diceroller', ...options, resolve: resolved(options.resolve) });
  return 'error' in result ? { error: result.error.text } : { outcome: outcomeOf(result.outcome) };
};

const rollFormula = (formula: string, options: RollOptions = {}): Rolled => {
  const result = tryRoll(formula, options);
  if ('error' in result) throw new Error(result.error);
  return result.outcome;
};

const roll = (formula: string, random: () => number, options: RollOptions = {}) => rollFormula(formula, { random, ...options });
/** A small, fixed source of chance, so two rolls with the same seed draw the same. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const none = () => {
  throw new Error('no dice expected');
};

test('arithmetic without dice', () => {
  assert.equal(roll('1+2*3', none).total, 7);
  assert.equal(roll('(1+2)*3', none).total, 9);
  assert.equal(roll('2^3^2', none).total, 512);
  assert.equal(roll('10-3-2', none).total, 5);
  assert.equal(roll('7/2', none).total, 3.5);
  assert.equal(roll('-2^2', none).total, -4);
  assert.equal(roll('1--2', none).total, 3);
  assert.equal(roll('1+-2', none).total, -1);
  assert.equal(roll('1', none).breakdown, '1');
});

test('division by zero is an error, not Infinity', () => {
  const r = tryRoll('1/0', { random: none });
  assert.deepEqual(r, { error: 'Division by zero.' });
});

test('a result that is not a number is an error, in the middle of a formula and in an average', () => {
  for (const formula of ['2^1024', '2^1024*0', '(-8)^(1/3)', '0^-1', '1d6*2^1024', '2^1024-2^1024']) {
    assert.deepEqual(tryRoll(formula, { random: () => 0.5 }), { error: english('error.notFinite') }, formula);
    assert.deepEqual(tryRoll(formula, { random: () => 0.5, average: true }), { error: english('error.notFinite') }, formula);
  }
});

test('of equal dice the first written stays, in every keep and drop, also after an explosion and in order', () => {
  assert.equal(roll('2d20kh1', script(faces(20, 7, 7))).breakdown, '[7, 7d]');
  assert.equal(roll('2d20kl1', script(faces(20, 7, 7))).breakdown, '[7, 7d]');
  assert.equal(roll('2d20dl1', script(faces(20, 7, 7))).breakdown, '[7, 7d]');
  assert.equal(roll('2d20dh1', script(faces(20, 7, 7))).breakdown, '[7, 7d]');
  // The extra die of an explosion is written after the die that exploded.
  assert.equal(roll('2d6!kh2', script(faces(6, 6, 3, 3))).breakdown, '[6!, 3, 3d]');
  assert.equal(roll('2d6!dl1', script(faces(6, 6, 3, 3))).breakdown, '[6!, 3, 3d]');
  // Each step acts on the dice still kept by the one before.
  const steps = roll('4d6kh3dl1', script(faces(6, 5, 5, 5, 2)));
  assert.equal(steps.breakdown, '[5, 5, 5d, 2d]');
  assert.equal(steps.total, 10);
  assert.equal(roll('4d6dh1kh2', script(faces(6, 2, 2, 2, 2))).breakdown, '[2, 2, 2d, 2d]');
});

test('standard dice: sum and breakdown', () => {
  const r = roll('2d6+3', script(faces(6, 3, 5)));
  assert.equal(r.total, 11);
  assert.equal(r.breakdown, '[3, 5]+3');
  assert.equal(r.dice.length, 1);
  assert.deepEqual(r.dice[0].map((d) => d.value), [3, 5]);
});

test('the breakdown keeps the spacing and text around dice', () => {
  const r = roll('3d100 + 12', script(faces(100, 75, 20, 75)));
  assert.equal(r.breakdown, '[75, 20, 75] + 12');
  assert.equal(r.total, 182);
  const m = roll('1d12 + 1d10 + 5', script(faces(12, 4), faces(10, 9)));
  assert.equal(m.breakdown, '[4] + [9] + 5');
  assert.equal(m.total, 18);
});

test('every face of a die can come up, and nothing outside it', () => {
  for (const sides of [1, 2, 4, 6, 20, 100]) {
    const seen = new Set<number>();
    for (let k = 0; k < sides; k++) seen.add(roll(`1d${sides}`, script([(k + 0.5) / sides])).total);
    assert.equal(seen.size, sides);
    assert.equal(Math.min(...seen), 1);
    assert.equal(Math.max(...seen), sides);
    // The extremes of the random source stay in range.
    assert.equal(roll(`1d${sides}`, script([0])).total, 1);
    assert.equal(roll(`1d${sides}`, script([0.9999999])).total, sides);
  }
});

test('Math.random keeps every roll in range', () => {
  for (let k = 0; k < 2000; k++) {
    const r = rollFormula('1d20');
    assert.ok(r.total >= 1 && r.total <= 20 && Number.isInteger(r.total));
    const f = rollFormula('4dF');
    assert.ok(f.total >= -4 && f.total <= 4);
    const c = rollFormula('1d[3,5]');
    assert.ok(c.total >= 3 && c.total <= 5);
  }
});

test('omitted count and faces', () => {
  assert.equal(roll('d20', script(faces(20, 17))).total, 17);
  assert.equal(roll('3d', script(faces(100, 1, 50, 100))).total, 151);
});

test('percentile dice', () => {
  const r = roll('2d%', script(faces(100, 1, 100)));
  assert.equal(r.total, 101);
  assert.equal(r.breakdown, '[1, 100]');
});

test('custom faces: inclusive ranges and exact lists', () => {
  assert.equal(roll('1d[3,5]', script(ranged(3, 5, 5))).total, 5);
  assert.equal(roll('1d[3-5]', script(ranged(3, 5, 3))).total, 3);
  assert.equal(roll('4d[7,8]', script(ranged(7, 8, 7, 7, 8, 7))).breakdown, '[7, 7, 8, 7]');
  assert.equal(roll('1d[20,20]', script([0.3])).total, 20);
  assert.equal(roll('1d[-2,2]', script(ranged(-2, 2, -2))).total, -2);
  // A list: index into the faces.
  assert.equal(roll('1d[1,3,5]', script([0.5])).total, 3);
  assert.equal(roll('1d[1,3,5]', script([0.9])).total, 5);
});

test('Fudge dice', () => {
  const r = roll('4dF', script(ranged(-1, 1, -1, 0, 1, 1)));
  assert.equal(r.total, 1);
  assert.equal(r.breakdown, '[-1, 0, 1, 1]');
});

test('custom percent dice roll one die per digit', () => {
  // d66: two d6 read as tens and ones.
  const r = roll('1d66%', script(faces(6, 6, 3)));
  assert.equal(r.total, 63);
  assert.equal(r.breakdown, '[6,3]');
  const two = roll('2d66%', script(faces(6, 1, 2, 3, 4)));
  assert.equal(two.total, 12 + 34);
  assert.equal(two.breakdown, '[1,2 | 3,4]');
});

test('Fantasy AGE stunt dice: stunt points on doubles', () => {
  const plain = roll('1dS', script(faces(6, 1, 2, 3)));
  assert.equal(plain.total, 6);
  assert.equal(plain.breakdown, '[1, 2], 3');
  assert.deepEqual(plain.notes, []);
  const doubles = roll('1dS', script(faces(6, 4, 2, 4)));
  assert.equal(doubles.total, 10);
  assert.equal(doubles.breakdown, '[4, 2], 4S');
  assert.deepEqual(doubles.notes, ['4 Stunt Points']);
});

test('keep highest and keep lowest', () => {
  const kh = roll('2d20k', script(faces(20, 7, 18)));
  assert.equal(kh.total, 18);
  assert.equal(kh.breakdown, '[7d, 18]');
  const kh2 = roll('4d20kh2', script(faces(20, 4, 12, 15, 3)));
  assert.equal(kh2.total, 27);
  assert.equal(kh2.breakdown, '[4d, 12, 15, 3d]');
  const kl = roll('2d20kl', script(faces(20, 7, 18)));
  assert.equal(kl.total, 7);
  assert.equal(kl.breakdown, '[7, 18d]');
  const kl2 = roll('4d20kl2', script(faces(20, 4, 12, 15, 3)));
  assert.equal(kl2.total, 7);
  assert.equal(kl2.breakdown, '[4, 12d, 15d, 3]');
});

test('drop lowest and drop highest', () => {
  assert.equal(roll('2d20dl', script(faces(20, 7, 18))).breakdown, '[7d, 18]');
  assert.equal(roll('4d20dl2', script(faces(20, 4, 12, 15, 3))).total, 27);
  assert.equal(roll('2d20dh', script(faces(20, 7, 18))).total, 7);
  assert.equal(roll('4d20dh2', script(faces(20, 4, 12, 15, 3))).total, 7);
  // The classic ability score: 4d6, drop the lowest.
  const stat = roll('4d6dl1', script(faces(6, 6, 1, 4, 5)));
  assert.equal(stat.total, 15);
  assert.equal(stat.breakdown, '[6, 1d, 4, 5]');
});

test('keeping more dice than rolled keeps them all; ties drop one die only', () => {
  assert.equal(roll('2d6kh5', script(faces(6, 2, 3))).total, 5);
  assert.equal(roll('2d6dl5', script(faces(6, 2, 3))).total, 0);
  assert.equal(roll('1d20k', script(faces(20, 9))).total, 9);
  const tie = roll('3d6dl1', script(faces(6, 2, 2, 5)));
  assert.equal(tie.total, 7);
  assert.equal(tie.dice[0].filter((r) => r.marks.includes('d')).length, 1);
  assert.equal(roll('3d6kh0', script(faces(6, 2, 2, 5))).total, 0);
});

test('a term with a single die at that moment is left as it is by keep and drop', () => {
  assert.equal(roll('1d20dl1', script(faces(20, 9))).total, 9);
  assert.equal(roll('1d20dh1+2', script(faces(20, 9))).total, 11);
  assert.equal(roll('1d20kl0', script(faces(20, 9))).total, 9);
  assert.equal(roll('1d20dl1', script(faces(20, 9)), { average: true }).total, 10.5);
  // The explosion makes two dice, and the lowest one goes.
  const exploded = roll('1d6!dl1', script(faces(6, 6, 2)));
  assert.equal(exploded.total, 6);
  assert.equal(exploded.breakdown, '[6!, 2d]');
  // The dice already dropped count: the second drop sees two dice, and takes the last one.
  assert.equal(roll('2d6dl1dl1', script(faces(6, 2, 5))).total, 0);
  // The Roll20 notation drops it.
  assert.deepEqual(rollOutcome('1d20dl1', { notation: 'roll20', random: script(faces(20, 9)) }).outcome?.value, { kind: 'number', value: 0 });
});

test('advantage and disadvantage', () => {
  assert.equal(roll('2d20kh1+5', script(faces(20, 3, 16))).total, 21);
  assert.equal(roll('2d20kl1+5', script(faces(20, 3, 16))).total, 8);
});

test('explode once by default, n times, or "infinitely" up to 100', () => {
  const once = roll('2d20!', script(faces(20, 7, 20, 8)));
  assert.equal(once.total, 35);
  assert.equal(once.breakdown, '[7, 20!, 8]');
  // Only one explosion even if the new die is a max again.
  const notTwice = roll('1d6!', script(faces(6, 6, 6)));
  assert.equal(notTwice.total, 12);
  assert.equal(notTwice.breakdown, '[6!, 6]');
  const thrice = roll('2d4!3', script(faces(4, 3, 4, 4, 2)));
  assert.equal(thrice.total, 13);
  assert.equal(thrice.breakdown, '[3, 4!, 4!, 2]');
  const forever = roll('1d1!i', script(faces(1, ...Array(101).fill(1))));
  assert.equal(forever.total, 101);
  assert.equal(forever.dice[0].length, 101);
});

test('explosions stop at the first die below the condition', () => {
  const r = roll('1d6!i', script(faces(6, 6, 6, 2)));
  assert.equal(r.total, 14);
  assert.equal(r.breakdown, '[6!, 6!, 2]');
});

test('explode and combine adds the new dice into the exploding one', () => {
  const r = roll('2d20!!', script(faces(20, 7, 20, 8)));
  assert.equal(r.total, 35);
  assert.equal(r.breakdown, '[7, 28!]');
  const chain = roll('2d4!!3', script(faces(4, 3, 4, 4, 2)));
  assert.equal(chain.total, 13);
  assert.equal(chain.breakdown, '[3, 10!]');
  const forever = roll('1d1!!i', script(faces(1, ...Array(101).fill(1))));
  assert.equal(forever.breakdown, '[101!]');
});

test('explode with conditions', () => {
  // Explode on 3 only.
  const r = roll('1d4!=3', script(faces(4, 3, 2)));
  assert.equal(r.breakdown, '[3!, 2]');
  assert.equal(r.total, 5);
  const max = roll('1d4!=3', script(faces(4, 4)));
  assert.equal(max.breakdown, '[4]');
  // Explode anything but 3, infinitely.
  const not3 = roll('1d4!i=!3', script(faces(4, 4, 2, 3)));
  assert.equal(not3.breakdown, '[4!, 2!, 3]');
  // Explode on 5 or more (Shadowrun-like).
  const high = roll('1d6!>=5', script(faces(6, 5, 1)));
  assert.equal(high.total, 6);
});

test('reroll the lowest face once, n times, or until it is not', () => {
  const once = roll('2d20r', script(faces(20, 1, 18, 1)));
  assert.equal(once.total, 19);
  assert.equal(once.breakdown, '[1r, 18]');
  const n = roll('2d4r3', script(faces(4, 3, 1, 1, 1, 3)));
  assert.equal(n.total, 6);
  assert.equal(n.breakdown, '[3, 3r]');
  const until = roll('1d2ri', script(faces(2, 1, 1, 1, 2)));
  assert.equal(until.total, 2);
  assert.equal(until.breakdown, '[2r]');
});

test('reroll with conditions', () => {
  const r = roll('4d4r<3', script(faces(4, 4, 1, 2, 4, 4, 3)));
  assert.equal(r.breakdown, '[4, 4r, 3r, 4]');
  assert.equal(r.total, 15);
  const either = roll('4d4r<2>3', script(faces(4, 4, 1, 2, 4, 3, 2, 2)));
  assert.equal(either.breakdown, '[3r, 2r, 2, 2r]');
  assert.equal(either.total, 9);
});

test('great weapon fighting: reroll 1s and 2s once', () => {
  const r = roll('2d6r<=2', script(faces(6, 1, 5, 2)));
  assert.equal(r.total, 7);
});

test('sort ascending and descending only reorder', () => {
  const asc = roll('4d6s', script(faces(6, 5, 2, 6, 1)));
  assert.equal(asc.breakdown, '[1, 2, 5, 6]');
  assert.equal(asc.total, 14);
  const desc = roll('4d6sd', script(faces(6, 5, 2, 6, 1)));
  assert.equal(desc.breakdown, '[6, 5, 2, 1]');
});

test('unique rerolls duplicates, and gives up when it cannot', () => {
  const r = roll('3d6u', script(faces(6, 2, 2, 5, 2, 4)));
  assert.deepEqual(r.dice[0].map((d) => d.value), [2, 4, 5]);
  assert.equal(r.breakdown, '[2, 4u, 5]');
  // Seven d6 can never all differ: left alone.
  const impossible = roll('7d6u', script(faces(6, 1, 1, 2, 3, 4, 5, 6)));
  assert.equal(impossible.total, 22);
});

test('modifiers run in order, then keep and drop', () => {
  // Reroll the 1, explode the 6, then keep the three highest of all.
  const r = roll('4d6r!kh3', script(faces(6, 1, 6, 3, 2, 4, 5)));
  assert.equal(r.breakdown, '[4r, 6!, 5, 3d, 2d]');
  assert.equal(r.total, 15);
});

test('success counting with conditions', () => {
  const r = roll('5d10>7', script(faces(10, 8, 3, 10, 7, 9)));
  assert.equal(r.total, 3);
  assert.equal(r.breakdown, '[8*, 3, 10*, 7, 9*]');
  assert.equal(roll('5d10>=7', script(faces(10, 8, 3, 10, 7, 9))).total, 4);
  assert.equal(roll('3d6=6', script(faces(6, 6, 6, 1))).total, 2);
  assert.equal(roll('3d6=!6', script(faces(6, 6, 6, 1))).total, 1);
  assert.equal(roll('3d6<3', script(faces(6, 1, 2, 3))).total, 2);
  assert.equal(roll('3d6<=3', script(faces(6, 1, 2, 3))).total, 3);
  // More than one condition: any of them counts.
  assert.equal(roll('4d6=1=6', script(faces(6, 1, 6, 3, 4))).total, 2);
});

test('negative successes: 1s subtract (World of Darkness)', () => {
  const r = roll('5d10>=8-=1', script(faces(10, 9, 1, 3, 10, 1)));
  assert.equal(r.total, 0);
  assert.equal(r.breakdown, '[9*, 1-, 3, 10*, 1-]');
  assert.equal(roll('3d10>=8=-1', script(faces(10, 9, 1, 8))).total, 1);
});

test('dropped dice do not count as successes', () => {
  const r = roll('3d6kh2>3', script(faces(6, 5, 6, 4)));
  assert.equal(r.total, 2);
});

test('a rolled comparison value', () => {
  // Each die is compared against a 1d6 of its own: 4, 3 and 5.
  const r = roll('3d6>1d6', script(faces(6, 2, 5, 6), faces(6, 4, 3, 5)));
  assert.equal(r.total, 2);
  assert.equal(r.breakdown, '[2, 5*, 6*]');
  assert.equal(r.dice.length, 1);
});

test('every die kept draws its own targets, in the order written, even after one matched', () => {
  // The dice are 2, 6 and 3, and the 2 is discarded. Each of the two dice draws `>1d6` and then `<1d4`.
  const r = roll('3d6kh2>1d6<1d4', script(faces(6, 2, 6, 3), faces(6, 1), faces(4, 3), faces(6, 5), faces(4, 1)));
  // 6: >1 is a hit, and <3 is not a failure. 3 is out. 2: >5 is no hit, and <1 is no failure.
  assert.equal(r.total, 1);
  assert.equal(r.breakdown, '[2d, 6*, 3]');
});

test('a die with a rolled target is not drawn without dice, and the draws count toward the limit', () => {
  assert.equal(roll('0d6>1d6', none).total, 0);
  assert.deepEqual(tryRoll('10000d6>1d6', { random: () => 0 }), { error: english('error.tooManyDice', { max: 10_000 }) });
  assert.equal(rollFormula('5000d1>1d1', { random: () => 0 }).total, 0);
  assert.deepEqual(tryRoll('5001d1>1d1', { random: () => 0 }), { error: english('error.tooManyDice', { max: 10_000 }) });
});

test('a target die with digits is the digits die, drawn for each die checked', () => {
  // Three d6, then each die checks a `d66%`, which is two d6 read together (11 here, more than any die).
  for (const formula of ['3d6>1d66%', '3d6>d66%']) {
    const r = roll(formula, script(faces(6, 2, 5, 4), faces(6, 1, 1, 1, 1, 1, 1)));
    assert.equal(r.total, 0, formula);
    assert.equal(r.breakdown, '[2, 5, 4]', formula);
  }
});

test('a saved formula with a rolled target keeps its way inside a Roll20 formula', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'ataque' ? { formula: '5d6>1d6', notation: 'diceroller' } : undefined);
  for (let seed = 1; seed <= 50; seed++) {
    const direct = roll('5d6>1d6', seeded(seed));
    const inside = rollOutcome('ataque + 1', { notation: 'roll20', random: seeded(seed), resolve });
    assert.ok('outcome' in inside);
    assert.equal(inside.outcome.value.kind === 'number' ? inside.outcome.value.value : NaN, direct.total + 1, `seed ${seed}`);
  }
});

test('a 0 digit of a percent die is always 0, draws nothing and does not count toward the limit', () => {
  const twenty = roll('1d20%', script(faces(2, 2)));
  assert.equal(twenty.total, 20);
  assert.equal(twenty.breakdown, '[2,0]');
  assert.equal(roll('1d60%', script(faces(6, 4))).total, 40);
  const hundred = roll('1d100%', script(faces(1, 1)));
  assert.equal(hundred.total, 100);
  assert.equal(hundred.breakdown, '[1,0,0]');
  // The zeros in front are not dice.
  const leading = roll('1d06%', script(faces(6, 3)));
  assert.equal(leading.total, 3);
  assert.equal(leading.breakdown, '[3]');
  assert.equal(roll('1d00%', script([])).total, 0);
  assert.equal(roll('2d20%+1', script(faces(2, 1, 2))).total, 31);
  // An average takes the 0 as 0: 1.5 and 0 read together.
  assert.equal(roll('1d20%', script([]), { average: true }).total, 15);
  assert.equal(roll('1d100%', script([]), { average: true }).total, 100);
  // The 0 digits of 10000 dice are not drawn: only the 10000 digits 1 are.
  assert.equal(rollFormula('10000d100%', { random: () => 0 }).total, 1_000_000);
  // No highlight comes from a percent die.
  assert.equal(roll('1d20%', script(faces(2, 1))).allMax, false);
});

test('a negative number of dice subtracts', () => {
  const r = roll('(0-2)d6', script(faces(6, 3, 4)));
  assert.equal(r.total, -7);
  assert.equal(r.breakdown, '-[3, 4]');
  assert.equal(roll('-2d6', script(faces(6, 3, 4))).total, -7);
});

test('a group as the number of dice', () => {
  const r = roll('(1d4)d6', script(faces(4, 3), faces(6, 1, 2, 3)));
  assert.equal(r.total, 6);
  assert.equal(roll('(0)d6', none).total, 0);
});

test('a full Dice Roller example', () => {
  const r = roll('3d4+3d4-(3d4 * 1d4) - 2^1d7', script(faces(4, 1, 2, 3, 4, 4, 4, 1, 1, 1, 2), faces(7, 3)));
  // 6 + 12 - (3 * 2) - 2^3
  assert.equal(r.total, 4);
  assert.equal(r.breakdown, '[1, 2, 3]+[4, 4, 4]-([1, 1, 1] * [2]) - 2^[3]');
});

test('names: note fields and saved formulas', () => {
  const fields: Record<string, number | string> = { str: 3, field: 2, attack: '1d20+str', loop: 'loop+1', bad: '1d', broken: '2+' };
  const resolve = (name: string) => fields[name];
  const r = roll('1d20+str', script(faces(20, 10)), { resolve });
  assert.equal(r.total, 13);
  assert.equal(r.breakdown, '[10]+3');
  const alias = roll('attack', script(faces(20, 15)), { resolve });
  assert.equal(alias.total, 18);
  assert.equal(alias.breakdown, '[15]+3');
  // A saved formula shows its own dice, in brackets when it sits inside a bigger formula.
  const nested = { ...fields, test: '(1d4)d6', dmg: '1d6+1' };
  const inner = roll('test', script(faces(4, 2), faces(6, 4, 5)), { resolve: (n: string) => nested[n] });
  assert.equal(inner.total, 9);
  assert.equal(inner.breakdown, '[4, 5]');
  const inside = roll('2*dmg', script(faces(6, 3)), { resolve: (n: string) => nested[n] });
  assert.equal(inside.breakdown, '2*([3]+1)');
  assert.equal(roll('1d6*field + field', script(faces(6, 4)), { resolve }).total, 10);
  assert.deepEqual(tryRoll('loop', { resolve }), { error: '"loop" refers to itself.' });
  assert.match((tryRoll('broken', { resolve }) as { error: string }).error, /Saved formula "broken"/);
  assert.deepEqual(tryRoll('dex', { resolve }), { error: '"dex" is not a known name.' });
  assert.deepEqual(tryRoll('dex', {}), { error: '"dex" is not a known name.' });
});

test('average mode: every die shows its average', () => {
  const r = rollFormula('2d6+3', { average: true, random: none });
  assert.equal(r.total, 10);
  assert.equal(r.breakdown, '[3.5, 3.5]+3');
  assert.equal(r.average, true);
  assert.equal(rollFormula('1d20', { average: true, random: none }).total, 10.5);
  assert.equal(rollFormula('4dF', { average: true, random: none }).total, 0);
  assert.equal(rollFormula('1d[1,3,8]', { average: true, random: none }).total, 4);
  // Explosions and rerolls need real dice: skipped.
  assert.equal(rollFormula('2d6!r', { average: true, random: none }).total, 7);
  assert.equal(rollFormula('1d66%', { average: true, random: none }).total, 38.5);
});

test('natural maximum and minimum are flagged', () => {
  assert.equal(roll('1d20+5', script(faces(20, 20))).allMax, true);
  assert.equal(roll('1d20+5', script(faces(20, 19))).allMax, false);
  assert.equal(roll('1d20+5', script(faces(20, 1))).allMin, true);
  assert.equal(roll('2d6', script(faces(6, 6, 6))).allMax, true);
  assert.equal(roll('2d6', script(faces(6, 6, 5))).allMax, false);
  // Dropped dice do not matter.
  assert.equal(roll('2d20kh', script(faces(20, 3, 20))).allMax, true);
  // No dice, no flag; success counts are not natural maxima.
  assert.equal(roll('5', none).allMax, false);
  assert.equal(roll('2d6>3', script(faces(6, 6, 6))).allMax, false);
  assert.equal(rollFormula('1d20', { average: true, random: none }).allMax, false);
  // A one-faced die is neither.
  assert.deepEqual([roll('1d1', script([0.5])).allMax, roll('1d1', script([0.5])).allMin], [false, false]);
});

test('too many dice is refused before rolling them', () => {
  assert.match((tryRoll(`${MAX_DICE + 1}d6`) as { error: string }).error, /more than/);
  // Explosions count too: 5000 d1 exploding up to 100 times each.
  assert.match((tryRoll('5000d1!i') as { error: string }).error, /more than/);
  assert.ok('outcome' in tryRoll(`${MAX_DICE}d6`));
});

test('syntax errors come back as errors from tryRoll', () => {
  assert.deepEqual(tryRoll('1d'.repeat(0) + '(1'), { error: 'Missing ")".' });
});

test('formatNumber: whole numbers as is, others with two decimals', () => {
  assert.equal(formatNumber(3), '3');
  assert.equal(formatNumber(3.5), '3.5');
  assert.equal(formatNumber(1 / 3), '0.33');
});

test('a die that fails a condition is not kept, and one that passes counts for 1', () => {
  const r = roll('3d6>3', script(faces(6, 5, 2, 4)));
  // A die that passes shows a `*`, and one that fails shows nothing: it is not kept and counts 0.
  assert.deepEqual(r.dice[0].map((d) => [d.value, d.marks.includes('*'), d.marks.includes('*') ? 1 : 0]), [
    [5, true, 1],
    [2, false, 0],
    [4, true, 1],
  ]);
  assert.equal(r.total, 2);
});

test('unique tries 100 times to separate equal dice, and then keeps what it has', () => {
  let drawn = 0;
  const r = roll('3d6u', () => (drawn++, 0));
  assert.equal(r.breakdown, '[1, 1u, 1u]');
  assert.equal(r.total, 3);
  // The three dice, then two rerolls (the two that match the first) in each of the 100 attempts.
  assert.equal(drawn, 3 + 2 * 100);
});
