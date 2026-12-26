/**
 * The steps and the rules of the evaluator that no notation of the package writes yet: they are for RPG Dice Roller. The
 * trees are made by hand. The expected numbers are what `@dice-roller/rpg-dice-roller` 5.5.4 gave for the same faces,
 * unless the test says that we do something else on purpose.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Operator, DiceNode, Formula, FormulaNode, Rules, Step, Target } from '../src/ast.ts';
import { rollOutside } from '../src/attempts.ts';
import { DEFAULT_SETTINGS, overlay } from '../src/config/resolve.ts';
import { DiceError } from '../src/errors.ts';
import { evaluateFormula } from '../src/evaluator/index.ts';
import type { DiceConfig, DieRequest, Outcome } from './all.ts';
import { readersOf, rulesOf } from '../src/readers.ts';
import { rpgdiceroller } from '../src/rpgdiceroller/parser.ts';
import { faces, ranged, script, unnumbered } from './helpers.ts';

const at = { start: 0, end: 0 };
const RULES: Rules = { notation: 'rpgdiceroller', highlight: 'any', averageOfCount: 'error', countsSavedFormulas: true, savedConstantAs: 'text', remainderSign: 'divisor', functions: rulesOf(rpgdiceroller).functions };

const num = (value: number): FormulaNode => ({ type: 'number', value, ...at });
const target = (op: Target['op'], value: number): Target => ({ op, value: num(value), ...at });
const bin = (left: FormulaNode, op: Operator, right: FormulaNode): FormulaNode => ({ type: 'binary', op, left, right, ...at });
const call = (name: string, ...args: FormulaNode[]): FormulaNode => ({ type: 'call', name, args: args.map((expr) => ({ expr, ...at })), ...at });
const group = (args: FormulaNode[], ...steps: Step[]): FormulaNode => ({ type: 'group', args: args.map((expr) => ({ expr, ...at })), steps, stepsStart: null, ...at }) as FormulaNode;

function dice(count: number, sides: number, ...steps: Step[]): DiceNode {
  return {
    type: 'dice',
    count: num(count),
    rounding: 'round',
    negativeCount: 'none',
    faces: { type: 'range', min: 1, max: sides },
    critical: { extremes: true, successes: [], failures: [] },
    compares: 'value',
    draw: { explode: null, rerolls: [] },
    steps,
    ...at,
  } as DiceNode;
}

const clamp = (low: number | null, high: number | null): Step => ({ type: 'clamp', low, high });
const explode = (merge: boolean, penetrate: boolean, ...targets: Target[]): Step => ({ type: 'explode', merge, times: 1000, targets, penetrate });
const different = (times: number, ...targets: Target[]): Step => ({ type: 'uniqueInTurn', times, targets });
/** `kh2`, `kl1`, `dh1`, `dl3`, with the ties of RPG Dice Roller: the dice in ascending order, and a cut in the list. */
const pick = (text: string): Step => ({ type: text[0] === 'k' ? 'keep' : 'drop', which: text[1] === 'h' ? 'high' : 'low', count: Number(text.slice(2)), ties: text[1] === 'h' ? 'last' : 'first', skipLone: false, among: 'all' });
const count = (hits: Target[], misses: Target[] = [], more: { counts?: 'total' } = {}): Step => ({ type: 'count', successes: hits, failures: misses, onBoth: 'success', rollTargets: 'once', counts: 'dice', ...more });

const settingsOf = (config: DiceConfig) => overlay(DEFAULT_SETTINGS, config);
const treeOf = (node: FormulaNode, rules: Rules): Formula => ({ node, end: 0, rules }) as Formula;

function roll(node: FormulaNode, random: number[], config: DiceConfig = {}, rules: Rules = RULES): Outcome {
  const settings = settingsOf({ random: script(random), ...config });
  const { read, readCell } = readersOf(settings);
  return evaluateFormula(treeOf(node, rules), '', settings, read, readCell, null, 'x');
}

function fails(node: FormulaNode, random: number[], code: string, config: DiceConfig = {}, rules: Rules = RULES): void {
  assert.throws(
    () => roll(node, random, config, rules),
    (e) => e instanceof DiceError && e.detail.code === code,
    code,
  );
}

const values = (outcome: Outcome): number[] => outcome.dice.map((die) => die.value);
const kept = (outcome: Outcome): boolean[] => outcome.dice.map((die) => die.kept);

