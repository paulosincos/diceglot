/**
 * Dice from outside (`rollDice`, decision D59): the program gives the faces, and the engine does the rest of the formula.
 * `tests/roll-dice-fuzz.test.ts` has the same rules over thousands of formulas.
 *
 * Safeguard S65, and S10, S32, S34, S35 and S49 (docs/safeguards.md), are what these tests protect.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { asyncCounts } from '../src/async.ts';
import { DiceError, check, configure, createEngine, getConfig, random, roll, plain, rollAsync, rollTotal, tryRoll, tryRollAsync } from './all.ts';
import type { DiceConfig, DiceModifier, DieAnswers, DieRequest, LoadContext, Outcome, RollDice, RollFunction, RollOptions, TableSource } from './all.ts';
import { faces, unnamed, unnumbered } from './helpers.ts';

asyncCounts.record = true;

// What reaches nobody must not become an unhandled rejection: the process would fail with it.
const unhandled: unknown[] = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));

const later = <T>(value: T): Promise<T> => new Promise((resolve) => setImmediate(() => resolve(value)));
const nothing = (): never => assert.fail('rollDice was called');
/** Leaves every die to the engine. */
const allNull: RollDice = (dice) => dice.map(() => null);

/** A die in few characters: `t0:d6` is the first throw of the die 0, a d6; `e5<0:d6` the die 5, an explosion of the die 0; and `r0:d6` the die 0 thrown again. */
const short = (die: DieRequest): string => `${die.reason[0]}${die.thrownId}${die.from === null ? '' : `<${die.from}`}:d${die.sides}`;

/** Dice that give `answers`, a group at a time, and write down what was asked. After the last group, everything is left to the engine. */
function table(...answers: (number | null)[][]): { rollDice: (dice: readonly DieRequest[]) => DieAnswers; asked: string[]; groups: DieRequest[][] } {
  const asked: string[] = [];
  const groups: DieRequest[][] = [];
  return {
    asked,
    groups,
    rollDice(dice) {
      asked.push(dice.map(short).join(' '));
      groups.push([...dice]);
      return answers[groups.length - 1] ?? dice.map(() => null);
    },
  };
}

/** Rolls with `roll` and with `rollAsync`, checks that the two do the same, and that `draws` gives the roll again. Options with a `random` of their own come from a function, so each roll has a new one. */
async function both(formula: string, answers: (number | null)[][], given: RollOptions | (() => RollOptions) = {}): Promise<{ outcome: Outcome; asked: string[]; groups: DieRequest[][] }> {
  const now = table(...answers);
  const late = table(...answers);
  const options = typeof given === 'function' ? given : () => given;
  const outcome = roll(formula, { random: random.seeded(1), ...options(), rollDice: now.rollDice });
  const waited = await rollAsync(formula, { random: random.seeded(1), ...options(), rollDice: (dice) => later(late.rollDice(dice)) });
  assert.notEqual(waited.rollId, outcome.rollId);
  assert.deepStrictEqual(unnamed(waited), unnamed(outcome));
  assert.deepStrictEqual(late.groups, now.groups);
  assert.deepStrictEqual(unnumbered(roll(formula, { ...options(), random: random.sequence(outcome.draws) })), unnumbered(outcome));
  return { outcome, asked: now.asked, groups: now.groups };
}

const DR: RollOptions = { notation: 'obsidiandiceroller' };

// In short ------------------------------------------------------------------------

test('the faces are at hand in roll, or awaited in rollAsync, and the engine does the rest of the formula', async () => {
  assert.equal(roll('4d6kh3+1d8', { rollDice: () => [3, 5, 6, 2, 7] }).total, 21);
  assert.equal((await rollAsync('4d6kh3+1d8', { rollDice: () => later([3, 5, 6, 2, 7]) })).total, 21);
  assert.equal((await rollAsync('4d6kh3+1d8', { rollDice: () => [3, 5, 6, 2, 7] })).total, 21, 'rollAsync takes the answers at once too');
  assert.equal(rollTotal('4d6kh3+1d8', { rollDice: () => [3, 5, 6, 2, 7] }), 21);
  assert.equal((tryRoll('4d6kh3+1d8', { rollDice: () => [3, 5, 6, 2, 7] }) as Outcome).total, 21);
  assert.equal(((await tryRollAsync('4d6kh3+1d8', { rollDice: () => later([3, 5, 6, 2, 7]) })) as Outcome).total, 21);
});

// The configuration ---------------------------------------------------------------

test('rollDice is a key of every layer, and the top one takes the place of the one below', () => {
  const always = (face: number): RollDice => (dice) => dice.map(() => face);
  const engine = createEngine({ rollDice: always(2) });
  assert.equal(engine.roll('1d6').total, 2);
  assert.equal(engine.roll('1d6', { rollDice: always(3) }).total, 3);
  assert.equal(engine.roll('1d6', { rollDice: undefined }).total, 2, 'undefined is not set');
  assert.equal(engine.with({ rollDice: always(4) }).roll('1d6').total, 4);
  assert.equal(engine.with({ average: false }).roll('1d6').total, 2);
  const mine = always(5);
  const before = configure({ rollDice: mine });
  try {
    assert.equal(getConfig().rollDice, mine);
    assert.equal(roll('1d6').total, 5);
    assert.equal(createEngine({ random: () => 0 }).roll('1d6').total, 1, 'an engine does not take the global one');
    assert.equal(roll('1d6', { mode: 'replace', notation: plain, random: () => 0 }).total, 1);
  } finally {
    configure(before, { mode: 'replace' });
  }
});

test('a rollDice that is not a function is a TypeError when the config is made, and check takes one and never calls it', () => {
  for (const wrong of [5, 'x', null, {}, [1, 2]]) {
    const config = { rollDice: wrong } as unknown as DiceConfig;
    assert.throws(() => createEngine(config), { name: 'TypeError', message: /rollDice must be a function/ });
    assert.throws(() => configure(config), TypeError);
    assert.throws(() => roll('1+2', config), TypeError);
    assert.throws(() => check('1d6', config), TypeError);
  }
  assert.deepEqual(check('4d6!', { rollDice: nothing }), { ok: true, end: 4, notation: 'plain' });
});

// The request ---------------------------------------------------------------------

test('a request says the die: its faces, the smallest and the largest, and why it is thrown', async () => {
  const { groups } = await both('1d20+2dF+1d%', [[20, 1, 3, 57]]);
  assert.deepEqual(groups, [
    [
      { thrownId: 0, from: null, reason: 'throw', sides: 20, min: 1, max: 20, faces: null },
      { thrownId: 1, from: null, reason: 'throw', sides: 3, min: -1, max: 1, faces: null },
      { thrownId: 2, from: null, reason: 'throw', sides: 3, min: -1, max: 1, faces: null },
      { thrownId: 3, from: null, reason: 'throw', sides: 100, min: 1, max: 100, faces: null },
    ],
  ]);
});

