/** `ctx.resolve`: a function asks what a name is (D85). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, DiceError, message, random } from '../src/index.ts';
import type { DiceMessage, FunctionContext, Resolved, RollFunction, RollOptions } from '../src/index.ts';
import { faces, script } from './helpers.ts';
import { plain } from './plain.ts';

const NAMES: Record<string, Resolved> = { level: 3, attack: { formula: '1d20+level', notation: 'plain' }, wrong: { error: 'No access.' } };
const resolve = (name: string): Resolved | undefined => NAMES[name];

/** A function with no arguments that gives a number. */
const asking = (evaluate: (ctx: FunctionContext) => number): RollFunction => ({ args: { min: 0, max: null }, evaluate: (_, ctx) => evaluate(ctx) });

/** An engine with this function, named `own`. */
const engineOf = (own: RollFunction) => createEngine({ notation: plain, functions: { add: { own } } });
/** Rolls `own(1)` with this function. */
const rollOwn = (own: RollFunction, options: RollOptions = {}) => engineOf(own).roll('own(1)', { resolve, ...options });

test('a function asks what a name is, and nothing is rolled', () => {
  const seen: unknown[] = [];
  const outcome = rollOwn(asking((ctx) => {
    seen.push(ctx.resolve('level'), ctx.resolve('attack'), ctx.resolve('wrong'), ctx.resolve('nobody'));
    return 1;
  }), { random: script([]) });
  assert.deepEqual(seen, [3, NAMES.attack, NAMES.wrong, undefined]);
  assert.equal(outcome.total, 1);
  assert.deepEqual(outcome.dice, []);
  rollOwn(asking((ctx) => (assert.equal(ctx.resolve('level'), undefined), 1)), { resolve: undefined });
});

test('rollAsync waits for the name, also when the function catches the error (Safeguard S49)', async () => {
  const asked: string[] = [];
  const later = (name: string) => (asked.push(name), Promise.resolve(resolve(name)));
  const own = asking((ctx) => ctx.throwDice([6])[0].value * (ctx.resolve('level') as number) * (ctx.resolve('level') as number));
  assert.equal((await engineOf(own).rollAsync('own(1)', { resolve: later, random: script(faces(6, 2)) })).total, 18);
  assert.deepEqual(asked, ['level']);
  const safe = asking((ctx) => {
    try {
      return ctx.resolve('level') as number;
    } catch {
      return 0;
    }
  });
  assert.equal((await engineOf(safe).rollAsync('own(1)', { resolve: later })).total, 3);
  assert.throws(() => rollOwn(safe, { resolve: later }), /resolve returned a Promise; use rollAsync/);
});

test('the error of resolve, and a wrong shape, reach the caller even through a function (Safeguard S14 and Safeguard S15)', () => {
  const safe = asking((ctx) => {
    try {
      ctx.resolve('x');
    } catch {
      // The roll fails anyway.
    }
    return 0;
  });
  const boom = new Error('boom');
  assert.throws(() => rollOwn(safe, { resolve: () => { throw boom; } }), (e) => e === boom);
  assert.throws(() => rollOwn(safe, { resolve: (() => '1d6') as never }), /resolve returned "1d6" for "x"/);
  assert.throws(() => rollOwn(safe, { resolve: () => ({ formula: '1', notation: 'nothere' }) }), TypeError);
  assert.throws(() => rollOwn(asking((ctx) => ctx.resolve('x') as number), { resolve: () => Infinity }), (e) => e instanceof DiceError && e.code === 'notFinite');
});

test('each question is a step of work (Safeguard S19)', () => {
  const own = asking((ctx) => {
    for (;;) ctx.resolve('level');
  });
  assert.throws(() => rollOwn(own), (e) => e instanceof DiceError && e.code === 'tooManySteps');
});