test('clamp raises the low dice and lowers the high ones, and the face stays in `natural`', () => {
  const low = roll(dice(4, 6, clamp(3, null)), faces(6, 1, 2, 3, 6));
  assert.equal(low.total, 15);
  assert.deepEqual(low.dice.map((die) => die.natural), [1, 2, 3, 6]);
  assert.equal(low.breakdown, '[3^, 3^, 3, 6]');
  assert.equal(roll(dice(2, 6, clamp(null, 3)), faces(6, 1, 6)).breakdown, '[1, 3v]');
  assert.equal(roll(dice(4, 6, clamp(null, 3)), faces(6, 1, 2, 3, 6)).total, 9);
  assert.deepEqual(values(roll(dice(3, 6, clamp(2, 5)), faces(6, 1, 4, 6))), [2, 4, 5]);
  // `1d6min4max2`: first up, then down.
  assert.equal(roll(dice(1, 6, clamp(4, null), clamp(null, 2)), faces(6, 1)).total, 2);
});

test('the steps after a clamp see the new value, and a die of a later explosion is not clamped', () => {
  // `4d6max3!`: a 6 is worth 3, so nothing explodes.
  assert.equal(roll(dice(4, 6, clamp(null, 3), explode(false, false)), faces(6, 6, 6, 1, 2)).total, 9);
  // `1d6min6!`: the 1 is worth 6 and explodes; the 2 that comes stays 2.
  assert.deepEqual(values(roll(dice(1, 6, clamp(6, null), explode(false, false)), faces(6, 1, 2))), [6, 2]);
});

test('penetrate takes 1 off each new die, and the face decides if it goes on', () => {
  const split = roll(dice(2, 6, explode(false, true)), faces(6, 6, 1, 6, 3));
  // In the order of the ids: the two dice of the formula, and then the explosions.
  assert.deepEqual(values(split), [6, 1, 5, 2]);
  assert.equal(split.breakdown, '[6!, 5!, 2, 1]');
  assert.equal(split.total, 14);
  assert.deepEqual(split.dice.map((die) => die.natural), [6, 1, 6, 3]);
  assert.deepEqual(split.dice.map((die) => die.exploded), [true, false, true, false]);
  const merged = roll(dice(2, 6, explode(true, true)), faces(6, 6, 1, 6, 3));
  assert.deepEqual(values(merged), [13, 1]);
  assert.deepEqual(merged.dice[0].rolls, [6, 6, 3]);
  // With a target too.
  assert.deepEqual(values(roll(dice(1, 6, explode(false, true, target('>=', 5))), faces(6, 5, 5, 4))), [5, 4, 3]);
});

test('an explosion without `penetrate` is as it was', () => {
  assert.deepEqual(values(roll(dice(1, 6, explode(false, false)), faces(6, 6, 6, 3))), [6, 6, 3]);
  assert.equal(roll(dice(1, 6, explode(true, false)), faces(6, 6, 6, 3)).total, 15);
});

test('different draws each die again until no die before it has its value', () => {
  const all = roll(dice(4, 6, different(1000)), faces(6, 3, 3, 3, 3, 1, 3, 2, 4));
  assert.deepEqual(values(all), [3, 1, 2, 4]);
  assert.equal(all.draws.length, 8);
  assert.deepEqual(all.dice.map((die) => die.unique), [false, true, true, true]);
  assert.deepEqual(all.dice[2].rolls, [3, 3, 2]);
  // `uo`: once for each die, even when it still repeats.
  const once = roll(dice(4, 6, different(1)), faces(6, 3, 3, 3, 3, 1, 3, 2));
  assert.deepEqual(values(once), [3, 1, 3, 2]);
  assert.equal(once.draws.length, 7);
});

test('different with a target only draws again the repeated values that meet it', () => {
  const step = different(1000, target('<', 4));
  assert.deepEqual(values(roll(dice(4, 6, step), faces(6, 5, 5, 2, 2, 6))), [5, 5, 2, 6]);
  assert.equal(roll(dice(3, 6, step), faces(6, 5, 5, 5)).draws.length, 3);
});