test('what rollDice does to the list, to a request or to its own answer later changes nothing', async () => {
  const given: (number | null)[] = [];
  const rollDice = (dice: readonly DieRequest[]): DieAnswers => {
    for (const die of dice) Object.assign(die, { sides: 2, from: 99, reason: 'reroll' });
    (dice as DieRequest[]).length = 0;
    given.splice(0, given.length, ...(given.length === 0 ? [6, 1] : [4]));
    return given;
  };
  assert.equal(roll('2d6!', { rollDice }).total, 11);
  await rollAsync('d[1,3,5]', { ...DR, rollDice: ([die]) => (assert.throws(() => (die.faces as number[]).push(7), TypeError), [1]) });
});

// In roll and in rollAsync --------------------------------------------------------

test('a Promise in roll, rollTotal and tryRoll is a TypeError that says to use rollAsync, and its rejection is handled (Safeguard S32)', async () => {
  const rollDice: RollDice = () => Promise.reject(new Error('nobody waits for this'));
  for (const call of [roll, rollTotal, tryRoll]) assert.throws(() => call('1d6', { rollDice }), { name: 'TypeError', message: /rollDice returned a Promise.*rollAsync/ });
  assert.throws(() => roll('repeat(2, 1d6)', { rollDice }), { name: 'TypeError', message: /rollAsync/ });
  await later(null);
  await later(null);
  assert.deepEqual(unhandled, []);
});

// The answers ---------------------------------------------------------------------

test('the answer is the position of the face: the number of a d6, 1 to 3 on a Fate die, and the place in faces of a die that lists them', async () => {
  assert.equal((await both('3d6', [[1, 6, 3]])).outcome.breakdown, '[1, 6, 3]');
  assert.equal((await both('3dF', [[1, 2, 3]])).outcome.breakdown, '[-1, 0, 1]');
  const list = await both('4d[1,3,5]', [[1, 2, 3, 2]], DR);
  assert.equal(list.outcome.breakdown, '[1, 3, 5, 3]');
  assert.deepEqual(list.groups[0][0], { thrownId: 0, from: null, reason: 'throw', sides: 3, min: 1, max: 5, faces: [1, 3, 5] });
  const repeated = await both('2d[2,2,7]', [[2, 3]], DR);
  assert.equal(repeated.outcome.total, 9);
  assert.deepEqual(repeated.groups[0][0].faces, [2, 2, 7]);
  const range = await both('1d[3-5]', [[1]], DR);
  assert.equal(range.outcome.total, 3);
  assert.deepEqual(range.groups[0][0], { thrownId: 0, from: null, reason: 'throw', sides: 3, min: 3, max: 5, faces: null });
});

test('signs dice give their faces as lists of symbols, and the answer is the place of one', async () => {
  const { groups, outcome } = await both('2g1y', [[1, 2, 4]], { notation: 'signs' });
  assert.equal(groups.length, 1);
  const [green, , yellow] = groups[0];
  assert.deepEqual({ ...green, faces: null }, { thrownId: 0, from: null, reason: 'throw', sides: 6, min: 1, max: 6, faces: null });
  assert.equal(yellow.sides, 4);
  assert.equal(green.faces?.length, 6);
  assert.deepEqual(green.faces?.[0], []);
  const { trace } = outcome;
  assert.ok(trace?.kind === 'symbols');
  assert.deepEqual(trace.dice[0].faces, [green.faces?.[0], green.faces?.[1]]);
  assert.deepEqual(trace.dice[1].faces, [yellow.faces?.[3]]);
});

// Which dice come together --------------------------------------------------------

test('5d6! asks for the five dice, then for one die for each 6, then for one more: a round at a time, in the two notations', async () => {
  const answers = [[6, 2, 6, 1, 4], [3, 6], [5]];
  const asked = ['t0:d6 t1:d6 t2:d6 t3:d6 t4:d6', 'e5<0:d6 e6<2:d6', 'e7<2:d6'];
  const ofPlain = await both('5d6!', answers);
  assert.deepEqual(ofPlain.asked, asked);
  assert.equal(ofPlain.outcome.text, '5d6! = [6!, 3, 2, 6!, 6!, 5, 1, 4] = 33');
  const diceroller = await both('5d6!i', answers, DR);
  assert.deepEqual(diceroller.asked, asked);
  assert.equal(diceroller.outcome.breakdown, '[6!, 3, 2, 6!, 6!, 5, 1, 4]');
  // `!` alone explodes once in the Dice Roller notation.
  assert.deepEqual((await both('5d6!', answers, DR)).asked, asked.slice(0, 2));
});

test('rerolls go in rounds too, together with the explosions of the same term, and throw the same die again', async () => {
  const mixed = await both('3d6!r1', [[6, 1, 4], [1, 6], [2, 3]]);
  assert.deepEqual(mixed.asked, ['t0:d6 t1:d6 t2:d6', 'e3<0:d6 r1:d6', 'r3<0:d6 e4<1:d6']);
  assert.equal(mixed.outcome.total, 6 + 2 + 6 + 3 + 4);
  const once = await both('2d6ro<3', [[1, 2], [2, 5]]);
  assert.deepEqual(once.asked, ['t0:d6 t1:d6', 'r0:d6 r1:d6']);
  assert.equal(once.outcome.total, 7);
  const merged = await both('2d6!!r1', [[6, 3], [1], [2]]);
  assert.deepEqual(merged.asked, ['t0:d6 t1:d6', 'e2<0:d6', 'r0:d6']);
  assert.equal(merged.outcome.total, 5);
  const penetrating = await both('1d6!p', [[6], [6], [3]]);
  assert.equal(penetrating.outcome.total, 6 + 5 + 2);
  const diceroller = await both('3d6!!ri<=2', [[6, 1, 2], [4], [1, 5], [3]], DR);
  assert.deepEqual(diceroller.asked, ['t0:d6 t1:d6 t2:d6', 'e3<0:d6', 'r1:d6 r2:d6', 'r1:d6']);
  assert.equal(diceroller.outcome.total, 10 + 3 + 5);
  // A die made by an explosion is thrown again: it keeps its number, and the die it comes from.
  assert.deepEqual((await both('1d6!r1', [[6], [1], [4]], DR)).asked, ['t0:d6', 'e1<0:d6', 'r1<0:d6']);
});

test('the first call has the first throw of every term that is sure to roll, and the explosions come one term at a time', async () => {
  const all = await both('-(2d6+1d4)*{1d8,2d10}kh1+[[1d12]]', [[1, 2, 3, 4, 5, 6, 7]]);
  assert.deepEqual(all.asked, ['t0:d6 t1:d6 t2:d4 t3:d8 t4:d10 t5:d10 t6:d12']);
  assert.equal(all.outcome.total, -6 * 11 + 7);
  const terms = await both('2d6!+2d8!', [[6, 6, 8, 1], [1, 6], [2], [3]]);
  assert.deepEqual(terms.asked, ['t0:d6 t1:d6 t2:d8 t3:d8', 'e4<0:d6 e5<1:d6', 'e6<1:d6', 'e7<2:d8']);
});

