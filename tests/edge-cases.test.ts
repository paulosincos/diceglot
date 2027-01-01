/**
 * Small rules that no other test noticed when they were broken on purpose, one
 * at a time (a `<` in place of a `<=`, a sign, a missing check).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILT_IN } from '../src/functions/registry.ts';
import { tryRoll } from './all.ts';
import type { DiceModifier, FunctionContext, FunctionResult, Outcome, RollOptions } from './all.ts';
import { faces, fns, mods, script } from './helpers.ts';

function rolled(formula: string, request: Partial<RollOptions> = {}): Outcome {
  const result = tryRoll(formula, { notation: 'plain', ...request });
  if ('error' in result) throw new Error(`${formula}: ${result.error.text}`);
  return result;
}

function failed(formula: string, request: Partial<RollOptions> = {}): string {
  const result = tryRoll(formula, { notation: 'plain', ...request });
  return 'error' in result ? result.error.code : 'no error';
}

/** The functions of the package and `f()`, which does what is given. */
const f = (evaluate: (ctx: FunctionContext) => number | FunctionResult): Partial<RollOptions> => ({
  functions: fns([...BUILT_IN, ['f', { args: { min: 0, max: 0 }, evaluate: (_args, ctx) => evaluate(ctx) }]]),
});

test('a function may roll a die of one face', () => {
  assert.deepEqual(rolled('f()', f((ctx) => ctx.rollDie(1))).value, { kind: 'number', value: 1 });
});

test('a result that is null is an invalid result, not a function that broke', () => {
  assert.equal(failed('f()', f(() => ({ items: [null] }) as unknown as FunctionResult)), 'functionResult');
});

test('a group of one expression keeps the highlight a function gave', () => {
  const marked = f(() => ({ items: [{ value: { kind: 'number', value: 3 }, dice: [], highlight: 'max' }] }));
  const outcome = rolled('{f()+1d6}kh1', { ...marked, random: script(faces(6, 3)) });
  assert.deepEqual(outcome.value, { kind: 'number', value: 6 });
  assert.equal(outcome.highlight, 'max');
});

test('a sign keeps a count of successes a single value, and dice with a sign are not parts', () => {
  assert.deepEqual(rolled('each(-{2d6}>3)', { random: script(faces(6, 5), faces(6, 1)) }).value, { kind: 'number', value: -1 });
  assert.equal(failed('each(-2d6)'), 'notParts');
});

test('no notation gives -0, in any operation that could', () => {
  for (const notation of ['obsidiandiceroller', 'rpgdiceroller', 'plain']) {
    // The Dice Roller notation has no functions.
    const functions = notation === 'obsidiandiceroller' ? [] : ['round(0-0.2)', 'ceil(0-0.5)'];
    for (const formula of ['(0-1)*0', '0*(0-1)', '0/(0-1)', '(0-1d6)*0', ...functions]) {
      const { value } = rolled(formula, { notation, random: () => 0 });
      assert.ok(value.kind === 'number' && Object.is(value.value, 0), `${notation}: ${formula}`);
    }
  }
});

test('the Dice Roller notation shows a saved formula without the spaces around it', () => {
  const resolve: RollOptions['resolve'] = () => ({ formula: '  1d6+1  ', notation: 'obsidiandiceroller' });
  assert.equal(rolled('a*2', { notation: 'obsidiandiceroller', resolve, random: script(faces(6, 3)) }).breakdown, '([3]+1)*2');
});

test('of two external modifiers, the longest name is read, whatever the order they came in', () => {
  const used: string[] = [];
  const named = (name: string): [string, DiceModifier] => [
    name,
    { takes: 'nothing', required: false, groups: false, average: false, apply: () => void used.push(name) },
  ];
  for (const names of [['to', 'top'], ['top', 'to']]) {
    used.length = 0;
    rolled('2d6topkh1', { modifiers: mods(names.map(named)) });
    assert.deepEqual(used, ['top']);
  }
});

test('the column of a table goes up to the largest number of a formula', () => {
  const table: RollOptions['table'] = () => ({ pick: (random, column) => (random(), { text: `column ${column}` }) });
  assert.deepEqual(rolled('[[A|1000000000]]', { table }).value, { kind: 'text', text: 'column 1000000000' });
  assert.equal(failed('[[A|1000000001]]', { table }), 'tableShape');
});

// Saved formulas used in one roll