test('different ends: by its own number of times, and by the limits of dice and steps (S1, S19)', () => {
  // A die of one face can never be different.
  const stuck = dice(3, 1, different(1000));
  const plenty = Array<number>(3000).fill(0);
  assert.equal(roll(stuck, plenty, { limits: { dice: 5000 } }).draws.length, 2003);
  fails(stuck, plenty, 'tooManyDice', { limits: { dice: 1500 } });
  fails(stuck, plenty, 'tooManySteps', { limits: { dice: 5000, steps: 1500 } });
});

test('keep and drop among all the dice pick the ones that are out too', () => {
  // `4d6kh3dl2` drops the 1, that is out, and the 2.
  assert.equal(roll(dice(4, 6, pick('kh3'), pick('dl2')), faces(6, 1, 2, 3, 4)).total, 7);
  assert.equal(roll(dice(4, 6, pick('kh1'), pick('kl1')), faces(6, 1, 2, 3, 4)).total, 0);
  assert.equal(roll(dice(1, 20, pick('dl1')), faces(20, 15)).total, 0);
  // With `'kept'`, the second step only sees the 2, the 3 and the 4, and drops two of them.
  const alive = [pick('kh3'), pick('dl2')].map((step) => {
    const { among, ...rest } = step as Extract<Step, { type: 'keep' | 'drop' }>;
    assert.equal(among, 'all');
    return rest;
  });
  assert.equal(roll(dice(4, 6, ...alive), faces(6, 1, 2, 3, 4)).total, 4);
});

test('among equals, the high picks start from the last die and the low ones from the first', () => {
  assert.deepEqual(kept(roll(dice(4, 6, pick('kh2')), faces(6, 5, 5, 5, 1))), [false, true, true, false]);
  assert.deepEqual(kept(roll(dice(4, 6, pick('kl2')), faces(6, 5, 5, 5, 6))), [true, true, false, false]);
  assert.deepEqual(kept(roll(dice(4, 6, pick('dh2')), faces(6, 5, 5, 5, 1))), [true, false, false, true]);
  assert.deepEqual(kept(roll(dice(4, 6, pick('dl2')), faces(6, 5, 5, 5, 6))), [false, false, true, true]);
});

test('a die that two steps take out has one mark of it', () => {
  const outcome = roll(dice(2, 6, pick('kh1'), pick('dl1')), faces(6, 1, 4));
  assert.deepEqual(kept(outcome), [false, true]);
  assert.equal(outcome.total, 4);
});

test('more dice than there are: a keep keeps all and a drop drops all, on purpose', () => {
  // The library cuts the list with a negative number: `4d6kh5` keeps 1 die and `4d6dh5` drops 1.
  assert.equal(roll(dice(4, 6, pick('kh5')), faces(6, 1, 2, 3, 4)).total, 10);
  assert.equal(roll(dice(4, 6, pick('dh5')), faces(6, 1, 2, 3, 4)).total, 0);
});

test('a count where the success wins', () => {
  // `3d6>3f>2` on 3, 4, 1.
  const both = roll(dice(3, 6, count([target('>', 3)], [target('>', 2)])), faces(6, 3, 4, 1));
  assert.equal(both.total, 0);
  assert.deepEqual(both.dice.map((die) => [die.success, die.failure]), [[false, true], [true, false], [false, false]]);
  // The other two rules, on the same dice: each die counts for both, or the failure wins.
  const as = (onBoth: 'both' | 'failure'): number | null => roll(dice(3, 6, { type: 'count', successes: [target('>', 3)], failures: [target('>', 2)], onBoth, rollTargets: 'once', counts: 'dice' }), faces(6, 3, 4, 1)).total;
  assert.equal(as('both'), -1);
  assert.equal(as('failure'), -2);
});

test('the success wins with targets that are rolled for each die too', () => {
  const step: Step = { type: 'count', successes: [target('>', 3)], failures: [target('>', 2)], onBoth: 'success', rollTargets: 'perDie', counts: 'dice' };
  assert.equal(roll(dice(3, 6, step), faces(6, 3, 4, 1)).total, 0);
});

test('a dropped die does not count', () => {
  assert.equal(roll(dice(4, 6, pick('dh1'), count([target('>', 3)])), faces(6, 4, 5, 6, 1)).total, 2);
});

