/**
 * The limits of dice and of steps hold for all the work of a roll, in every way of rolling it: the dice that nothing
 * draws (the ones of an average, and the digits that are all 0), and the dice that each step or group goes over.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { basic, createEngine, obsidiandiceroller, random, rpgdiceroller } from './all.ts';
import type { DiceConfig, DiceModifier, Notation, RollOptions } from './all.ts';
import { evalCounts } from '../src/evaluator/index.ts';
import { itemsOf } from './helpers.ts';
import { plain } from './plain.ts';

type Made = { dice: number } | { code: string };

const ofResult = (result: { ok: true; dice: readonly unknown[] } | { ok: false; error: { code: string } }): Made =>
  result.ok ? { dice: result.dice.length } : { code: result.error.code };

const engineOf = (notation: Notation, limits: DiceConfig['limits'] = {}): ReturnType<typeof createEngine> => createEngine({ notation, limits, random: random.seeded(7) });

/** Every way of rolling a formula that gives a result. */
const WAYS: readonly (readonly [string, boolean, (formula: string, notation: Notation, limits: DiceConfig['limits']) => Made | Promise<Made>])[] = [
  ['roll', false, (formula, notation, limits) => ofResult(engineOf(notation, limits).tryRoll(formula))],
  [
    'without the detail',
    false,
    (formula, notation, limits) => {
      // The list of dice is empty without the detail; these formulas use one random number for each die.
      const result = engineOf(notation, limits).tryRoll(formula, { detail: 'none' });
      return ofResult(result.ok ? { ok: true, dice: result.draws } : result);
    },
  ],
  ['rollAsync', false, async (formula, notation, limits) => ofResult(await engineOf(notation, limits).tryRollAsync(formula))],
  ['rollDice', false, (formula, notation, limits) => ofResult(engineOf(notation, limits).tryRoll(formula, { rollDice: (dice) => dice.map(() => null) }))],
  ['parts', false, (formula, notation, limits) => ofResult(engineOf(notation, limits).tryRoll(formula.split('+').map((text) => ({ text }))))],
  ['average', true, (formula, notation, limits) => ofResult(engineOf(notation, limits).tryRoll(formula, { average: true }))],
];

/** The number of steps that a formula takes: the lowest limit that lets it through. */
function stepsOf(formula: string, notation: Notation, options: RollOptions = {}): number {
  let low = 1;
  let high = 1_000_000;
  while (low < high) {
    const middle = (low + high) >> 1;
    const result = createEngine({ notation, limits: { steps: middle }, random: random.seeded(7) }).tryRoll(formula, options);
    if (result.ok) high = middle;
    else {
      assert.equal(result.error.code, 'tooManySteps', `${formula}: ${result.error.text}`);
      low = middle + 1;
    }
  }
  return low;
}

test('the limit of steps stops every way of rolling, in each notation of the package (Safeguard S19)', async () => {
  for (const notation of [plain, basic, obsidiandiceroller, rpgdiceroller]) {
    for (const [way, , made] of WAYS) {
      const at = `${notation.name}, ${way}`;
      assert.deepEqual(await made('9d6+9d6', notation, {}), { dice: 18 }, at);
      assert.deepEqual(await made('9d6+9d6', notation, { steps: 15 }), { code: 'tooManySteps' }, at);
    }
  }
});

test('the limit of dice is of the whole formula in every way that draws, in each notation of the package (Safeguard S1)', async () => {
  for (const notation of [plain, basic, obsidiandiceroller, rpgdiceroller]) {
    for (const [way, average, made] of WAYS) {
      if (average) continue;
      assert.deepEqual(await made('9d6+9d6', notation, { dice: 17 }), { code: 'tooManyDice' }, `${notation.name}, ${way}`);
    }
  }
});

test('a die of digits that are all 0 counts as a die, though it draws nothing (Safeguards S1 and S19)', () => {
  const limited = engineOf(obsidiandiceroller, { dice: 50 });
  assert.deepEqual(ofResult(limited.tryRoll('50d0%')), { dice: 50 });
  assert.deepEqual(ofResult(limited.tryRoll('50d0%+1d0%')), { code: 'tooManyDice' });
  assert.deepEqual(ofResult(limited.tryRoll('50d00%+1d6')), { code: 'tooManyDice' });
  // A digit that is drawn is the one that counts: the 0 beside it costs nothing more.
  assert.deepEqual(ofResult(limited.tryRoll('50d60%')), { dice: 50 });
  assert.equal(stepsOf('9d0%', obsidiandiceroller), stepsOf('9d6', obsidiandiceroller));
  // No random number is used: the next die has the first one.
  const [die] = createEngine({ notation: obsidiandiceroller, random: random.sequence([0.5]) }).roll('3d0%+1d6').dice.slice(-1);
  assert.equal(die.value, 4);
});

test('a formula of digits that are all 0 stops before its dice are made, as long as a formula may be', () => {
  const formula = `1${'+9999d0%'.repeat(124)}`;
  assert.equal(formula.length, 993);
  assert.deepEqual(ofResult(engineOf(obsidiandiceroller).tryRoll(formula)), { code: 'tooManyDice' });
  const resolve = (): { formula: string; notation: string } => ({ formula, notation: obsidiandiceroller.name });
  assert.deepEqual(ofResult(engineOf(obsidiandiceroller).tryRoll(`1${'+aa'.repeat(300)}`, { resolve })), { code: 'tooManyDice' });
});

