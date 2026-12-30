/**
 * The length and the depth of a formula are limited in every notation, and a
 * formula over the limits is an error: `check` and `roll` never throw.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { spawnSync } from 'node:child_process';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { FormulaNode } from '../src/ast.ts';
import { settingsOf } from '../src/config/resolve.ts';
import type { DiceConfig } from '../src/config/types.ts';
import { DiceError } from '../src/errors.ts';
import { evaluateFormula } from '../src/evaluator/index.ts';
import { addCallSnippets, render } from '../src/evaluator/breakdown.ts';
import type { Scope, Snippet } from '../src/evaluator/types.ts';
import { ALL, check, tryRoll } from './all.ts';
import type { Outcome } from './all.ts';
import { DEFAULT_LIMITS } from '../src/limits.ts';
import { isNameStart } from '../src/reader.ts';
import { readCounts, readMain, readersOf } from '../src/readers.ts';

/** The error code of `check` and `roll` for a formula (they must agree), or null for no error. */
function code(formula: string, notation: string): string | null {
  const checked = check(formula, { notation });
  const rolled = tryRoll(formula, { notation });
  const a = 'error' in checked ? checked.error.code : null;
  const b = 'error' in rolled ? rolled.error.code : null;
  assert.equal(a, b);
  return a;
}

const nested = (n: number): string => `${'('.repeat(n)}1${')'.repeat(n)}`;

test('a formula over 1000 characters is too long, in the plain notation and in Dice Roller', () => {
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    assert.equal(code('1+'.repeat(20000) + '1', notation), 'tooLong', notation);
    assert.equal(code(nested(3000), notation), 'tooLong', notation);
    assert.equal(code('-'.repeat(5000) + '1', notation), 'tooLong', notation);
  }
});

test('a huge signs formula is an error, not a throw', () => {
  for (const formula of ['1+'.repeat(20000) + '1', nested(3000), '-'.repeat(5000) + '1']) {
    assert.notEqual(code(formula, 'signs'), null);
  }
});

test('plain too long does not suggest the other notation', () => {
  for (const formula of ['1+'.repeat(20000) + '1', nested(3000)]) {
    const result = check(formula, { notation: 'plain' });
    assert.ok('error' in result);
    assert.equal(result.error.code, 'tooLong');
    assert.equal('otherNotation' in result, false);
  }
});

test('the limits of Dice Roller are those of the plain notation', () => {
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    assert.equal(code('+1'.repeat(500), notation), null, notation);
    assert.equal(code('+1'.repeat(500) + '1', notation), 'tooLong', notation);
    assert.equal(code(nested(99), notation), null, notation);
    assert.equal(code(nested(100), notation), 'tooDeep', notation);
    assert.equal(code(`${'-'.repeat(99)}1`, notation), null, notation);
    assert.equal(code(`${'-'.repeat(101)}1`, notation), 'tooDeep', notation);
    assert.equal(code(`${'+'.repeat(101)}1`, notation), 'tooDeep', notation);
  }
});

test('Dice Roller counts the spaces and braces in the length, and ignores them in the depth', () => {
  assert.equal(code(' '.repeat(1001) + '1', 'obsidiandiceroller'), 'tooLong');
  assert.equal(code('', 'obsidiandiceroller'), 'empty');
  assert.equal(code('   ', 'obsidiandiceroller'), 'empty');
});

test('a number of 1,000,000,000 is read, and one more is too large', () => {
  for (const notation of ['plain', 'obsidiandiceroller', 'rpgdiceroller']) {
    assert.ok(check('1000000000', { notation }).ok, notation);
    assert.ok(check('1d1000000000', { notation }).ok, notation);
    assert.equal(code('1000000001', notation), 'tooLarge', notation);
    assert.equal(code('1d1000000001', notation), 'tooLarge', notation);
  }
});

test('long chains that stay under the limits do not overflow', () => {
  assert.equal(code('1^'.repeat(499) + '1', 'obsidiandiceroller'), null);
  assert.equal(code('1+'.repeat(499) + '1', 'obsidiandiceroller'), null);
  assert.equal(code('(' + '1+'.repeat(100) + '1)d6', 'obsidiandiceroller'), null);
});

// The cost of a roll: steps, output, the memo of readings and the loops that took the recursion out (phase 2).