test('groups of many expressions: each one is an element, with the same picks', () => {
  const three = (...steps: Step[]) => roll(group([dice(1, 6), dice(1, 6), dice(1, 6)], ...steps), faces(6, 5, 5, 2));
  assert.deepEqual(kept(three(pick('kh1'))), [false, true, false]);
  assert.deepEqual(kept(three(pick('kl2'))), [true, false, true]);
  assert.equal(three(pick('kh2'), pick('dl1')).total, 10);
  assert.equal(three(count([target('>', 4)], [target('>', 1)])).total, 1);
  assert.equal(three(count([target('>', 4)], [target('<', 3)], { counts: 'total' })).total, 1);
});

test('a group of one expression: the picks act on all its dice, and `whole` counts its total', () => {
  // `{2d6+1d8}kh1`
  assert.equal(roll(group([bin(dice(2, 6), '+', dice(1, 8))], pick('kh1')), [...faces(6, 1, 5), ...faces(8, 3)]).total, 5);
  // `{2d6+1d6}>2` is one success, and not one for each die.
  const sum = bin(dice(2, 6), '+', dice(1, 6));
  assert.equal(roll(group([sum], count([target('>', 2)], [], { counts: 'total' })), faces(6, 1, 2, 3)).total, 1);
  assert.equal(roll(group([dice(3, 6)], count([target('>', 2)], [], { counts: 'total' })), faces(6, 3, 4, 5)).total, 1);
  assert.equal(roll(group([dice(3, 6)], count([target('>', 20)], [target('<', 13)], { counts: 'total' })), faces(6, 3, 4, 5)).total, -1);
  // After a pick, the total is the one of the dice that are left.
  assert.equal(roll(group([sum], pick('kh1'), count([target('>', 3)], [], { counts: 'total' })), faces(6, 1, 2, 3)).total, 0);
  // Without `whole`, a sum cannot be counted die by die.
  fails(group([sum], count([target('>', 2)])), faces(6, 1, 2, 3), 'groupShape');
});

test('the remainder has the sign of the divisor when the rules say so', () => {
  const dividend: Rules = { ...RULES, remainderSign: 'dividend' };
  assert.equal(RULES.remainderSign, 'divisor');
  const cases: [number, number, number, number][] = [[-7, 3, 2, -1], [7, -3, -2, 1], [7, 3, 1, 1], [-7, -3, -1, -1], [-6, 3, 0, 0], [5.5, 2, 1.5, 1.5]];
  for (const [a, b, floored, truncated] of cases) {
    assert.equal(roll(bin(num(a), '%', num(b)), []).total, floored, `${a} % ${b}`);
    assert.equal(roll(bin(num(a), '%', num(b)), [], {}, dividend).total, truncated, `${a} % ${b}, truncated`);
  }
  // The library gives 7 for `7%0`; here a remainder of zero is an error, as in the other notations.
  fails(bin(num(7), '%', num(0)), [], 'divZero');
});

test('the remainder keeps its rule when a group drops dice and the total is made again', () => {
  // `{(1d6-9)%4+1d6}`: -7 % 4 is 1, and not -3. `dh1` takes out the 5.
  const inside = bin(bin({ type: 'paren', expr: bin(dice(1, 6), '-', num(9)), ...at }, '%', num(4)), '+', dice(1, 6));
  assert.equal(roll(group([inside]), faces(6, 2, 5)).total, 6);
  assert.equal(roll(group([inside], pick('dh1')), faces(6, 2, 5)).total, 1);
});

test('the functions of the rules take the place of the ones of the settings', () => {
  assert.equal(roll(call('sqrt', num(9)), []).total, 3);
  assert.equal(roll(call('sign', num(-4)), []).total, -1);
  const { functions, ...none } = RULES;
  assert.ok(functions);
  // Of the settings: there is no `sqrt`, and `round` is the one of the package.
  fails(call('sqrt', num(9)), [], 'unknownFunction', {}, none);
  assert.equal(roll(call('round', num(-2.5)), [], {}, none).total, -2);
  assert.equal(roll(call('round', num(-2.5)), []).total, -3);
  // And one that a program adds is not there.
  fails(call('each', num(9)), [], 'unknownFunction');
});