test('the trace of the call has each name once, and nothing when no name was asked for', () => {
  const own = asking((ctx) => {
    for (const name of ['attack', 'level', 'attack', 'nobody']) ctx.resolve(name);
    return 1;
  });
  const { trace, texts } = rollOwn(own, { detail: 'full' });
  assert.ok(trace?.kind === 'call');
  assert.deepEqual(trace.names, [{ name: 'attack', value: null, formula: 0 }, { name: 'level', value: 3, formula: null }, { name: 'nobody', value: null, formula: null }]);
  assert.deepEqual(texts, ['1d20+level']);
  assert.ok(!('names' in (rollOwn(asking(() => 1), { detail: 'full' }).trace as object)));
  assert.deepEqual(rollOwn(own, { detail: 'dice' }).texts, []);
});

test('an edit keeps the dice while the name is the same, and rolls them when it changed (Safeguard S66)', () => {
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      const found = ctx.resolve('x');
      const dice = ctx.throwDice([typeof found === 'number' ? found : found === undefined ? 4 : 8]);
      return { items: [{ value: { kind: 'number', value: dice[0].value }, dice }] };
    },
  };
  const formula = (text: string): Resolved => ({ formula: text, notation: 'plain' });
  for (const [before, after, same] of [
    [6, 6, true], [6, 20, false], [6, formula('1'), false], [formula('1'), formula('1'), true], [formula('1'), formula('2'), false], [undefined, undefined, true], [undefined, 6, false], [6, undefined, false],
  ] as const) {
    const parts = engineOf(own).edit(rollOwn(own, { resolve: () => before, random: script([0.9]) }));
    const again = engineOf(own).roll(parts, { resolve: () => after, random: script(same ? [] : [0]) });
    const what = JSON.stringify([before, after]);
    assert.equal(again.dice[0].reused, same, what);
    if (!same) assert.equal(again.total, 1, what);
  }
});

test('an edit keeps the dice of a function when a number that it asked for changed, while they are of the same type (Safeguard S66)', () => {
  // It throws two d6 and a number of others, and adds `x`.
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      const x = ctx.resolve('x') as number;
      const dice = ctx.throwDice([6, 6, ...Array.from({ length: x - 1 }, () => 6)]);
      return { items: [{ value: { kind: 'number', value: x + dice.reduce((sum, die) => sum + die.value, 0) }, dice }] };
    },
  };
  const parts = engineOf(own).edit(rollOwn(own, { resolve: () => 1, random: script(faces(6, 5, 2)) }));
  const more = engineOf(own).roll(parts, { resolve: () => 2, random: script(faces(6, 4)) });
  assert.equal(more.total, 2 + 5 + 2 + 4);
  assert.deepEqual(more.dice.map((die) => [die.value, die.reused, die.thrownIds]), [[5, true, [0]], [2, true, [1]], [4, false, [2]]]);
  const asked: number[] = [];
  const outside = engineOf(own).roll(parts, { resolve: () => 2, rollDice: (dice) => (asked.push(...dice.map((die) => die.sides)), dice.map(() => 4)) });
  assert.deepEqual([outside.total, asked], [13, [6]]);
});

test('a function reads a saved formula by itself, and two seeds that are the same give the same', () => {
  const own: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([, ], ctx) => Number((ctx.resolve('attack') as { formula: string }).formula.length) + ctx.rollDie(20) };
  assert.equal(rollOwn(own, { random: random.seeded(4) }).total, rollOwn(own, { random: random.seeded(4) }).total);
});

test('a message with the code of another package reaches the program as it is (D86)', () => {
  // The types of the codes of a package are in the guide of the notations, which the tests check.
  const detail = { code: 'pool/tooFew', vars: { min: 2 }, text: 'A pool has at least 2 dice.' } as unknown as DiceMessage;
  const result = createEngine({ notation: { name: 'pool', read: () => { throw new DiceError(detail); } } }).tryRoll('1 of 6');
  assert.ok(!result.ok);
  assert.deepEqual(result.error, detail);
  assert.throws(() => message('pool/tooFew' as 'divZero'), /message: the package has no text for the code "pool\/tooFew"/);
  assert.throws(() => message('toString' as 'divZero'), TypeError);
});