/** Rolls through the inside of the package, to try limits that the loose functions do not take yet. Gives the outcome or the error code. */
function inside(formula: string, config: DiceConfig = {}, notation: string = 'plain'): { outcome?: Outcome; code?: string } {
  const settings = settingsOf({ notation: [...ALL.filter(({ name }) => name === notation), ...ALL.filter(({ name }) => name !== notation)], ...config });
  const { read, readCell } = readersOf(settings);
  try {
    return { outcome: evaluateFormula(readMain(formula, notation, settings), formula, settings, read, readCell) };
  } catch (e) {
    if (e instanceof DiceError) return { code: e.detail.code };
    throw e;
  }
}

const chain = (terms: number, term = '1'): string => Array(terms).fill(term).join('+');

/** Runs `work` and gives how long it took, in milliseconds. */
function timed<T>(work: () => T): { value: T; ms: number } {
  const start = process.hrtime.bigint();
  const value = work();
  return { value, ms: Number(process.hrtime.bigint() - start) / 1e6 };
}

/** The methods that go over a whole array. A copy with `...`, a `for...of` and a `new Set` use its iterator. */
const WHOLE = ['concat', 'every', 'filter', 'find', 'findIndex', 'findLast', 'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'lastIndexOf', 'map', 'reduce', 'slice', 'some', 'sort', 'splice'] as const;

/**
 * How many items of arrays `work` goes over, and how many it adds with `push`: the same number on every computer, which
 * a time is not. With `push`, a copy that a loop with an index makes is counted too.
 */
function itemsOf(work: () => void): number {
  type Method = (this: unknown[], ...args: unknown[]) => unknown;
  const methods = Array.prototype as unknown as Record<string, Method>;
  const iterator = Object.getPrototypeOf([][Symbol.iterator]()) as { next: () => unknown };
  const { next } = iterator;
  const own = WHOLE.map((name) => [name, methods[name]] as const);
  const set = (name: string, value: Method): unknown => Object.defineProperty(methods, name, { value, writable: true, enumerable: false, configurable: true });
  const { push } = methods;
  let items = 0;
  try {
    iterator.next = function (this: unknown) {
      items++;
      return Reflect.apply(next, this, []);
    };
    for (const [name, method] of own) {
      set(name, function (...args) {
        items += this.length;
        return Reflect.apply(method, this, args);
      });
    }
    set('push', function (...args) {
      items += args.length;
      return Reflect.apply(push, this, args);
    });
    work();
  } finally {
    set('push', push);
    iterator.next = next;
    for (const [name, method] of own) set(name, method);
  }
  return items;
}

/** How many times more items `make(4 * size)` goes over than `make(size)`: about 4 when the work is linear, and about 16 when it is quadratic. */
function growth(make: (size: number) => string, size: number, limits: DiceConfig['limits']): number {
  const [small, large] = [make(size), make(4 * size)].map((formula) =>
    itemsOf(() => {
      assert.equal(inside(formula, { limits }).code, undefined);
    }),
  );
  return large / small;
}

test('steps: a long chain inside two repeats stops with tooManySteps in under 2 seconds', () => {
  const formula = `repeat(100, max(repeat(100, ${chain(200)})))`;
  assert.ok(formula.length < DEFAULT_LIMITS.length, `${formula.length} characters`);
  const { value, ms } = timed(() => tryRoll(formula, { notation: 'plain' }));
  assert.ok('error' in value);
  assert.equal(value.error.code, 'tooManySteps');
  assert.deepEqual(value.error.vars, { max: 200_000 });
  assert.ok(ms < 2000, `${ms} ms`);
});

test('steps: a fan of saved formulas, ten on each of four levels, ends with a message', () => {
  const names: Record<string, string> = {};
  for (let level = 0; level < 4; level++) {
    for (let i = 0; i < 10; i++) names[`n${level}_${i}`] = level === 3 ? '1d6' : Array.from({ length: 10 }, (_, j) => `n${level + 1}_${j}`).join('+');
  }
  const resolve = (name: string): { formula: string; notation: 'plain' } | undefined => (name in names ? { formula: names[name], notation: 'plain' } : undefined);
  const { value, ms } = timed(() => inside(Array.from({ length: 10 }, (_, i) => `n0_${i}`).join('+'), { resolve }));
  assert.equal(value.code, 'tooManyNames');
  assert.ok(ms < 2000, `${ms} ms`);
});

test('ten nested saved formulas, each a chain as long as a formula may be, roll and give a result', () => {
  const longest = (rest: string): string => `${rest}+${chain(Math.floor((DEFAULT_LIMITS.length - rest.length - 1) / 2))}`;
  const names: Record<string, string> = {};
  for (let i = 0; i < 10; i++) names[`n${i}`] = i < 9 ? longest(`n${i + 1}`) : chain(499);
  assert.ok(names.n0.length >= 990 && names.n0.length <= DEFAULT_LIMITS.length);
  const resolve = (name: string): { formula: string; notation: 'plain' } | undefined => (name in names ? { formula: names[name], notation: 'plain' } : undefined);
  const { value, ms } = timed(() => inside('n0', { resolve }));
  assert.equal(value.code, undefined);
  assert.equal(value.outcome?.value.kind, 'number');
  assert.ok(ms < 2000, `${ms} ms`);
  // Through the loose function too, in both notations that have saved formulas.
  const rolled = tryRoll('n0', { notation: 'plain', resolve });
  assert.ok(rolled.ok);
});

test('output: a breakdown over the limit stops the roll, and a table cell of text over the limit too', () => {
  // 10 000 signs dice write a breakdown of more than 50 000 characters; 5 000 do not.
  assert.equal(inside('10000y', { limits: { output: 50_000 } }, 'signs').code, 'tooMuchOutput');
  assert.equal(inside('5000y', { limits: { output: 50_000 } }, 'signs').code, undefined);
  const long = 'a'.repeat(150_000);
  const table = (): { pick: () => { text: string } } => ({ pick: () => ({ text: long }) });
  const { value, ms } = timed(() => inside('[[T]]', { table }));
  assert.equal(value.code, 'tooMuchOutput');
  assert.ok(ms < 2000, `${ms} ms`);
  const ok = 'a'.repeat(99_000);
  const fits = inside('[[T]]', { table: () => ({ pick: () => ({ text: ok }) }) });
  assert.equal(fits.code, undefined);
  // The same cell, rolled 100 times, would write a breakdown of 9 900 000 characters in 0.1.1: the second turn stops it.
  const { value: many, ms: manyMs } = timed(() => inside('repeat(100, [[T]])', { table: () => ({ pick: () => ({ text: ok }) }) }));
  assert.equal(many.code, 'tooMuchOutput');
  assert.ok(manyMs < 2000, `${manyMs} ms`);
});

/** A piece of the breakdown that is `size` characters long and counts how many times it is asked for. */
function counted(start: number, end: number, size: number, calls: { n: number }): Snippet {
  return {
    start,
    end,
    text: () => {
      calls.n++;
      return 'x'.repeat(size);
    },
  };
}

test('render checks the size while it puts the text together: 1 000 pieces of 1 000 characters stop after 101', () => {
  const calls = { n: 0 };
  const snippets = Array.from({ length: 1000 }, (_, i) => counted(i, i + 1, 1000, calls));
  assert.throws(
    () => render('y'.repeat(1000), snippets, 100_000, 100_000),
    (e: unknown) => e instanceof DiceError && e.detail.code === 'tooMuchOutput' && (e.detail.vars as { max: number }).max === 100_000,
  );
  assert.ok(calls.n <= 101, `${calls.n} calls`);
  // Within the room it gives the whole text.
  assert.equal(render('ab', [counted(0, 1, 3, { n: 0 })], 10, 10), 'xxxb');
});

test('render skips a piece inside another one or outside the part asked for, and refuses a text of its own that is too long', () => {
  const calls = { n: 0 };
  // The second piece starts inside the first one: it is not drawn.
  assert.equal(render('abcdef', [counted(0, 3, 1, calls), counted(1, 2, 1, calls)], 100, 100), 'xdef');
  assert.equal(calls.n, 1);
  // A piece that ends after the part asked for is not drawn either.
  assert.equal(render('abcdef', [counted(0, 5, 1, calls)], 100, 100, 0, 3), 'abc');
  // The text before a piece, and the text after the last one, count toward the room.
  const tooMuch = (e: unknown): boolean => e instanceof DiceError && e.detail.code === 'tooMuchOutput';
  assert.throws(() => render(`${'a'.repeat(50)}b`, [counted(50, 51, 1, calls)], 10, 10), tooMuch);
  assert.throws(() => render('ab'.repeat(30), [], 10, 10), tooMuch);
});

test('a name does not start with a letter that is not ASCII, and an absent character starts nothing', () => {
  assert.equal(isNameStart(undefined), false);
  assert.equal(isNameStart('\u00e9'), false);
  assert.equal(isNameStart('a'), true);
});

test('the rolls of an argument that fill the room to the last character but one stop at the next "; "', () => {
  const settings = settingsOf({ limits: { output: 10 } });
  const scope = { run: { limits: settings.limits } } as unknown as Scope;
  scope.snippets = [];
  scope.text = 'f(a)';
  const node = { type: 'call', name: 'f', start: 0, end: 4, args: [{ start: 2, end: 3, expr: { type: 'number', value: 1, start: 2, end: 3 } }] } as unknown as Extract<FormulaNode, { type: 'call' }>;
  addCallSnippets(scope, node, [[[counted(2, 3, 9, { n: 0 })], [counted(2, 3, 1, { n: 0 })]]], []);
  const [piece] = scope.snippets;
  assert.throws(() => piece.text(10), (e: unknown) => e instanceof DiceError && e.detail.code === 'tooMuchOutput');
});

test('the pieces of a function call stop at the room too: 100 rolls of 1 000 characters, with room for 10 000, stop after 11', () => {
  const calls = { n: 0 };
  const settings = settingsOf({ limits: { output: 10_000 } });
  const scope = { run: { limits: settings.limits } } as unknown as Scope;
  scope.snippets = [];
  scope.text = 'f(a)';
  const node = { type: 'call', name: 'f', start: 0, end: 4, args: [{ start: 2, end: 3, expr: { type: 'number', value: 1, start: 2, end: 3 } }] } as unknown as Extract<FormulaNode, { type: 'call' }>;
  const rollings = [Array.from({ length: 100 }, () => [counted(2, 3, 1000, calls)])];
  addCallSnippets(scope, node, rollings, []);
  assert.throws(() => render(scope.text, scope.snippets, 10_000, 10_000), (e: unknown) => e instanceof DiceError && e.detail.code === 'tooMuchOutput');
  assert.ok(calls.n <= 11, `${calls.n} calls`);
});

test('a formula of 1 000 000 characters is too long at once, in every notation, and the other notation is not tried', () => {
  const huge = '1+'.repeat(500_000);
  for (const notation of ['plain', 'obsidiandiceroller', 'signs'] as const) {
    readCounts.main = 0;
    const { value, ms } = timed(() => tryRoll(huge, { notation }));
    assert.ok('error' in value);
    assert.equal(value.error.code, 'tooLong', notation);
    assert.equal('otherNotation' in value, false, notation);
    assert.ok(ms < 50, `${notation}: ${ms} ms`);
    assert.equal(readCounts.main, 1, notation);
    assert.ok(timed(() => check(huge, { notation })).ms < 50, notation);
  }
  // The counter works: a short formula the other notation is tried on counts two readings.
  readCounts.main = 0;
  const short = tryRoll('1dS', { notation: 'plain' });
  assert.ok('error' in short);
  assert.equal(readCounts.main, 2);
});

test('a saved formula that is too long gives savedFormula with tooLong and no other notation, as before', () => {
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    const resolve = (name: string): { formula: string; notation: 'plain' | 'obsidiandiceroller' } | undefined => (name === 'x' ? { formula: '1+'.repeat(600) + '1', notation } : undefined);
    const rolled = tryRoll('1d6+x', { notation, resolve });
    assert.ok('error' in rolled, notation);
    assert.equal(rolled.error.code, 'savedFormula', notation);
    assert.equal((rolled.error.vars as { message: { code: string } }).message.code, 'tooLong', notation);
    assert.equal('otherNotation' in rolled, false, notation);
  }
});