/** `n0` is six times `n1`, and so on down to `n8`, which is the number 1: 6^8 uses if nothing stops it. */
const fanOut = (notation: 'plain' | 'obsidiandiceroller'): NonNullable<RollOptions['resolve']> => (name) => {
  const k = Number(/^n(\d+)$/.exec(name)?.[1]);
  if (Number.isNaN(k)) return undefined;
  return k >= 8 ? 1 : { formula: Array(6).fill(`n${k + 1}`).join('+'), notation };
};

test('a saved formula that fans out is stopped by the limit of saved formulas', () => {
  // In Dice Roller notation the names are not dice, so only the limit of names stops it.
  assert.equal(failed('n0', { notation: 'obsidiandiceroller', resolve: fanOut('obsidiandiceroller') }), 'tooManyNames');
  // In the plain notation a name is also a die, but the names pass 1,000 long before the dice pass 10,000.
  assert.equal(failed('n0', { resolve: fanOut('plain') }), 'tooManyNames');
});

/** `a` is 1, `b` is 19 uses of `a`. A formula of 50 uses of `b` uses 50 + 50 * 19 = 1,000 saved formulas. */
const chain: NonNullable<RollOptions['resolve']> = (name) => {
  if (name === 'a') return { formula: '1', notation: 'obsidiandiceroller' };
  if (name === 'b') return { formula: Array(19).fill('a').join('+'), notation: 'obsidiandiceroller' };
  return undefined;
};

test('a roll may use 1,000 saved formulas, and not 1,001', () => {
  const fifty = Array(50).fill('b').join('+');
  const request = { notation: 'obsidiandiceroller' as const, resolve: chain };
  const ok = tryRoll(fifty, request);
  assert.ok(!('error' in ok));
  assert.deepEqual(ok.value, { kind: 'number', value: 950 });
  assert.equal(failed(`${fifty}+a`, request), 'tooManyNames');
});

test('a table cell that is a formula counts as a saved formula', () => {
  // A cell of `T` is ten links to `U`, and a cell of `U` is 1: a link to `T` rolls 11 cells.
  const table: RollOptions['table'] = (target) => ({
    pick: () => (target === 'T' ? { text: 'x', formula: { formula: Array(10).fill('[[U]]').join('+'), notation: 'plain' } } : { text: '1', formula: { formula: '1', notation: 'plain' } }),
  });
  const links = (name: string, n: number): string => Array(n).fill(`[[${name}]]`).join('+');
  // 90 cells of `T` and 10 of `U` are exactly 1,000 cells.
  assert.ok(!('error' in tryRoll(`${links('T', 90)}+${links('U', 10)}`, { notation: 'plain', table })));
  assert.equal(failed(`${links('T', 90)}+${links('U', 11)}`, { table }), 'tooManyNames');
});

// A random source outside 0 up to 1

test('a random number outside 0 up to 1 throws a RangeError, whatever draws it', () => {
  const drawing = f((ctx) => ctx.rollDie(6));
  for (const bad of [1, 1.5, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const random = () => bad;
    assert.throws(() => tryRoll('1d6', { notation: 'plain', random }), RangeError);
    assert.throws(() => tryRoll('d[1,2,3]', { notation: 'obsidiandiceroller', random }), RangeError);
    assert.throws(() => tryRoll('2g', { notation: 'signs', random }), RangeError);
    assert.throws(() => tryRoll('f()', { notation: 'plain', random, ...drawing }), RangeError);
  }
  assert.throws(() => tryRoll('1d6', { notation: 'plain', random: (() => 'a') as unknown as () => number }), RangeError);
});

test('a table that catches the RangeError of a bad random number does not hide it', () => {
  const table = () => ({
    pick: (random: () => number) => {
      try {
        random();
      } catch {
        // The program swallows it and gives a row anyway.
      }
      return { text: '5' };
    },
  });
  assert.throws(() => tryRoll('[[T]]', { notation: 'plain', random: () => 1, table }), RangeError);
});

test('the largest and the smallest random numbers are still faces', () => {
  assert.deepEqual(rolled('1d6', { random: () => 0 }).value, { kind: 'number', value: 1 });
  assert.deepEqual(rolled('1d6', { random: () => 0.999999 }).value, { kind: 'number', value: 6 });
  assert.deepEqual(rolled('d[1,2,3]', { notation: 'obsidiandiceroller', random: () => 0.999999 }).value, { kind: 'number', value: 3 });
});