test('every function on one number', () => {
  const cases: [string, number, number][] = [
    ['abs', -2, 2], ['ceil', 1.2, 2], ['cos', 0, 1], ['exp', 0, 1], ['floor', -1.2, -2], ['log', 1, 0], ['round', 2.5, 3], ['round', 2.4, 2],
    ['round', 0, 0], ['sign', 0, 0], ['sin', 0, 0], ['sqrt', 16, 4], ['tan', 0, 0],
  ];
  for (const [name, x, expected] of cases) assert.equal(roll(call(name, num(x)), []).total, expected, `${name}(${x})`);
  assert.deepEqual([...rulesOf(rpgdiceroller).functions.keys()].sort(), ['abs', 'ceil', 'cos', 'exp', 'floor', 'log', 'max', 'min', 'pow', 'round', 'sign', 'sin', 'sqrt', 'tan']);
  // The library gives 0 for the root of a negative number; here it is an error.
  fails(call('sqrt', num(-1)), [], 'notFinite');
  fails(call('log', num(0)), [], 'notFinite');
});

test('max, min and pow take two arguments', () => {
  for (const name of ['max', 'min', 'pow']) assert.deepEqual(rulesOf(rpgdiceroller).functions.get(name)?.args, { min: 2, max: 2 });
  const max = roll(call('max', dice(2, 6), dice(1, 6)), faces(6, 1, 2, 6));
  assert.equal(max.total, 6);
  assert.deepEqual(kept(max), [false, false, true]);
  assert.equal(roll(call('min', dice(2, 6), dice(1, 6)), faces(6, 1, 2, 6)).total, 3);
  const pow = roll(call('pow', dice(1, 6), dice(1, 6)), faces(6, 3, 2));
  assert.equal(pow.total, 9);
  assert.deepEqual(kept(pow), [true, true]);
  fails(call('pow', num(0), num(-1)), [], 'notFinite');
});

test('pow refuses a list and what is not a number', () => {
  const evaluate = (() => {
    const fn = rulesOf(rpgdiceroller).functions.get('pow');
    assert.ok(fn && 'evaluate' in fn);
    return fn;
  })();
  const ctx = { fail: (given: unknown) => { throw new DiceError(given as never); } } as never;
  const arg = (...items: object[]) => ({ roll: () => ({ items, parts: null }) }) as never;
  const two = { value: { kind: 'number', value: 2 }, dice: [] };
  assert.throws(() => evaluate.evaluate([arg(two, two), arg(two)], ctx), (e) => e instanceof DiceError && e.detail.code === 'listHere');
  assert.throws(() => evaluate.evaluate([arg(two), arg({ value: { kind: 'symbols' }, dice: [] })], ctx), (e) => e instanceof DiceError && e.detail.code === 'notNumber');
  const max = rulesOf(rpgdiceroller).functions?.get('max');
  assert.ok(max && 'evaluate' in max);
  assert.throws(() => max.evaluate([arg(two), arg({ value: { kind: 'symbols' }, dice: [] })], ctx), (e) => e instanceof DiceError && e.detail.code === 'notNumber');
});

test('an average keeps and drops, and leaves the other steps out', () => {
  const average = { average: true } as DiceConfig;
  assert.equal(roll(dice(4, 6, clamp(5, null)), [], average).total, 14);
  assert.equal(roll(dice(4, 6, explode(false, true), different(1000)), [], average).total, 14);
  assert.equal(roll(dice(4, 6, pick('kh3'), pick('dl2')), [], average).total, 7);
  fails(dice(4, 6, count([target('>', 3)])), [], 'noAverage', average);
});

/** Every new step, with faces that make each one act. */
const MIXED: [string, FormulaNode][] = [
  ['clamp and penetrate', dice(4, 6, clamp(2, 5), explode(false, true, target('>=', 5)))],
  ['penetrate in one die', dice(4, 6, explode(true, true, target('>=', 4)), pick('kh2'))],
  ['different', dice(5, 6, different(1000), pick('dl2'))],
  ['different once, with a target', dice(5, 4, different(1, target('>', 1)), count([target('=', 4)], [target('<', 3)]))],
  ['a group', group([bin(dice(3, 6, explode(false, true)), '+', dice(2, 4, different(1000)))], pick('kh2'), count([target('>', 1)], [], { counts: 'total' }))],
  ['functions', call('max', dice(3, 6, different(1000)), call('pow', dice(1, 4, clamp(2, null)), num(2)))],
];