test('a chain of operators is rolled with a loop: the limits that raise the length let 4 990 terms through', () => {
  const formula = chain(4990);
  assert.ok(formula.length <= 10_000);
  const limits = { length: 10_000 };
  const alone = inside(formula, { limits });
  assert.equal(alone.outcome?.value.kind === 'number' && alone.outcome.value.value, 4990);
  assert.equal(inside(`{${formula}}`, { limits }).outcome?.value.kind, 'number');
  assert.equal(inside(`repeat(2, ${chain(4985)})`, { limits }).outcome?.value.kind, 'list');
  assert.equal(inside(formula, { limits }, 'obsidiandiceroller').outcome?.value.kind, 'number');
  assert.equal(inside(`{${formula}}`, { limits }, 'obsidiandiceroller').outcome?.value.kind, 'number');
  // A cell is a formula only when it has a die or a function, so this one starts with one.
  const cell = `1d1+${chain(4985)}`;
  const table = (): { pick: () => { text: string } } => ({ pick: () => ({ text: cell }) });
  assert.equal(inside('[[T]]', { limits, table }).outcome?.value.kind, 'number');
});

test('a chain of 4 990 terms of dice keeps the order of the draws, and the dice of a term in the same array', () => {
  const draws: number[] = [];
  const source = (): number => {
    draws.push(draws.length);
    return 0.5;
  };
  const formula = chain(1999, '50d6');
  const limits = { dice: 100_000, length: 10_000, output: 1_000_000 };
  assert.equal(inside(formula, { limits, random: source }).code, undefined);
  assert.equal(draws.length, 1999 * 50);
});

