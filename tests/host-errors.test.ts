/**
 * What the program does wrong reaches the program. An exception of the random
 * source or of a callback (`resolve`, `table`, `pick`, `symbolName`) comes out
 * of `roll` as it is, through functions and modifiers, with or without a `try`
 * in them (S14); a callback that returns the wrong shape throws a `TypeError`
 * that names it (S15).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { message, random, tryRoll, tryRollAsync } from './all.ts';
import type { DiceModifier, FunctionArg, RollFunction, RollOptions, TableSource } from './all.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { DiceError } from '../src/errors.ts';
import { fns, mods } from './helpers.ts';

const modifier = (apply: DiceModifier['apply']): DiceModifier => ({ takes: 'nothing', required: false, groups: true, average: false, apply });

/** A function that rolls its argument twice and gives 0 when that throws: a `try` around the draw. */
const safe: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate: (args: FunctionArg[]) => {
    try {
      args[0].roll();
      args[0].roll();
    } catch {
      return 0;
    }
    return 1;
  },
};
const functions = fns([...BUILT_IN, ['safe', safe]]);

const modifiers = mods([
  // A reroll inside a try.
  [
    'rt',
    modifier((dice) => {
      for (const piece of dice.kept) {
        try {
          dice.reroll(piece);
        } catch {
          // Swallowed on purpose: the roll must still stop.
        }
      }
    }),
  ],
  // A reroll without a try.
  ['rn', modifier((dice) => dice.kept.forEach((piece) => dice.reroll(piece)))],
]);

/** A table whose pick draws twice and swallows the exception of the second draw. */
const catchingTable: NonNullable<RollOptions['table']> = () =>
  ({
    pick: (draw: () => number) => {
      try {
        draw();
        draw();
      } catch {
        // Swallowed on purpose.
      }
      return { text: 'x' };
    },
  }) as TableSource;

const RAN_OUT = { message: 'The sequence ran out after 1 numbers.' };
const request = (extra: Partial<RollOptions> = {}): RollOptions => ({ notation: 'plain', functions, modifiers, ...extra });
const one = (): ReturnType<typeof random.sequence> => random.sequence([0.5]);

test('an exhausted sequence reaches the caller through every function and modifier', () => {
  const formulas: [string, Partial<RollOptions>][] = [
    ['1d6+1d6', {}],
    ['repeat(2, 1d6)', {}],
    ['safe(1d6)', {}],
    ['1d6rt', {}],
    ['1d6rn', {}],
    ['[[T]]', { table: catchingTable }],
  ];
  for (const [formula, extra] of formulas) {
    assert.throws(() => tryRoll(formula, request({ random: one(), ...extra })), RAN_OUT, formula);
  }
});

test('a source that throws gives the same exception, whatever draws', () => {
  const boom = new Error('the source broke');
  const faulty = (): number => {
    throw boom;
  };
  for (const formula of ['1d6', 'repeat(2, 1d6)', 'safe(1d6)', '1d6rt', '1d6rn', '2g1y']) {
    const notation = formula === '2g1y' ? 'signs' : 'plain';
    assert.throws(() => tryRoll(formula, request({ notation, random: faulty })), (e: unknown) => e === boom, formula);
  }
});

test('a bad random number in a modifier without a try is a RangeError, and not functionFailed', () => {
  // The first draw is the die; the second one is the reroll of the modifier, and it is out of range.
  const values = [0.5, 2];
  const bad = (): number => values.shift() ?? 0.5;
  assert.throws(() => tryRoll('1d6rn', request({ random: bad })), (e: unknown) => e instanceof RangeError && /returned 2/.test(e.message));
});

test('resolve, table and pick that throw give the same error on top and inside repeat', () => {
  const boom = new Error('a callback broke');
  const throwing = (): never => {
    throw boom;
  };
  const cases: [string, Partial<RollOptions>][] = [
    ['resolve', { resolve: throwing }],
    ['table', { table: throwing }],
    ['pick', { table: () => ({ pick: throwing }) }],
  ];
  for (const [name, extra] of cases) {
    const inner = name === 'resolve' ? 'power+1' : '[[Items]]';
    for (const formula of [inner, `repeat(2, ${inner})`, `safe(${inner})`]) {
      assert.throws(() => tryRoll(formula, request({ random: random.seeded(1), ...extra })), (e: unknown) => e === boom, `${name}: ${formula}`);
    }
  }
});