/** A small generator with a seed, so a failure can be repeated. */
function generator(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

test('the draws of a roll give the same roll again', () => {
  for (const [name, node] of MIXED) {
    for (let seed = 1; seed <= 40; seed++) {
      const first = roll(node, [], { random: generator(seed) });
      assert.deepEqual(roll(node, [...first.draws]), first, `${name}, seed ${seed}`);
    }
  }
});

test('dice from outside give the same as the engine with the same faces', () => {
  let asked = 0;
  for (const [name, node] of MIXED) {
    for (let seed = 1; seed <= 40; seed++) {
      const next = generator(seed);
      const rollDice = (wants: readonly DieRequest[]): number[] => {
        asked += wants.length;
        return wants.map(({ sides }) => 1 + Math.floor(next() * sides));
      };
      const settings = settingsOf({ random: () => assert.fail('every die comes from outside'), rollDice });
      const outside = rollOutside({ formula: '', tree: treeOf(node, RULES), settings, readers: readersOf(settings), rollId: 'x' });
      // The faces of a replay are the ones that came, in the order of the evaluator.
      assert.deepEqual(unnumbered(roll(node, [...outside.draws])), unnumbered(outside), `${name}, seed ${seed}`);
    }
  }
  assert.ok(asked > 1000);
});

test('a Fate die is clamped and made different by its value', () => {
  const fate = (...steps: Step[]): FormulaNode => ({ ...dice(3, 6, ...steps), faces: { type: 'range', min: -1, max: 1 } }) as FormulaNode;
  assert.equal(roll(fate(clamp(0, null)), ranged(-1, 1, -1, 0, 1)).total, 1);
  assert.deepEqual(values(roll(fate(different(1000)), ranged(-1, 1, 1, 1, 1, 0, 0, -1))), [1, 0, -1]);
});

test('an explosion of the draw can stay in one die and penetrate at once', () => {
  const one = (penetrate: boolean): DiceNode => ({ ...dice(1, 6), draw: { explode: { merge: true, penetrate, times: Infinity, targets: [] }, rerolls: [{ times: Infinity, targets: [target('=', 1)] }] } });
  assert.equal(roll(one(true), faces(6, 6, 6, 2)).total, 6 + 5 + 1);
  assert.equal(roll(one(false), faces(6, 6, 6, 2)).total, 14);
  // A reroll starts the die again, and its first face is whole.
  assert.equal(roll(one(true), faces(6, 6, 1, 4)).total, 4);
});

test('an explosion and a reroll of the draw stop at their number of times, and take many targets', () => {
  const one = (draw: Partial<DiceNode['draw']>, count = 1): DiceNode => ({ ...dice(count, 6), draw: { explode: null, rerolls: [], ...draw } });
  const explosion = (times: number, ...targets: Target[]): DiceNode['draw']['explode'] => ({ merge: false, penetrate: false, times, targets });
  // Each die starts to count again.
  assert.equal(roll(one({ explode: explosion(2) }, 2), faces(6, 6, 6, 6, 6, 1)).breakdown, '[6!, 6!, 6, 6!, 1]');
  assert.equal(roll(one({ explode: explosion(9, target('=', 1), target('=', 5)) }), faces(6, 5, 1, 6)).total, 12);
  assert.equal(roll(one({ rerolls: [{ times: 2, targets: [target('<', 3)] }] }), faces(6, 1, 2, 1)).total, 1);
  assert.equal(roll(one({ rerolls: [{ times: 1, targets: [target('=', 1), target('=', 3)] }] }), faces(6, 3, 1)).total, 1);
  // The rerolls that end share their times, and one without end does not spend them.
  const shared = [1, 2].map((face) => ({ times: 1, targets: [target('=', face)] }));
  assert.equal(roll(one({ rerolls: shared }), faces(6, 1, 2)).total, 2);
  assert.equal(roll(one({ rerolls: [{ times: Infinity, targets: [target('=', 1)] }, shared[1]] }), faces(6, 1, 1, 2, 1, 2)).total, 2);
  // A die that shows what makes it go on, and only so many times, ends: dice from outside are asked for it.
  const always = one({ explode: explosion(3, target('>', 0)) });
  const settings = settingsOf({ rollDice: (asked: readonly DieRequest[]) => asked.map(() => 4) });
  const outside = rollOutside({ formula: '', tree: treeOf(always, RULES), settings, readers: readersOf(settings), rollId: 'x' });
  assert.equal((outside as Outcome).total, 16);
});