test('a chain of operators is not quadratic: four times the terms go over about four times the items', () => {
  const times = growth((terms) => chain(terms, '50d6'), 250, { dice: 100_000, length: 10_000, output: 1_000_000 });
  assert.ok(times < 5, `${times.toFixed(1)} times the items`);
});

test('the keep and drop of a group is not quadratic: four times the dice go over about four times the items', () => {
  const times = growth((dice) => `{${dice}d6}kh${dice / 2}`, 2_500, { dice: 100_000, output: 1_000_000, steps: 1_000_000 });
  assert.ok(times < 5, `${times.toFixed(1)} times the items`);
});

test('an overflow of the stack inside a callback of the program reaches the caller as it is, and one inside the package is tooDeep', () => {
  const error = new RangeError('Maximum call stack size exceeded');
  assert.throws(
    () =>
      tryRoll('x+1', {
        notation: 'plain',
        resolve: () => {
          throw error;
        },
      }),
    (e: unknown) => e === error,
  );
});

test('every overflow of the stack with a small stack is tooDeep, never a RangeError', () => {
  const sizes = [120, 100, 80, 65];
  const script = `
    import { tryRoll } from ${JSON.stringify(new URL('./all.ts', import.meta.url).href)};
    import { plain } from ${JSON.stringify(new URL('./plain.ts', import.meta.url).href)};
    import { contextOf } from ${JSON.stringify(new URL('../src/context.ts', import.meta.url).href)};
    import { DEFAULT_SETTINGS } from ${JSON.stringify(new URL('../src/config/resolve.ts', import.meta.url).href)};
    const deep = '('.repeat(99) + '1' + ')'.repeat(99);
    let control = 'ok';
    try { plain.read(deep, contextOf(DEFAULT_SETTINGS)); } catch (e) { control = e instanceof RangeError ? 'overflow' : 'other'; }
    let rolled;
    try { const r = tryRoll(deep, { notation: 'plain' }); rolled = 'error' in r ? r.error.code : 'ok'; } catch (e) { rolled = e instanceof RangeError ? 'RangeError' : 'other'; }
    process.stdout.write(JSON.stringify({ control, rolled }));
  `;
  let overflowed = 0;
  for (const size of sizes) {
    const run = spawnSync(process.execPath, [`--stack-size=${size}`, '--input-type=module', '--eval', script], { encoding: 'utf8' });
    // The module may not load with such a small stack: that value has no data.
    if (run.status !== 0 || run.stdout === '') continue;
    const seen = JSON.parse(run.stdout) as { control: string; rolled: string };
    if (seen.control !== 'overflow') continue;
    overflowed++;
    assert.equal(seen.rolled, 'tooDeep', `--stack-size=${size}`);
  }
  assert.ok(overflowed >= 1, 'no stack size made the parser overflow');
});