test('a term that depends on another die waits for its turn: a calculated count, calculated faces, a rolled target, u', async () => {
  const count = await both('(1d4)d6+1d20', [[20], [3], [1, 2, 3]]);
  assert.deepEqual(count.asked, ['t0:d20', 't1:d4', 't2:d6 t3:d6 t4:d6']);
  assert.equal(count.outcome.total, 26);
  assert.deepEqual((await both('2d(1d4+1d6)', [[4, 6], [10, 1]])).asked, ['t0:d4 t1:d6', 't2:d10 t3:d10']);
  assert.deepEqual((await both('[[1d4]]d6', [[2], [1, 1]])).asked, ['t0:d4', 't1:d6 t2:d6']);
  // The plain notation rolls the target once: the explosions still go in rounds.
  assert.deepEqual((await both('3d6!>(1d6)', [[6, 5, 1], [5], [1, 1]])).asked, ['t0:d6 t1:d6 t2:d6', 't3:d6', 'e4<0:d6 e5<1:d6']);
  // Dice Roller rolls it again for each check, so each die waits for the one before.
  const target = await both('2d6!>1d4', [[6, 5], [1], [2], [4], [3]], DR);
  assert.deepEqual(target.asked, ['t0:d6 t1:d6', 't2:d4', 'e3<0:d6', 't4:d4', 'e5<1:d6']);
  assert.equal(target.outcome.total, 16);
  assert.deepEqual((await both('2d6r<1d4', [[1, 5], [4], [2], [1]], DR)).asked, ['t0:d6 t1:d6', 't2:d4', 'r0:d6', 't3:d4']);
  const unique = await both('3d6u', [[2, 2, 2], [3], [3], [4]], DR);
  assert.deepEqual(unique.asked, ['t0:d6 t1:d6 t2:d6', 'r1:d6', 'r2:d6', 'r2:d6']);
  assert.equal(unique.outcome.total, 9);
});

test('what is inside a function comes in separate calls, because the function decides what rolls', async () => {
  const repeat = await both('repeat(6,4d6kh3)', Array.from({ length: 6 }, (_, i) => [1, i + 1, 1, 1]));
  assert.equal(repeat.asked.length, 6);
  assert.deepEqual(repeat.outcome.totals, [3, 4, 5, 6, 7, 8]);
  assert.deepEqual((await both('1d20+max(1d6+1d4,1d8)+floor(1d10)', [])).asked, ['t0:d20', 't1:d6 t2:d4', 't3:d8', 't4:d10']);
});

test('an external modifier throws alone, when it runs', async () => {
  const again: DiceModifier = {
    takes: 'nothing',
    required: false,
    groups: false,
    average: false,
    apply(dice) {
      for (const die of dice.kept) if (die.value < 3) dice.reroll(die);
    },
  };
  const { asked, outcome } = await both('3d6low+1d4', [[1, 2, 6, 4], [5], [3]], { modifiers: { add: { low: again } } });
  assert.deepEqual(asked, ['t0:d6 t1:d6 t2:d6 t3:d4', 'r0:d6', 'r1:d6']);
  assert.equal(outcome.total, 18);
});

test('the dice of a saved formula and of a table cell come together, when the name or the table has its turn', async () => {
  const options: RollOptions = {
    resolve: (name) => (name === 'attack' ? { formula: '1d20+2d4', notation: 'plain' } : undefined),
    table: () => ({ pick: () => ({ text: '1d8+1d10' }) }),
  };
  const { asked, outcome } = await both('attack+[[T]]+1d6', [[6], [20, 1, 2], [8, 10]], options);
  assert.deepEqual(asked, ['t0:d6', 't1:d20 t2:d4 t3:d4', 't4:d8 t5:d10']);
  assert.equal(outcome.total, 47);
});

test('a cell that uses its own table keeps the dice of each use apart', async () => {
  const cells = ['[[T]]+1d6', '3'];
  // The row of the first use, and the row of the one inside it.
  const { outcome, asked } = await both('[[T]]', [[5], [2]], () => ({ random: random.sequence([0, 0, 0.9]), table: () => ({ pick: (draw) => ({ text: cells[Math.floor(draw() * 2)] }) }) }));
  assert.deepEqual(asked, ['t0:d6', 't1:d6']);
  assert.equal(outcome.breakdown, '(3+[2])+[5]');
});

// Dice left to the engine ---------------------------------------------------------

test('null gives the die back to the engine, which draws it with random, in the order of a roll with no rollDice', async () => {
  const mixed = table([17, null, null]);
  const result = roll('1d20+2d6', { random: random.sequence([0, 0.99]), rollDice: mixed.rollDice });
  assert.equal(result.breakdown, '[17]+[1, 6]');
  assert.deepEqual(result.draws, [16.5 / 20, 0, 0.99]);
  // The first die is drawn, and its explosions too before the third one is; the second one came, and goes on.
  const chain = await both('3d6!', [[null, 6, null], [null, 2], [null]], () => ({ random: random.sequence([0.99, 0.99, 0, 0.5]) }));
  assert.deepEqual(chain.asked, ['t0:d6 t1:d6 t2:d6', 'e3<0:d6 e4<1:d6', 'e5<0:d6']);
  assert.equal(chain.outcome.breakdown, '[6!, 6!, 1, 6!, 2, 4]');
  assert.deepEqual(chain.outcome.draws, [0.99, 0.99, 0, 5.5 / 6, 1.5 / 6, 0.5]);
});

// Wrong answers and exceptions ----------------------------------------------------