test('symbolName that throws gives the same error on top of a signs formula', () => {
  const boom = new Error('a name broke');
  assert.throws(
    () =>
      tryRoll('2g1y', {
        notation: 'signs',
        random: random.seeded(1),
        symbolName: () => {
          throw boom;
        },
      }),
    (e: unknown) => e === boom,
  );
});

test('a DiceError of the program is thrown, and is never a failure of the formula (Safeguard S14)', async () => {
  const failing = new DiceError(message('divZero'));
  const resolve = (): never => {
    throw failing;
  };
  for (const formula of ['power+1', 'repeat(2, power+1)']) {
    assert.throws(() => tryRoll(formula, request({ random: random.seeded(1), resolve })), (e) => e === failing, formula);
    // A loader that rejects later, and one that throws at once.
    for (const loader of [() => Promise.reject(failing), resolve]) {
      await assert.rejects(tryRollAsync(formula, request({ random: random.seeded(1), resolve: loader as never })), (e) => e === failing, formula);
    }
  }
  const thrower = resolve;
  assert.throws(() => tryRoll('1d6', { notation: 'plain', random: thrower }), (e) => e === failing);
  assert.throws(() => tryRoll('[[T]]', { notation: 'plain', table: thrower }), (e) => e === failing);
  assert.throws(() => tryRoll('[[T]]', { notation: 'plain', table: () => ({ pick: thrower }) }), (e) => e === failing);
  assert.throws(() => tryRoll('2g1y', { notation: 'signs', random: random.sequence([0.3, 0.3, 0.3]), symbolName: thrower }), (e) => e === failing);
  assert.throws(() => tryRoll('1d6', { notation: 'plain', rollDice: thrower }), (e) => e === failing);
  // An abort with a DiceError as its reason, before and while it waits.
  const before = new AbortController();
  before.abort(failing);
  await assert.rejects(tryRollAsync('1d6', { notation: 'plain', signal: before.signal }), (e) => e === failing);
  const during = new AbortController();
  const waiting = tryRollAsync('power', { notation: 'plain', signal: during.signal, resolve: () => new Promise(() => undefined) });
  during.abort(failing);
  await assert.rejects(waiting, (e) => e === failing);
  // The failure that the program gives on purpose, and the ones of the engine, are failures as before.
  assert.equal(tryRoll('power', { notation: 'plain', resolve: () => ({ error: 'no' }) }).ok, false);
  assert.equal(tryRoll('9999d6+9999d6', { notation: 'plain', rollDice: (dice) => dice.map(() => 1) }).ok, false);
});

test('a table cell that fails in a callback is not wrapped as a cell error', () => {
  const boom = new Error('a callback broke in a cell');
  const table: RollOptions['table'] = () => ({ pick: () => ({ text: 'power', formula: { formula: 'power+1', notation: 'plain' } }) });
  assert.throws(
    () =>
      tryRoll('[[Items]]', {
        notation: 'plain',
        random: random.seeded(1),
        table,
        resolve: () => {
          throw boom;
        },
      }),
    (e: unknown) => e === boom,
  );
});

test('a DiceError of a callback inside a table cell is thrown as it is', () => {
  const failing = new DiceError(message('divZero'));
  const options: RollOptions = {
    notation: 'plain',
    random: random.seeded(1),
    table: () => ({ pick: () => ({ text: 'power', formula: { formula: 'power+1', notation: 'plain' } }) }),
    resolve: () => {
      throw failing;
    },
  };
  assert.throws(() => tryRoll('[[Items]]', options), (e) => e === failing);
});

// Safeguard S15: the shape of what a callback returns

