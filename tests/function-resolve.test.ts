/** `ctx.resolve`: a function asks what a name is (D85). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { evalCounts } from '../src/evaluator/index.ts';
import { createEngine, DiceError, message, random } from '../src/index.ts';
import type { DiceMessage, FunctionContext, Outcome, Resolved, RollFunction, RollOptions } from '../src/index.ts';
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

test('a DiceError that resolve throws leaves tryRoll, and { error } is what makes the formula fail (Safeguard S14, D98)', async () => {
  const mistake = new DiceError(message('divZero'));
  const wrong = { resolve: () => { throw mistake; } };
  const own = engineOf(asking((ctx) => {
    const found = ctx.resolve('x');
    return typeof found === 'object' && 'error' in found ? ctx.fail(found.error) : 0;
  }));
  assert.throws(() => own.tryRoll('own(1)', wrong), (e) => e === mistake);
  await assert.rejects(own.tryRollAsync('own(1)', { resolve: () => Promise.reject(mistake) }), (e) => e === mistake);
  const result = own.tryRoll('own(1)', { resolve: () => NAMES.wrong });
  assert.ok(!result.ok);
  assert.equal(result.error.text, 'No access.');
});

test('each question is a step of work (Safeguard S19)', () => {
  const own = asking((ctx) => {
    for (;;) ctx.resolve('level');
  });
  assert.throws(() => rollOwn(own), (e) => e instanceof DiceError && e.code === 'tooManySteps');
  const ten = asking((ctx) => {
    for (let i = 0; i < 10; i++) ctx.resolve('level');
    return 1;
  });
  const steps = (one: RollFunction): number => (rollOwn(one), evalCounts.steps);
  assert.equal(steps(ten), steps(asking(() => 1)) + 10);
});

test('a saved formula over the limit of length is not for a function either (Safeguard S5)', () => {
  const own = asking((ctx) => (ctx.resolve('x') as { formula: string }).formula.length);
  const long = (length: number): RollOptions => ({ resolve: () => ({ formula: '1'.repeat(length), notation: 'plain' }) });
  assert.equal(rollOwn(own, long(1000)).total, 1000);
  const result = engineOf(own).tryRoll('own(1)', long(1001));
  assert.ok(!result.ok);
  assert.deepEqual(result.error, message('savedFormula', { name: 'x', message: message('tooLong', { max: 1000 }) }));
});

test('each name of the trace is a node of its limit, and the call is left out when they do not fit (Safeguard S28)', () => {
  const own = asking((ctx) => {
    for (let i = 0; i < 20; i++) ctx.resolve(`name${i % 10}`);
    return 7;
  });
  const roll = (traceNodes: number) => rollOwn(own, { resolve: () => 1, limits: { traceNodes } });
  // The call and its ten names. Its argument is not rolled.
  const fits = roll(11);
  assert.ok(fits.trace?.kind === 'call');
  assert.equal(fits.trace.names?.length, 10);
  assert.equal(evalCounts.traceNodes, 11);
  const cut = roll(10);
  assert.deepEqual([cut.total, cut.trace], [7, { kind: 'omitted', count: 1 }]);
  assert.throws(() => engineOf(own).edit(cut), /its trace left nodes out/);
});

test('edit refuses a result whose names do not have the shape of the ones of a roll', () => {
  const own = asking((ctx) => ctx.resolve('level') as number);
  const outcome = rollOwn(own);
  const good = { name: 'level', value: 3, formula: null, error: null };
  const withNames = (names: unknown): Outcome => ({ ...outcome, trace: { ...outcome.trace, names } as never });
  assert.equal(engineOf(own).edit(withNames([good])).length, 1);
  for (const names of [5, [null], [{ ...good, name: 1 }], [{ ...good, value: 'x' }], [{ ...good, formula: 0 }], [{ ...good, formula: { text: 0, notation: 'plain' } }], [{ ...good, error: 1 }]]) {
    assert.throws(() => engineOf(own).edit(withNames(names)), /edit takes the result of a roll/, JSON.stringify(names));
  }
});

test('the trace of the call has each name once, and nothing when no name was asked for', () => {
  const own = asking((ctx) => {
    for (const name of ['attack', 'level', 'attack', 'nobody']) ctx.resolve(name);
    return 1;
  });
  const { trace, texts } = rollOwn(own, { detail: 'full' });
  assert.ok(trace?.kind === 'call');
  assert.deepEqual(trace.names, [{ name: 'attack', value: null, formula: { text: 0, notation: 'plain' }, error: null }, { name: 'level', value: 3, formula: null, error: null }, { name: 'nobody', value: null, formula: null, error: null }]);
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
  const error = (text: string): Resolved => ({ error: text });
  for (const [before, after, same] of [
    [6, 6, true], [6, 20, false], [6, formula('1'), false], [formula('1'), formula('1'), true], [formula('1'), formula('2'), false], [undefined, undefined, true], [undefined, 6, false], [6, undefined, false],
    [undefined, error('a'), false], [error('a'), undefined, false], [error('a'), error('a'), true], [error('a'), 6, false],
  ] as const) {
    const parts = engineOf(own).edit(rollOwn(own, { resolve: () => before, random: script([0.9]) }));
    const again = engineOf(own).roll(parts, { resolve: () => after, random: script(same ? [] : [0]) });
    const what = JSON.stringify([before, after]);
    assert.equal(again.dice[0].reused, same, what);
    if (!same) assert.equal(again.total, 1, what);
  }
});

test('an edit sees that a name changed when the function caught the error that it gives (Safeguard S66)', () => {
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      let sides = 12;
      try {
        sides = ctx.resolve('x') as number;
      } catch {
        // The name cannot be used, so the die is another one.
      }
      const dice = ctx.throwDice([sides]);
      return { items: [{ value: { kind: 'number', value: dice[0].value }, dice }] };
    },
  };
  const parts = engineOf(own).edit(rollOwn(own, { resolve: () => 6, random: script(faces(6, 6)) }));
  for (const after of [Infinity, NaN, { formula: '1'.repeat(1001), notation: 'plain' }]) {
    const again = engineOf(own).roll(parts, { resolve: () => after, random: script(faces(12, 1)) });
    assert.deepEqual(again.dice.map((die) => [die.max, die.value, die.reused]), [[12, 1, false]]);
    // With the same error in the two rolls nothing changed, and then the name is a number: the die is another one.
    const caught = JSON.parse(JSON.stringify(engineOf(own).edit(rollOwn(own, { resolve: () => after, random: script(faces(12, 9)) })))) as typeof parts;
    assert.deepEqual(engineOf(own).roll(caught, { resolve: () => after, random: script([]) }).dice.map((die) => [die.value, die.reused]), [[9, true]]);
    assert.deepEqual(engineOf(own).roll(caught, { resolve: () => 6, random: script(faces(6, 1)) }).dice.map((die) => [die.value, die.reused]), [[1, false]]);
  }
});

test('an edit tells apart a name that nobody knew, an empty formula, an error, and a formula of another notation (Safeguard S66, D117)', () => {
  const formula = (text: string, notation = 'plain'): Resolved => ({ formula: text, notation });
  const sidesOf = (found: Resolved | undefined): number => {
    if (found === undefined) return 4;
    if (typeof found === 'number') return found;
    return 'error' in found ? 6 : found.notation === 'plain' ? 8 : 20;
  };
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      const dice = ctx.throwDice([sidesOf(ctx.resolve('x'))]);
      return { items: [{ value: { kind: 'number', value: dice[0].value }, dice }] };
    },
  };
  const engine = createEngine({ notation: [plain, { ...plain, name: 'other' }], functions: { add: { own } } });
  const values = [undefined, formula(''), { error: '' }, { error: 'a' }, formula('{"error":"a"}'), formula('{"error":null}'), formula('1d6'), formula('1d6', 'other')];
  for (const [i, before] of values.entries()) {
    const parts = engine.edit(engine.roll('own(1)', { resolve: () => before, random: script([0.99]) }));
    for (const [k, after] of values.entries()) {
      const again = engine.roll(JSON.parse(JSON.stringify(parts)) as typeof parts, { resolve: () => after, random: script(i === k ? [] : [0]) });
      assert.equal(again.dice[0].reused, i === k, JSON.stringify([before, after]));
    }
  }
});

test('an error that is not a text is a mistake of the program when a function asks for the name (Safeguard S15)', () => {
  const own = asking((ctx) => {
    try {
      ctx.resolve('x');
    } catch {
      // The roll stops anyway.
    }
    return 1;
  });
  for (const error of [5, undefined, null, new Error('no')]) {
    assert.throws(() => rollOwn(own, { resolve: () => ({ error }) as never }), /^TypeError: resolve returned .+ for "x"; it must return a number, \{ formula, notation \}, \{ error \} with a text or undefined\.$/);
    // A name of the formula gives a failure, as it always did.
    const result = engineOf(own).tryRoll('x', { resolve: () => ({ error }) as never });
    assert.ok(!result.ok);
    assert.equal(result.error.code, 'savedFormula');
  }
});

test('the names that functions ask for have as much text in the trace as a breakdown, and then the call is left out (Safeguard S31)', () => {
  const ask = (names: readonly string[]) => asking((ctx) => (names.forEach((name) => ctx.resolve(name)), 7));
  const traceOf = (names: readonly string[], found: Resolved | undefined, text = 'own(1)') => engineOf(ask(names)).roll(text, { resolve: () => found, limits: { output: 100 } }).trace;
  const cut = { kind: 'omitted', count: 1 };
  // The name, its formula and its error count.
  assert.equal(traceOf(['a'.repeat(100)], undefined)?.kind, 'call');
  assert.deepEqual(traceOf(['a'.repeat(101)], undefined), cut);
  assert.equal(traceOf(['a'], { error: 'e'.repeat(99) })?.kind, 'call');
  assert.deepEqual(traceOf(['a'], { error: 'e'.repeat(100) }), cut);
  // A formula counts for each name that has it.
  assert.equal(traceOf(['a', 'b'], { formula: '1'.repeat(49), notation: 'plain' })?.kind, 'call');
  assert.deepEqual(traceOf(['a', 'b'], { formula: '1'.repeat(50), notation: 'plain' }), cut);
  // The limit is of the whole roll, and asking again costs nothing.
  const sum = traceOf(['a'.repeat(60), 'a'.repeat(60)], 1, 'own(1)+own(1)');
  assert.ok(sum?.kind === 'binary');
  assert.deepEqual([sum.left.kind, sum.right], ['call', cut]);
  // The roll gives the same, and only an edit needs the trace.
  const big = engineOf(ask(['a'.repeat(101)]));
  const outcome = big.roll('own(1)', { resolve: () => 1, limits: { output: 100 } });
  assert.equal(outcome.total, 7);
  assert.throws(() => big.edit(outcome), /its trace left nodes out, because the roll was too big \(see limits\.traceNodes and limits\.output\)/);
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

test('the dice of more than one type stay too when a number that a function asked for changed (Safeguard S66, D87)', () => {
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      const x = ctx.resolve('x') as number;
      const dice = ctx.throwDice([20, 6]);
      return { items: [{ value: { kind: 'number', value: x + dice[0].value + dice[1].value }, dice }] };
    },
  };
  const [part] = engineOf(own).edit(rollOwn(own, { resolve: () => 1, random: script(faces(20, 17), faces(6, 4)) }));
  const again = engineOf(own).roll([part], { resolve: () => 5, random: script([]) });
  assert.deepEqual([again.total, again.dice.map((die) => die.reused)], [26, [true, true]]);
  // A copy of the part has no dice of its own (D95).
  const twice = engineOf(own).roll([part, part], { resolve: () => 5, random: script(faces(20, 1), faces(6, 1)) });
  assert.deepEqual(twice.dice.map((die) => die.reused), [true, true, false, false]);
});

test('preview takes the number that a name was, and says that it does not know when there was none (D94)', () => {
  const own: RollFunction = {
    args: { min: 0, max: null },
    evaluate: (_, ctx) => {
      const x = ctx.resolve('x');
      const dice = ctx.throwDice(Array.from({ length: typeof x === 'number' ? x : 4 }, () => 6));
      return { items: [{ value: { kind: 'number', value: dice.length }, dice }] };
    },
  };
  const engine = engineOf(own);
  const shown = (resolve: NonNullable<RollOptions['resolve']>, text?: string) => {
    const [part] = engine.edit(engine.roll('own(1)', { resolve }));
    const [{ dice, unknown }] = engine.preview([{ ...part, text: text ?? part.text }]);
    return [dice.filter(({ state }) => state !== 'discarded').map(({ state }) => state), unknown];
  };
  assert.deepEqual(shown(() => 3), [['kept', 'kept', 'kept'], false]);
  assert.deepEqual(shown(() => 3, 'own(2)'), [['new', 'new', 'new'], false]);
  // A saved formula, or a name that nobody knew, is not a number: the dice are not known before the roll.
  assert.deepEqual(shown(() => undefined, 'own(2)'), [[], true]);
  assert.deepEqual(shown(() => ({ formula: '1', notation: 'plain' }), 'own(2)'), [[], true]);
  assert.deepEqual(engine.preview([{ op: '+', text: 'own(1)' }]), [{ op: '+', text: 'own(1)', dice: [], unknown: true }]);
  // A function that asks for nothing is as it was.
  assert.equal(engine.preview([{ op: '+', text: 'repeat(2, 1d6)' }])[0].unknown, false);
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
  // In a list of parts, only an error of the whole formula gets here with a place, and it keeps it.
  const late = { code: 'pool/noSum', vars: { pos: 3 }, text: 'A pool takes nothing beside it, at position 3.' } as unknown as DiceMessage;
  const alone = createEngine({ notation: { name: 'pool', read: (text, { build }) => {
    if (text.includes('+')) throw new DiceError(late);
    return { tree: build.number({ value: 1, start: 0, end: text.length }) };
  } } });
  const list = alone.tryRoll([{ op: '+', text: '1' }, { op: '+', text: '2' }]);
  assert.ok(!list.ok);
  assert.deepEqual(list.error, late);
  assert.throws(() => message('pool/tooFew' as 'divZero'), /message: the package has no text for the code "pool\/tooFew"/);
  assert.throws(() => message('toString' as 'divZero'), TypeError);
});