test('a wrong answer is a TypeError that says rollDice and the value, in every way of rolling', async () => {
  const wrong: [string, unknown, RegExp][] = [
    ['2d6', 5, /rollDice returned 5;/],
    ['2d6', undefined, /rollDice returned undefined;/],
    ['2d6', null, /rollDice returned null;/],
    ['2d6', { 0: 1, 1: 2, length: 2 }, /rollDice returned \{.*list/],
    ['2d6', [1], /rollDice returned 1 answers for 2 dice: \[1\]/],
    ['2d6', [1, 2, 3], /rollDice returned 3 answers for 2 dice: \[1,2,3\]/],
    ['2d6', [1, 7], /rollDice returned 7 for the die 1, which has 6 faces/],
    ['2d6', [0, 1], /rollDice returned 0 for the die 0/],
    ['2d6', [1, -1], /rollDice returned -1 /],
    ['2d6', [1.5, 1], /rollDice returned 1.5 /],
    ['2d6', [Number.NaN, 1], /rollDice returned NaN /],
    ['2d6', ['3', 1], /rollDice returned "3" /],
    ['2d6', [undefined, 1], /rollDice returned undefined /],
    ['2d6', new Array(2), /rollDice returned undefined /],
    ['repeat(2,1d6)', [9], /rollDice returned 9 /],
    ['2dF', [-1, 1], /rollDice returned -1 .*3 faces/],
  ];
  for (const [formula, answer, text] of wrong) {
    const rollDice = (() => answer) as unknown as RollDice;
    const error = { name: 'TypeError', message: text };
    assert.throws(() => roll(formula, { rollDice }), error);
    assert.throws(() => rollTotal(formula, { rollDice }), error);
    assert.throws(() => tryRoll(formula, { rollDice }), error);
    await assert.rejects(rollAsync(formula, { rollDice }), error);
    await assert.rejects(tryRollAsync(formula, { rollDice: () => later(answer) as Promise<DieAnswers> }), error);
  }
});

test('what rollDice throws reaches the caller as it is, a DiceError too, and in tryRoll and tryRollAsync', async () => {
  for (const error of [new Error('the table fell'), new DiceError('not a failure of the formula'), 'a text']) {
    const rollDice: RollDice = () => {
      throw error;
    };
    const same = (e: unknown): boolean => e === error;
    for (const formula of ['1d6', 'repeat(2, 1d6)']) {
      assert.throws(() => roll(formula, { rollDice }), same);
      assert.throws(() => rollTotal(formula, { rollDice }), same);
      assert.throws(() => tryRoll(formula, { rollDice }), same);
      await assert.rejects(rollAsync(formula, { rollDice }), same);
      await assert.rejects(tryRollAsync(formula, { rollDice }), same);
      await assert.rejects(tryRollAsync(formula, { rollDice: () => Promise.reject(error) }), same);
    }
  }
  // A failure of the formula is still a failure.
  const failed = tryRoll('1d6+x', { rollDice: () => [1] });
  assert.ok(!failed.ok && failed.error.code === 'unknownName');
});

// Draws and replay ----------------------------------------------------------------

test('a face from outside is the number (position - 0.5) / sides in draws, in the place of the draw', async () => {
  const { outcome } = await both('2d6!+1d20', [[6, 2, 13], [4]]);
  assert.deepEqual(outcome.draws, [5.5 / 6, 3.5 / 6, 1.5 / 6, 12.5 / 20]);
  // Every face of a die survives, and of the largest ones the ends do.
  for (let face = 1; face <= 1000; face++) assert.equal((await both('1d1000', [[face]])).outcome.total, face);
  for (const face of [1, 2, 499_999_999, 999_999_999, 1_000_000_000]) assert.equal((await both('1d1000000000', [[face]])).outcome.total, face);
  // Past the numbers a double holds one by one, a face still gives a number of the source, and the replay is the same.
  await both('1d(10**300)', [[1e300]]);
});

// What is not a die from outside --------------------------------------------------

test('the row of a table and a die of one face come from random', async () => {
  const picked = await both('[[T]]+1d6', [[4]], { table: () => ({ pick: (draw) => ({ text: String(10 * Math.ceil(draw() * 3)) }) }) });
  assert.deepEqual(picked.asked, ['t0:d6']);
  assert.equal(picked.outcome.draws.length, 2);
  for (const [formula, options] of [['3d1', {}], ['1d(1)', {}], ['2d[4-4]', DR], ['1d1!!r', DR]] as [string, RollOptions][]) {
    roll(formula, { ...options, rollDice: nothing });
  }
  assert.throws(() => roll('1d1!', { rollDice: nothing }), { message: /at most 10000 dice/ });
  const one: RollFunction = { args: { min: 0, max: 0 }, evaluate: (_, ctx) => ctx.rollDie(1) };
  assert.equal(roll('one()', { functions: { add: { one } }, rollDice: nothing }).total, 1);
});

test('with average, rollDice is never called', async () => {
  const die: RollFunction = { args: { min: 0, max: 0 }, evaluate: (_, ctx) => ctx.rollDie(6) };
  for (const [formula, options] of [['4d6!kh3+2dF', {}], ['3d6u!r1', DR], ['2d66%+dS', DR], ['die()+max(1d6,1d8)', { functions: { add: { die } } }]] as [string, RollOptions][]) {
    const plain = unnamed(roll(formula, { ...options, average: true, random: random.seeded(1) }));
    assert.deepStrictEqual(unnamed(roll(formula, { ...options, average: true, random: random.seeded(1), rollDice: nothing })), plain);
    assert.deepStrictEqual(unnamed(await rollAsync(formula, { ...options, average: true, random: random.seeded(1), rollDice: nothing })), plain);
  }
});

// Special dice --------------------------------------------------------------------

test('d66% asks for one die for each digit that is not 0, dS for three d6, and ctx.rollDie for the die', async () => {
  const digits = await both('2d66%', [[1, 2, 3, 4]], DR);
  assert.deepEqual(digits.asked, ['t0:d6 t1:d6 t2:d6 t3:d6']);
  assert.equal(digits.outcome.total, 12 + 34);
  const zero = await both('1d502%', [[4, 2]], DR);
  assert.deepEqual(zero.asked, ['t0:d5 t1:d2']);
  assert.equal(zero.outcome.total, 402);
  // The digit 1 is a die of one face.
  const one = await both('1d31%', [[2]], DR);
  assert.deepEqual(one.asked, ['t0:d3']);
  assert.equal(one.outcome.total, 21);
  const stunt = await both('dS', [[2, 2, 5]], DR);
  assert.deepEqual(stunt.asked, ['t0:d6 t1:d6 t2:d6']);
  assert.equal(stunt.outcome.breakdown, '[2, 2], 5S');
  const pair: RollFunction = { args: { min: 0, max: 0 }, evaluate: (_, ctx) => 10 * ctx.rollDie(8) + ctx.rollDie(4) };
  const made = await both('pair()', [[7], [3]], { functions: { add: { pair } } });
  assert.deepEqual(made.asked, ['t0:d8', 't1:d4']);
  assert.equal(made.outcome.total, 73);
});

// Names and tables ----------------------------------------------------------------

test('with rollDice, roll asks for each name and each table once, however many times it stops for dice', () => {
  const calls: string[] = [];
  const contexts: LoadContext[] = [];
  const options: RollOptions = {
    resolve(name, context) {
      calls.push(name);
      contexts.push(context);
      return name === 'str' ? 3 : { formula: '1d4!+str', notation: 'plain' };
    },
    table(target, context) {
      calls.push(target);
      contexts.push(context);
      return { pick: () => ({ text: '1d6' }) };
    },
    random: random.seeded(4),
  };
  const dice = table([4], [4], [1]);
  roll('hit+hit+[[T]]+repeat(5,[[T]]+str)', { ...options, rollDice: (d, context) => (assert.deepEqual(Object.keys(context), ['rollId']), dice.rollDice(d)) });
  assert.deepEqual(calls, ['hit', 'str', 'T']);
  for (const context of contexts) assert.deepEqual(context, {});
});

test('a loader that throws in roll with rollDice is asked once, and its error reaches the caller as it is', () => {
  const error = new Error('the note is gone');
  let calls = 0;
  const resolve = (): never => {
    calls++;
    throw error;
  };
  const alt: RollFunction = {
    args: { min: 2, max: 2 },
    evaluate([a, b]) {
      try {
        a.roll();
      } catch {
        // Goes on as if nothing happened.
      }
      return b.roll().items.length;
    },
  };
  const dice = table([2]);
  assert.throws(() => roll('1d6+alt(x,2d6)', { resolve, functions: { add: { alt } }, rollDice: dice.rollDice }), (e) => e === error);
  assert.equal(calls, 1);
  assert.deepEqual(dice.asked, ['t0:d6'], 'a roll that is going to fail asks for no more dice');
});

// The attempts --------------------------------------------------------------------

test('without rollDice, roll is one run: a function runs once, a name is asked for at each use, and no attempt is made', () => {
  let runs = 0;
  let names = 0;
  const f: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([a]) => (runs++, a.roll().items.length) };
  asyncCounts.attempts = 0;
  roll('f(5d6!)+x+x', { functions: { add: { f } }, resolve: () => ++names });
  assert.deepEqual([runs, names, asyncCounts.attempts], [1, 2, 0]);
});