test('a callback that returns the wrong shape throws a TypeError that names it', () => {
  const wrong: [string, Partial<RollOptions>, RegExp][] = [
    ['power', { resolve: (() => ({ notation: 'plain' })) as never }, /^resolve returned \{"notation":"plain"\} for "power"; it must return a number, \{ formula, notation \}, \{ error \} or undefined\.$/],
    ['power', { resolve: (() => '1d6') as never }, /^resolve returned "1d6" for "power"/],
    ['power', { resolve: () => ({ formula: '1d6', notation: 'x' }) }, /^resolve, for "power": There is no notation with the name "x" here; there is "plain", "obsidiandiceroller", "rpgdiceroller", "signs", "basic"\. Import it/],
    ['[[Items]]', { table: (() => 5) as never }, /^table returned 5 for "Items"/],
    ['[[Items]]', { table: (() => 'Items') as never }, /^table returned "Items" for "Items"/],
    ['[[Items]]', { table: () => ({ pick: () => 7 }) as never }, /^pick returned 7 for "Items"/],
    ['[[Items]]', { table: () => ({ pick: () => ({ text: 5 }) }) as never }, /^pick returned \{"text":5\} for "Items"/],
    ['[[Items]]', { table: () => ({ pick: () => 'a cell' }) as never }, /^pick returned "a cell"/],
    // The name of a notation before D65.
    ['power', { resolve: (() => ({ formula: '1d6', notation: 'diceroller' })) as never }, /^resolve, for "power": There is no notation with the name "diceroller"/],
    ['[[Items]]', { table: () => ({ pick: () => ({ text: '1d6', formula: { formula: '1d6', notation: 'diceroller' } }) }) as never }, /^pick, for "Items": There is no notation with the name "diceroller"/],
  ];
  for (const [formula, extra, text] of wrong) {
    for (const wrapped of [formula, `repeat(2, ${formula})`]) {
      assert.throws(() => tryRoll(wrapped, request({ random: random.seeded(1), ...extra })), (e: unknown) => e instanceof TypeError && text.test(e.message), `${wrapped}: ${text}`);
    }
  }
  assert.throws(
    () => tryRoll('2g1y', { notation: 'signs', random: random.seeded(1), symbolName: (() => 5) as never }),
    (e: unknown) => e instanceof TypeError && /^symbolName returned 5 for "/.test(e.message),
  );
});

test('with a Map, as in the guide, a name of every object of JavaScript is only a name that is not known', () => {
  const saved = new Map([['dex', 2]]);
  const resolve = (name: string): number | undefined => saved.get(name);
  for (const name of [...Object.getOwnPropertyNames(Object.prototype), 'prototype']) {
    const result = tryRoll(`dex+${name}`, request({ resolve }));
    assert.ok(!result.ok && result.error.code === 'unknownName', name);
  }
});

test('what a callback returned is shown short, and also when it cannot be written as JSON', () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  for (const [given, text] of [
    [circular, /^pick returned \[object Object\] for "Items"/],
    ['x'.repeat(100), /^pick returned "x{56}\.\.\. for "Items"/],
    [undefined, /^pick returned undefined for "Items"/],
  ] as const) {
    assert.throws(
      () => tryRoll('[[Items]]', request({ random: random.seeded(1), table: () => ({ pick: () => given }) as never })),
      (e: unknown) => e instanceof TypeError && text.test(e.message),
    );
  }
});

test('the shapes that worked before still work', () => {
  const ok = tryRoll('[[Items]]', request({ random: random.seeded(1), table: () => ({ pick: () => ({ text: '3' }) }) }));
  assert.ok(ok.ok);
  const error = tryRoll('[[Items]]', request({ random: random.seeded(1), table: () => ({ error: 'broken table' }) }));
  assert.ok('error' in error);
  const cellError = tryRoll('[[Items]]', request({ random: random.seeded(1), table: () => ({ pick: () => ({ error: 'broken cell' }) }) }));
  assert.ok('error' in cellError);
  const named = tryRoll('2g1y', { notation: 'signs', random: random.seeded(1), symbolName: (symbol) => symbol.toUpperCase() });
  assert.ok(named.ok);
  for (const given of [{ error: 'bad' }, { formula: '1d6', notation: 'obsidiandiceroller' as const }, 3, undefined]) {
    assert.doesNotThrow(() => tryRoll('power', request({ random: random.seeded(1), resolve: () => given })));
  }
  const forty = tryRoll('power', request({ resolve: () => 42 }));
  assert.deepEqual(forty.ok && forty.value, { kind: 'number', value: 42 });
});