test('the dice of an average are steps, and not dice, in a notation where only the dice of one term are limited', () => {
  for (const notation of [obsidiandiceroller, rpgdiceroller]) {
    assert.equal(stepsOf('9d6', notation, { average: true }), stepsOf('9d6', notation), notation.name);
    assert.equal(engineOf(notation).roll('9999d6+9999d6', { average: true }).total, 69_993, notation.name);
    assert.deepEqual(ofResult(engineOf(notation).tryRoll(`1${'+9999d6'.repeat(124)}`, { average: true, detail: 'none' })), { code: 'tooManySteps' }, notation.name);
  }
  assert.equal(stepsOf('9d66%', obsidiandiceroller, { average: true }), stepsOf('9d6', obsidiandiceroller, { average: true }));
  // Where the dice of the whole formula are limited, they are in an average too.
  for (const notation of [plain, basic]) assert.deepEqual(ofResult(engineOf(notation).tryRoll('9999d6+9999d6', { average: true })), { code: 'tooManyDice' }, notation.name);
});

test('a step of the dice costs half a step of work for each die, rounded up, and an average pays the same (Safeguard S19)', () => {
  for (const options of [{}, { average: true }]) {
    const alone = stepsOf('101d6', obsidiandiceroller, options);
    assert.equal(stepsOf('101d6s', obsidiandiceroller, options), alone + 51);
    for (const step of ['k50', 'kl50', 'dl50', 'dh50']) {
      for (const times of [1, 2, 7]) assert.equal(stepsOf(`101d6${step.repeat(times)}`, obsidiandiceroller, options), alone + 51 * times, `${step} x ${times}`);
    }
  }
});

test('a chain of steps on many dice stops, as long as a formula may be', () => {
  for (const [notation, step] of [[obsidiandiceroller, 'k9999'], [obsidiandiceroller, 'dl0']] as const) {
    const formula = `9999d6${step.repeat(Math.floor(990 / step.length))}`;
    assert.deepEqual(ofResult(engineOf(notation).tryRoll(formula)), { code: 'tooManySteps' }, step);
    // What a person writes is far from the limit.
    assert.deepEqual(ofResult(engineOf(notation).tryRoll(`9999d6${step.repeat(20)}`)), { dice: 9999 }, step);
  }
});

test('a group costs half a step for each of its dice, and so does each step after the first and each group around it', () => {
  const inside = stepsOf('101d6', plain);
  const group = stepsOf('{101d6}', plain);
  // The group is a node too, which is read and worked out.
  assert.equal(group, inside + 2 + 51);
  assert.equal(stepsOf('{101d6}kh50', plain), group);
  assert.equal(stepsOf('{101d6}kh50kh40', plain), group + 51);
  assert.equal(stepsOf('{{101d6}}', plain), group + 2 + 51);
  assert.deepEqual(ofResult(engineOf(plain).tryRoll(`${'{'.repeat(60)}9999d6${'}'.repeat(60)}`, { detail: 'none' })), { code: 'tooManySteps' });
});

test('a modifier of the program costs half a step for each die, or for each piece of a group', () => {
  const nothing: DiceModifier = { takes: 'nothing', required: false, groups: true, average: true, apply: () => undefined };
  const options: RollOptions = { modifiers: { add: { same: nothing } } };
  for (const average of [false, true]) {
    assert.equal(stepsOf('101d6same', plain, { ...options, average }), stepsOf('101d6', plain, { average }) + 51);
    assert.equal(stepsOf('{101d6}samesame', plain, { ...options, average }), stepsOf('{101d6}', plain, { average }) + 51);
  }
});

test('the work of a formula made at random is never much more than its steps', () => {
  const source = random.seeded(2027);
  const below = (n: number): number => Math.floor(source.next() * n);
  const one = <T>(list: readonly T[]): T => list[below(list.length)];
  const many = (most: number, make: () => string): string => Array.from({ length: below(most) }, make).join('');
  const count = (): number => one([1, 20, 300]);
  const SHAPES: readonly (readonly [Notation, () => string])[] = [
    [obsidiandiceroller, () => `${count()}d${one(['6', '20', '0%', '60%', '6!', '6r'])}${many(40, () => one(['k', 'kl', 'dl', 'dh']) + below(300))}`],
    [plain, () => `${count()}d6${many(40, () => one(['kh', 'kl', 'dh', 'dl']) + below(300))}`],
    [
      plain,
      () => {
        const depth = below(40);
        return `${'{'.repeat(depth)}${count()}d6${'}'.repeat(depth)}${depth > 0 ? many(40, () => `kh${1 + below(300)}`) : ''}`;
      },
    ],
  ];
  let rolled = 0;
  for (let i = 0; i < 400; i++) {
    const [notation, shape] = SHAPES[i % SHAPES.length];
    const formula = Array.from({ length: 1 + below(3) }, shape).join('+');
    const options: RollOptions = { average: i % 4 === 0, detail: 'none' };
    const engine = createEngine({ notation, random: random.seeded(i) });
    const items = itemsOf(() => {
      if (engine.tryRoll(formula, options).ok) rolled++;
    });
    // The work that does not grow with the dice, such as reading the text, is in the 2 000.
    assert.ok(items < 2_000 + 60 * evalCounts.steps, `${formula}: ${items} items in ${evalCounts.steps} steps`);
  }
  assert.ok(rolled > 300, `${rolled} formulas rolled`);
});