test('names and tables that arrive late work together with dice from outside, and no die is asked for twice', async () => {
  const cells: Record<string, string> = { Hoard: '1d6!+[[Gems]]', Gems: '2d4+luck' };
  const find = (target: string): TableSource => ({ pick: () => ({ text: cells[target] }) });
  const now: RollOptions = { table: find, resolve: (name) => (name === 'luck' ? { formula: '1d10', notation: 'plain' } : undefined) };
  const late: RollOptions = { table: (target) => later(find(target)), resolve: (name) => later(name === 'luck' ? ({ formula: '1d10', notation: 'plain' } as const) : undefined) };
  const answers = [[20], [6], [6], [1], [4, 4], [9]];
  const a = table(...answers);
  const b = table(...answers);
  const first = roll('1d20+[[Hoard]]', { ...now, random: random.seeded(3), rollDice: a.rollDice });
  assert.deepStrictEqual(unnamed(await rollAsync('1d20+[[Hoard]]', { ...late, random: random.seeded(3), rollDice: (dice) => later(b.rollDice(dice)) })), unnamed(first));
  assert.equal(first.total, 20 + 13 + 8 + 9);
  assert.deepEqual(a.asked, ['t0:d20', 't1:d6', 'e2<1:d6', 'e3<1:d6', 't4:d4 t5:d4', 't6:d10']);
  assert.deepEqual(b.asked, a.asked);
});

test('after a term stops for dice, a function that catches the error reaches neither rollDice, nor a loader, nor random (Safeguard S65)', async () => {
  const stubborn: RollFunction = {
    args: { min: 3, max: 3 },
    evaluate(args, ctx) {
      let sum = 0;
      for (const arg of args) {
        try {
          const [{ value }] = arg.roll().items;
          if (value.kind === 'number') sum += value.value;
        } catch {
          sum += 1000;
        }
      }
      try {
        return sum + ctx.rollDie(8);
      } catch {
        return sum;
      }
    },
  };
  const functions = { add: { stubborn } };
  const loaded: string[] = [];
  const resolve = (name: string): number => (loaded.push(name), 5);
  const seen: string[][] = [];
  const dice = table([1], [2, 3], [8]);
  const rollDice: RollDice = (d) => (seen.push([...loaded]), dice.rollDice(d));
  const source = random.record(random.seeded(1));
  assert.equal(roll('stubborn(1d4,2d6,x)', { functions, resolve, rollDice, random: source }).total, 1 + 5 + 5 + 8);
  assert.deepEqual(dice.asked, ['t0:d4', 't1:d6 t2:d6', 't3:d8']);
  assert.deepEqual(seen, [[], [], ['x']], 'the name is asked for only when the roll reaches it');
  assert.deepEqual(source.draws, []);
  await both('stubborn(1d4,2d6,x)', [[1], [2, 3], [8]], { functions, resolve: () => 5 });
  // The error of a loader fails the roll, whatever the function does with it: the dice that come after it are not asked for, not even to be thrown again.
  const broken = new Error('no file');
  const again: DiceModifier = { takes: 'nothing', required: false, groups: false, average: false, apply: (dice) => [...dice.kept].forEach((die) => dice.reroll(die)) };
  const one = table([2]);
  const fails = (): never => {
    throw broken;
  };
  assert.throws(() => roll('stubborn(1d4,x,1d6again)', { functions, modifiers: { add: { again } }, resolve: fails, rollDice: one.rollDice }), (e) => e === broken);
  assert.deepEqual(one.asked, ['t0:d4']);
});

// The numbers of the thrown dice (D60) --------------------------------------------

/** The dice of the result, as `rolls=value:thrownIds`. */
const joined = ({ dice }: Outcome): string => dice.map((die) => `${die.rolls.join(',')}=${die.value}:${die.thrownIds?.join('+')}`).join(' ');

test('thrownIds says which thrown dice each die of the result is made of, and id is still its place in the result', async () => {
  const cases: [string, (number | null)[][], RollOptions, string, string[]][] = [
    // An explosion comes right after its die in the result, and was thrown last.
    ['2d6!', [[6, 2], [3]], {}, '6=6:0 3=3:2 2=2:1', ['t0:d6 t1:d6', 'e2<0:d6']],
    // One die of the result, two thrown dice.
    ['2d6!!', [[6, 2], [3]], {}, '6,3=9:0+2 2=2:1', ['t0:d6 t1:d6', 'e2<0:d6']],
    ['2d6!!', [[6, 2], [3]], DR, '6,3=9:0+2 2=2:1', ['t0:d6 t1:d6', 'e2<0:d6']],
    ['2d66%', [[3, 4, 5, 6]], DR, '34=34:0+1 56=56:2+3', ['t0:d6 t1:d6 t2:d6 t3:d6']],
    // A reroll throws the same die: the die 0 and its explosion, the die 2, are told apart.
    ['1d6r1', [[1], [4]], {}, '1,4=4:0', ['t0:d6', 'r0:d6']],
    ['2d6!r1', [[6, 3], [1], [6], [2]], {}, '6=6:0 1,6=6:2 2=2:3 3=3:1', ['t0:d6 t1:d6', 'e2<0:d6', 'r2<0:d6', 'e3<0:d6']],
    ['2d6!r=6', [[6, 5], [6], [4, 3]], DR, '6,4=4:0 5=5:1 6,3=3:2', ['t0:d6 t1:d6', 'e2<0:d6', 'r0:d6 r2<0:d6']],
    ['3d6u', [[5, 5, 4], [2]], DR, '5=5:0 5,2=2:1 4=4:2', ['t0:d6 t1:d6 t2:d6', 'r1:d6']],
    // A reroll takes the explosions of `!!` away, and throws the first die again.
    ['2d6!!r1', [[6, 3], [1], [6], [2]], {}, '6,1,6,2=8:0+3 3=3:1', ['t0:d6 t1:d6', 'e2<0:d6', 'r0:d6', 'e3<0:d6']],
    // A die of one face is not thrown; the others are, in a count too.
    ['2d1+1d6', [[2]], {}, '1=1: 1=1: 2=2:0', ['t0:d6']],
    ['(1d2)d6+1d20', [[17], [2], [4, 5]], {}, '2=2:1 4=4:2 5=5:3 17=17:0', ['t0:d20', 't1:d2', 't2:d6 t3:d6']],
    ['1dS', [[3, 3, 5]], DR, '3=3:0 3=3:1 5=5:2', ['t0:d6 t1:d6 t2:d6']],
  ];
  for (const [formula, answers, options, dice, calls] of cases) {
    const { outcome, asked } = await both(formula, answers, options);
    assert.equal(joined(outcome), dice, formula);
    assert.deepEqual(asked, calls, formula);
    assert.deepEqual(outcome.dice.map((die) => die.id), outcome.dice.map((_, i) => i), formula);
  }
});