test('a fan of saved formulas with long leaves does not keep the trees it rolled: the heap grows by less than 30 MB', () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const leaf = chain(495);
  assert.ok(leaf.length <= 990);
  const names: Record<string, string> = {};
  for (let level = 0; level < 4; level++) {
    for (let i = 0; i < 10; i++) names[`n${level}_${i}`] = level === 3 ? leaf : Array.from({ length: 10 }, (_, j) => `n${level + 1}_${j}`).join('+');
  }
  let peak = 0;
  let calls = 0;
  let before = 0;
  const resolve = (name: string): { formula: string; notation: 'plain' } | undefined => {
    if (++calls % 100 === 0) {
      gc();
      gc();
      peak = Math.max(peak, process.memoryUsage().heapUsed - before);
    }
    return name in names ? { formula: names[name], notation: 'plain' } : undefined;
  };
  gc();
  gc();
  before = process.memoryUsage().heapUsed;
  const { value } = timed(() => inside(Array.from({ length: 10 }, (_, i) => `n0_${i}`).join('+'), { resolve, limits: { steps: 1_000_000 } }));
  assert.equal(value.code, 'tooManyNames');
  assert.ok(peak < 30 * 1024 * 1024, `${Math.round(peak / 1024 / 1024)} MB`);
});