test('thrownIds is there without rollDice too: the dice that the engine throws are numbered as they are drawn', () => {
  const cases: [string, number[], RollOptions, string][] = [
    ['2d6!', faces(6, 6, 3, 2), {}, '6=6:0 3=3:1 2=2:2'],
    ['2d6!!', faces(6, 6, 3, 2), {}, '6,3=9:0+1 2=2:2'],
    ['1d6r1+1d8', [...faces(6, 1, 4), ...faces(8, 5)], {}, '1,4=4:0 5=5:1'],
    ['1d6!!r1', faces(6, 6, 1, 6, 2), {}, '6,1,6,2=8:0+2'],
    ['2d66%', faces(6, 3, 4, 5, 6), DR, '34=34:0+1 56=56:2+3'],
    // In this notation, the explosions of a term come after its first throws.
    ['2d6!!', faces(6, 6, 3, 2), DR, '6,2=8:0+2 3=3:1'],
    ['1dS', faces(6, 3, 3, 5), DR, '3=3:0 3=3:1 5=5:2'],
    ['2d1+1d6', faces(6, 1, 1, 2), {}, '1=1: 1=1: 2=2:0'],
  ];
  for (const [formula, draws, options, dice] of cases) assert.equal(joined(roll(formula, { ...options, random: random.sequence(draws) })), dice, formula);
  assert.equal(joined(roll('2d6', { average: true })), '=3.5: =3.5:', 'an average throws nothing');
});

test('thrownIds has the dice a function rolls by itself, and is empty when nothing is thrown', () => {
  const f: RollFunction = { args: { min: 0, max: 0 }, evaluate: (_, ctx) => ctx.rollDie(6) + ctx.rollDie(1) };
  const options: RollOptions = { functions: { add: { f } } };
  assert.equal(joined(roll('f()+1d8', { ...options, rollDice: table([7], [2]).rollDice })), '2=2:1 1=1: 7=7:0');
  assert.equal(joined(roll('f()+1d8', { ...options, random: random.sequence([...faces(6, 2), 0, ...faces(8, 7)]) })), '2=2:0 1=1: 7=7:1');
  assert.equal(joined(roll('2d6', { rollDice: nothing, average: true })), '=3.5: =3.5:');
});

// The id of the roll (D60) --------------------------------------------------------

test('rolls that share one rollDice at the same time are told apart by rollId, and the result has it too', async () => {
  const screen = new Map<string, DieRequest[]>();
  const waiting: (() => void)[] = [];
  const engine = createEngine({
    rollDice: (dice, { rollId }) => {
      screen.set(rollId, [...(screen.get(rollId) ?? []), ...dice]);
      // Each group waits until all the rolls have asked, so their dice are on the screen together.
      return new Promise((resolve) => waiting.push(() => resolve(dice.map((die) => (die.reason === 'throw' ? die.sides : 1)))));
    },
  });
  const rolls = [engine.rollAsync('2d6!'), engine.rollAsync('1d8!', { rollId: 'attack' }), engine.tryRollAsync('3d4')];
  let done = false;
  const all = Promise.all(rolls).finally(() => (done = true));
  while (!done) {
    await later(null);
    for (const answer of waiting.splice(0).reverse()) answer();
  }
  const [first, second, third] = (await all) as Outcome[];
  assert.equal(second.rollId, 'attack');
  assert.equal(new Set([first.rollId, second.rollId, third.rollId]).size, 3);
  assert.equal(screen.size, 3);
  for (const [outcome, dice] of [[first, 't0:d6 t1:d6 e2<0:d6 e3<1:d6'], [second, 't0:d8 e1<0:d8'], [third, 't0:d4 t1:d4 t2:d4']] as const) {
    assert.equal(screen.get(outcome.rollId)?.map(short).join(' '), dice);
  }
});

test('the rollId of a call reaches every call of rollDice and the result, in every way of rolling', async () => {
  const seen: string[] = [];
  const rollDice: RollDice = (dice, context) => {
    seen.push(context.rollId);
    // The context is a copy: what the program does to it changes nothing.
    context.rollId = 'changed';
    return dice.map(({ reason }) => (reason === 'throw' ? 6 : 1));
  };
  const options = { rollId: 'my roll', rollDice };
  assert.equal(roll('1d6!', options).rollId, 'my roll');
  assert.equal((tryRoll('1d6!', options) as Outcome).rollId, 'my roll');
  assert.equal(rollTotal('1d6!', options), 7);
  assert.equal((await rollAsync('1d6!', options)).rollId, 'my roll');
  assert.equal(((await tryRollAsync('1d6!', { ...options, mode: 'replace', notation: plain })) as Outcome).rollId, 'my roll');
  assert.deepEqual(seen, Array(10).fill('my roll'));
});

test('without a rollId, every roll gets one that no other roll has, and that takes no random number', async (t) => {
  const seen: string[] = [];
  const rollDice: RollDice = (dice, { rollId }) => (seen.push(rollId), dice.map(() => null));
  const luck = t.mock.method(Math, 'random', () => 0.99);
  const outcome = roll('2d6!2', { rollDice, limits: { steps: 100 }, random: random.sequence([0.99, 0.2, 0.2, 0.5, 0.5, 0.5]) });
  assert.equal(luck.mock.callCount(), 0);
  assert.ok(seen.length > 1);
  assert.deepEqual(new Set(seen), new Set([outcome.rollId]));

  const ids = [outcome.rollId];
  for (const options of [{}, { rollDice }, { rollDice: nothing, average: true }, { rollId: undefined }, { detail: 'none' }, { mode: 'replace', notation: plain }] satisfies RollOptions[]) {
    ids.push(roll('2d6', options).rollId, (await rollAsync('2d6', options)).rollId, (tryRoll('2d6', options) as Outcome).rollId, ((await tryRollAsync('2d6', options)) as Outcome).rollId);
    assert.equal(roll('2d6', { ...options, rollId: 'mine' }).rollId, 'mine', 'the one of the call comes first');
    assert.equal((await rollAsync('2d6', { ...options, rollId: 'mine' })).rollId, 'mine');
  }
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^roll-\d+$/);
});

test('a rollId is a text of one call: a wrong one, or one in a layer below, is a TypeError', async () => {
  for (const wrong of ['', 5, null, {}]) {
    const options = { rollId: wrong } as unknown as RollOptions;
    assert.throws(() => roll('1d6', options), { name: 'TypeError', message: /^rollId must be a text that is not empty; it is / });
    await assert.rejects(rollAsync('1d6', options), TypeError);
  }
  const layer = { rollId: 'x' } as DiceConfig;
  for (const make of [() => createEngine(layer), () => createEngine().with(layer), () => configure(layer)]) assert.throws(make, { name: 'TypeError', message: /unknown key "rollId"/ });
  assert.ok(check('1d6', { rollId: 'x' }).ok);
});

// Limits, safeguards and signal ---------------------------------------------------

test('every die asked for is used in a roll that gives a result, and a formula that fails after it loses them', async () => {
  const { outcome, groups } = await both('4d6!kh3+{2d8,1d4}kl1+repeat(2,1d6r1)', [[6, 6, 1, 2, 3, 4, 1], [6, 2], [1]]);
  assert.equal(outcome.draws.length, groups.flat().length);
  const dice = table([1, 2]);
  const failed = tryRoll('2d6+nobody', { rollDice: dice.rollDice });
  assert.ok(!failed.ok && failed.error.code === 'unknownName');
  assert.deepEqual(dice.asked, ['t0:d6 t1:d6']);
});

test('nobody throws the dice of a term that goes over a limit, or that never stops', () => {
  const code = (formula: string, options: RollOptions): string | null => {
    const result = tryRoll(formula, options);
    return result.ok ? null : result.error.code;
  };
  assert.equal(code('10001d6', { rollDice: nothing }), 'tooManyDice');
  assert.equal(code('1000d6', { limits: { steps: 500 }, rollDice: nothing }), 'tooManySteps');
  assert.equal(code('6000d66%', { ...DR, rollDice: nothing }), 'tooManyDice');
  assert.equal(code('(5*4)d6', { limits: { dice: 10 }, rollDice: nothing }), 'tooManyDice');
  assert.equal(code('(5*4)d6', { limits: { steps: 15 }, rollDice: nothing }), 'tooManySteps');
  for (const formula of ['3d6!>0', '3d6!!<7', '3d6r<6', '3d6!>4r<3', '3dF!>1', '3d6!>0.5']) {
    const dice = table([1, 2, 3]);
    assert.equal(code(formula, { rollDice: dice.rollDice }), 'tooManyDice', formula);
    assert.equal(dice.asked.length, 1, formula);
  }
  // One face is enough to stop, wherever it is.
  for (const formula of ['1d6!>4r<2', '1d6!>3.5r<2.5', '1dF!>2']) {
    const dice = table([formula.includes('F') ? 1 : 3]);
    assert.equal(code(formula, { rollDice: dice.rollDice }), null, formula);
  }
  // The explosions that would go over the limit are not thrown.
  const dice = table([6, 6, 6]);
  assert.equal(code('3d6!', { limits: { dice: 5 }, rollDice: dice.rollDice }), 'tooManyDice');
  assert.equal(dice.asked.length, 1);
});

test('a function that does another thing when the roll runs again is an Error, and never a die of another term (Safeguard S65)', async () => {
  const fickle = (rolls: (turn: number) => number[]): RollOptions => {
    let turn = 0;
    const f: RollFunction = {
      args: { min: 2, max: 2 },
      evaluate(args) {
        let sum = 0;
        for (const i of rolls(turn++)) {
          const [{ value }] = args[i].roll().items;
          if (value.kind === 'number') sum += value.value;
        }
        return sum;
      },
    };
    return { functions: { add: { f } }, rollDice: (dice) => dice.map(() => 1) };
  };
  const changed = { name: 'Error', message: /needed other dice when it ran again/ };
  // Another die, more dice, and none at all.
  assert.throws(() => tryRoll('f(1d6,1d8)', fickle((turn) => [turn])), changed);
  assert.throws(() => tryRoll('f(1d6,2d6)', fickle((turn) => [turn])), changed);
  assert.throws(() => tryRoll('f(1d6,1d6)', fickle((turn) => (turn === 0 ? [0] : []))), changed);
  await assert.rejects(tryRollAsync('f(1d6,1d8)', fickle((turn) => [turn])), changed);
  // A die that the function rolls by itself.
  let sides = 4;
  const own: RollFunction = { args: { min: 0, max: 0 }, evaluate: (_, ctx) => ctx.rollDie((sides += 2)) };
  assert.throws(() => tryRoll('own()', { functions: { add: { own } }, rollDice: (dice) => dice.map(() => 1) }), changed);
});

test('the steps of all the attempts together are at most four times limits.steps, in roll too (Safeguard S34)', async () => {
  const formula = 'repeat(60,1d6+1+1+1+1+1+1+1+1)';
  const limits = { steps: 3000 };
  assert.ok(roll(formula, { limits }).ok, 'the roll with no rollDice fits');
  const rollDice = (dice: readonly DieRequest[]): number[] => dice.map(() => 1);
  asyncCounts.attempts = 0;
  asyncCounts.steps = [];
  const now = tryRoll(formula, { limits, rollDice });
  assert.ok(!now.ok && now.error.code === 'tooManySteps');
  assert.deepEqual(now.error.vars, { max: 12_000 });
  const spent = asyncCounts.steps.reduce((sum, n) => sum + n, 0);
  // The last attempt stops at the first piece of work that does not fit.
  assert.ok(spent < 12_000 + 40, `${spent} steps`);
  assert.deepEqual(await tryRollAsync(formula, { limits, rollDice }), now);
});

test('a stopped attempt is charged for the dice it was given again (Safeguard S34)', () => {
  asyncCounts.attempts = 0;
  asyncCounts.steps = [];
  roll('300d6!', { random: random.seeded(1), rollDice: allNull });
  // The second attempt gets the 300 first throws, and stops at an explosion before it counts any of them.
  assert.ok(asyncCounts.steps[1] >= 300, `${asyncCounts.steps[1]} steps`);
});

test('an attempt goes on with the explosions of a term from where the one before stopped (Safeguard S34)', async () => {
  // Every die that explodes is drawn by the engine after the ones before it, so each explosion is a call of its own.
  for (const formula of ['3000d6!', '(3000)d6!', '3000d6!!r<2', '3000d6!+1000d6!p']) {
    const plain = unnumbered(roll(formula, { random: random.seeded(1) }));
    asyncCounts.attempts = 0;
    asyncCounts.steps = [];
    assert.deepEqual(unnumbered(roll(formula, { random: random.seeded(1), rollDice: allNull })), plain, formula);
    assert.ok(asyncCounts.attempts > 400, `${formula}: ${asyncCounts.attempts} attempts`);
    assert.deepEqual(unnumbered(await rollAsync(formula, { random: random.seeded(1), rollDice: allNull })), plain, formula);
  }
  asyncCounts.steps = [];
  roll('3000d6!', { random: random.seeded(1), rollDice: allNull });
  // Two attempts go over the first throws, and the last one counts every die; the others only have the text to read.
  assert.ok(asyncCounts.steps.slice(2, -1).every((steps) => steps < 20));
});

test('a roll that runs out of steps between attempts says tooManySteps, and never that the program changed (Safeguard S34)', async () => {
  for (const formula of ['2d6!+3d6r<3', '3d6!>(1d6)+2d8', '3d6!!+{4d6!,2d4}kh1']) {
    for (const steps of [20, 30, 40]) {
      for (let seed = 0; seed < 40; seed++) {
        const options = (): RollOptions => ({ limits: { steps }, random: random.seeded(seed), rollDice: allNull });
        const now = tryRoll(formula, options());
        assert.ok(now.ok || now.error.code === 'tooManySteps', `${formula}, ${steps} steps, seed ${seed}`);
        assert.deepEqual(unnamed(await tryRollAsync(formula, options())), unnamed(now));
      }
    }
  }
  const result = tryRoll('2000d6!+2000d6!', { random: random.seeded(1), rollDice: allNull });
  assert.ok(!result.ok && result.error.code === 'tooManySteps');
});

test('a function that catches the end of the steps left to an attempt gives no result, and no false error (Safeguard S34)', async () => {
  const safe: RollFunction = {
    args: { min: 1, max: 1 },
    evaluate([arg]) {
      try {
        return arg.roll().items.reduce((sum, { value }) => sum + (value.kind === 'number' ? value.value : 0), 0);
      } catch {
        return 0;
      }
    },
  };
  const functions = { add: { safe } };
  let stopped = 0;
  for (const formula of ['safe(4d6!+4d6!)', '3d6!+safe(6d6!)', 'safe(3d6!)+safe(5d8!)']) {
    for (const steps of [25, 30, 40]) {
      for (let seed = 0; seed < 60; seed++) {
        const options = (): RollOptions => ({ functions, limits: { steps }, random: random.seeded(seed) });
        const now = tryRoll(formula, { ...options(), rollDice: allNull });
        const id = `${formula}, ${steps} steps, seed ${seed}`;
        assert.deepEqual(unnamed(await tryRollAsync(formula, { ...options(), rollDice: allNull })), unnamed(now), id);
        if (now.ok) {
          assert.deepEqual(unnumbered(now), unnumbered(roll(formula, options())), id);
          continue;
        }
        assert.equal(now.error.code, 'tooManySteps', id);
        assert.deepEqual(now.error.vars, { max: 4 * steps }, id);
        stopped++;
      }
    }
  }
  assert.ok(stopped > 0, 'some of them ran out of steps');
  // With the limits of every roll, and with a table that arrives late in place of dice.
  const huge = tryRoll('safe(repeat(100,30d6!))', { functions, random: random.seeded(1), rollDice: allNull });
  assert.ok(!huge.ok && huge.error.code === 'tooManySteps');
  const cells = Array.from({ length: 8 }, (_, i) => `1${'+1'.repeat(20)}+[[T${i + 1}]]`);
  const find = (target: string): TableSource => ({ pick: () => ({ text: cells[Number(target.slice(1))] ?? '1' }) });
  const options: RollOptions = { functions, limits: { steps: 700 } };
  assert.equal(rollTotal('safe([[T0]])', { ...options, table: find }), 8 * 21 + 1);
  const late = await tryRollAsync('safe([[T0]])', { ...options, table: (target) => later(find(target)) });
  assert.ok(!late.ok && late.error.code === 'tooManySteps');
});

test('the steps of each attempt are kept only for a test that asks for them', async () => {
  asyncCounts.record = false;
  asyncCounts.steps = [];
  try {
    for (let i = 0; i < 20; i++) {
      roll('2d6!', { rollDice: allNull });
      await rollAsync('2d6!', { rollDice: allNull });
    }
    assert.deepEqual(asyncCounts.steps, []);
  } finally {
    asyncCounts.record = true;
  }
});

test('a huge count of digit dice that throw nothing is refused at once (Safeguard S1)', async () => {
  const start = performance.now();
  for (const formula of [Array(4).fill('999999999d00%').join('+'), '(999999999)d00%', '1d6+999999999d0%']) {
    const options: RollOptions = { ...DR, rollDice: (dice) => dice.map(() => 1) };
    const now = tryRoll(formula, options);
    assert.ok(!now.ok && now.error.code === 'tooManyDice', formula);
    assert.deepEqual(await tryRollAsync(formula, options), now, formula);
  }
  // One of these terms alone took 2 s when the plan went over its dice.
  const time = performance.now() - start;
  assert.ok(time < 1500, `${time} ms`);
  assert.equal(roll('10000d00%', { ...DR, rollDice: nothing }).total, 0);
});

test('a target that changes when the roll runs again is an Error, and the explosions kept are not used (Safeguard S65)', () => {
  let turn = 0;
  const f: RollFunction = { args: { min: 0, max: 0 }, evaluate: () => (turn++ < 2 ? 5 : 4) };
  assert.throws(() => roll('3d6!>(f())', { functions: { add: { f } }, rollDice: (dice) => dice.map(() => 6) }), { name: 'Error', message: /needed other dice when it ran again/ });
});

test('signal reaches rollDice and stops the wait for it, and leaves no listener and no rejection behind', async () => {
  const controller = new AbortController();
  const { signal } = controller;
  const listeners = new Set<unknown>();
  const counted = {
    get aborted() {
      return signal.aborted;
    },
    get reason(): unknown {
      return signal.reason;
    },
    addEventListener(type: 'abort', listener: () => void) {
      listeners.add(listener);
      signal.addEventListener(type, listener);
    },
    removeEventListener(type: 'abort', listener: () => void) {
      listeners.delete(listener);
      signal.removeEventListener(type, listener);
    },
  };
  assert.equal((await rollAsync('5d6!', { signal: counted, rollDice: (dice, context) => (assert.equal(context.signal, counted), later(dice.map(() => 2))) })).total, 10);
  assert.equal(listeners.size, 0);
  let fail: (error: Error) => void = () => undefined;
  const waiting = rollAsync('5d6', { signal: counted, rollDice: () => new Promise((_, reject) => (fail = reject)) });
  await later(null);
  const reason = new Error('the person closed the window');
  controller.abort(reason);
  await assert.rejects(waiting, (e) => e === reason);
  // The dice fail after the abort: nobody hears it.
  fail(new Error('too late'));
  await later(null);
  await later(null);
  assert.equal(listeners.size, 0);
  assert.deepEqual(unhandled, []);
  await assert.rejects(rollAsync('1d6', { signal, rollDice: nothing }), (e) => e === reason);
  for (const call of [roll, tryRoll, rollTotal]) assert.throws(() => call('1d6', { signal, rollDice: nothing } as RollOptions), { name: 'TypeError', message: /signal/ });
});

test('a signal that aborts inside an attempt stops the roll before rollDice is called', async () => {
  const controller = new AbortController();
  const reason = new Error('enough');
  const stop: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([arg]) => (controller.abort(reason), arg.roll().items.length) };
  await assert.rejects(rollAsync('stop(1d6)', { signal: controller.signal, functions: { add: { stop } }, rollDice: nothing }), (e) => e === reason);
});

test('a random that is not a source throws before any die is asked for, and a source that throws reaches the caller', () => {
  assert.throws(() => roll('1d6', { random: 5 as unknown as () => number, rollDice: nothing }), { name: 'TypeError', message: /random must be/ });
  const error = new Error('no more numbers');
  const random = (): never => {
    throw error;
  };
  for (const formula of ['2d6!', '2d6', 'repeat(2,1d6)']) assert.throws(() => tryRoll(formula, { random, rollDice: (dice) => dice.map(() => null) }), (e) => e === error, formula);
  assert.throws(() => roll('2d6!', { random: () => 1, rollDice: (dice) => dice.map(() => null) }), RangeError);
});

test('a rollDice may roll with the engine itself', () => {
  assert.equal(roll('2d6+3', { rollDice: (dice) => dice.map(({ sides }) => rollTotal(`1d${sides}`, { random: () => 0.5 })) }).total, 11);
});

test('a count with a fraction asks for the dice that it rolls, and for no other (Safeguard S65)', () => {
  for (const [formula, count] of [['(1.4)d6', 1], ['(1.5)d6', 2], ['(0.4)d6', 0], ['(2.6)d6kh1', 3]] as const) {
    const asked: DieRequest[] = [];
    const outcome = roll(formula, { notation: 'plain', rollDice: (dice) => (asked.push(...dice), dice.map(() => 3)) });
    assert.deepEqual([asked.length, outcome.dice.length], [count, count], formula);
  }
});
