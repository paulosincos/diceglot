import assert from 'node:assert/strict';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { message, textMessage } from '../src/messages.ts';
import { parse } from './read.ts';
import { BUILT_IN, createRegistry } from '../src/functions/registry.ts';
// The functions of these tests see nothing but the contract, as an external one would.
import type { FunctionArg, FunctionContext, FunctionResult, RollFunction } from '../src/functions/types.ts';
import { english, faces, resolver, rollFormula, script } from './helpers.ts';


/** The built-in registry plus the functions of one test. */
const withFunctions = (extra: Record<string, RollFunction>): ReadonlyMap<string, RollFunction> => createRegistry([...BUILT_IN, ...Object.entries(extra)]);

const rolling = (min: number, max: number | null, evaluate: (args: FunctionArg[], ctx: FunctionContext) => number | FunctionResult): RollFunction => ({
  args: { min, max },
  evaluate,
});

const roll = (formula: string, functions: ReadonlyMap<string, RollFunction>, extra: Parameters<typeof rollFormula>[1] = {}) =>
  rollFormula(formula, { functions: { builtIns: false, add: Object.fromEntries(functions) }, ...extra });

const number = (value: number) => ({ kind: 'number' as const, value });

/** The values of a list result. */
const listOf = (value: ReturnType<typeof rollFormula>['value']): unknown[] => (value.kind === 'list' ? value.items.map((item) => item.value) : []);

// The registry

test('the registry refuses a repeated name', () => {
  const fn = rolling(0, 0, () => 1);
  assert.throws(
    () =>
      createRegistry([
        ['a', fn],
        ['a', fn],
      ]),
    /twice/,
  );
  assert.throws(() => createRegistry([...BUILT_IN, ['max', fn]]), /twice/);
});

test('the registry refuses a name outside the grammar', () => {
  const fn = rolling(0, 0, () => 1);
  for (const name of ['', '1a', 'a b', 'a-b', 'a.', '.a', 'a..b', 'ação']) {
    assert.throws(() => createRegistry([[name, fn]]), /not a valid function name/, JSON.stringify(name));
  }
  for (const name of ['a', '_a', 'a_1', 'user.attack', 'a.b.c', 'dex', 'dice', 'floorx']) {
    assert.doesNotThrow(() => createRegistry([[name, fn]]), name);
  }
});

test('the registry refuses a name that reads as a die', () => {
  const fn = rolling(0, 0, () => 1);
  for (const name of ['d', 'D', 'dF', 'df', 'DF', 'd20', 'd6fogo', 'D6', 'd0x']) {
    assert.throws(() => createRegistry([[name, fn]]), /reads as a die/, name);
  }
});

test('the default registry has the built-in functions and no more', () => {
  assert.deepEqual([...BUILT_IN.keys()].sort(), ['abs', 'bonus', 'ceil', 'each', 'floor', 'hunger', 'max', 'min', 'penalty', 'repeat', 'round', 'wild']);
});

test('a formula uses the built-in functions when the request has no registry', () => {
  assert.deepEqual(rollFormula('max(3, 7)').value, number(7));
});

test('a function that is not in the registry of the request is unknown', () => {
  const only = createRegistry([['one', rolling(0, 0, () => 1)]]);
  assert.throws(() => roll('max(1, 2)', only), { message: english('unknownFunction', { name: 'max', pos: 1 }) });
  assert.deepEqual(roll('one()+1', only).value, number(2));
});

// Reading a formula never runs a function

test('reading a formula does not run the function: an unknown name and a wrong count fail first', () => {
  let ran = 0;
  const probe = withFunctions({ probe: rolling(1, 2, () => ++ran) });
  assert.throws(() => parse('probe()', probe), { message: english('functionArgs', { name: 'probe' }) });
  assert.throws(() => parse('probe(1, 2, 3)', probe), { message: english('functionArgs', { name: 'probe' }) });
  assert.throws(() => parse('probes(1)', probe), { message: english('unknownFunction', { name: 'probes', pos: 1 }) });
  assert.doesNotThrow(() => parse('1+probe(1)', probe));
  assert.equal(ran, 0);
  assert.deepEqual(roll('1+probe(1)', probe).value, number(2));
  assert.equal(ran, 1);
});

// The arguments are rolled when the function says so

test('an argument rolled several times gives independent rolls, and each one has its place in the breakdown', () => {
  const thrice = withFunctions({
    thrice: rolling(1, 1, ([arg]) => ({ items: [arg.roll().items[0], arg.roll().items[0], arg.roll().items[0]] })),
  });
  const { value, breakdown } = roll('thrice(1d6)', thrice, { random: script(faces(6, 2, 5, 3)) });
  assert.deepEqual(value, {
    kind: 'list',
    items: [
      { value: number(2), highlight: null },
      { value: number(5), highlight: null },
      { value: number(3), highlight: null },
    ],
  });
  assert.equal(breakdown, 'thrice([2]; [5]; [3])');
});

test('an argument that is never rolled stays as it was written', () => {
  const skip = withFunctions({ skip: rolling(2, 2, ([, second]) => (second.roll().items[0].value.kind === 'number' ? 1 : 0)) });
  const { breakdown } = roll('skip( 1d6 , 1d4 )', skip, { random: script(faces(4, 3)) });
  assert.equal(breakdown, 'skip( 1d6 , [3] )');
});

test('the text of an argument is as it was written, and so is its label', () => {
  const seen: { text: string; label?: string }[] = [];
  const spy = withFunctions({
    spy: rolling(2, 2, (args) => {
      for (const arg of args) seen.push({ text: arg.text, label: arg.label });
      return 1;
    }),
  });
  roll('spy( 1d6 + 2[Fire] , 3 )', spy);
  assert.deepEqual(seen, [
    { text: '1d6 + 2[Fire]', label: 'Fire' },
    { text: '3', label: undefined },
  ]);
});

test('each argument rolled counts as one die toward the limit', () => {
  const many = withFunctions({
    many: rolling(1, 1, ([arg]) => {
      for (let i = 0; i < 20_000; i++) arg.roll();
      return 1;
    }),
  });
  assert.throws(() => roll('many(1)', many), { message: english('tooManyDice', { max: 10_000 }) });
});

test('integer rolls the argument, checks the range, and keeps its dice out of the result', () => {
  const take = withFunctions({ take: rolling(2, 2, ([arg]) => arg.integer(2, 5)) });
  const { value, breakdown } = roll('take(1d4+1, 1)', take, { random: script(faces(4, 3)) });
  assert.deepEqual(value, number(4));
  assert.equal(breakdown, 'take([3]+1, 1)');
  const wrong = { message: english('argInteger', { index: 1, name: 'take', min: 2, max: 5 }) };
  for (const formula of ['take(1, 1)', 'take(6, 1)', 'take(2.5, 1)', 'take(0-3, 1)']) assert.throws(() => roll(formula, take), wrong, formula);
  assert.deepEqual(roll('take(5, 1)', take).value, number(5));
  assert.throws(() => roll('take(repeat(2, 3), 1)', take), { message: english('listHere') });
  // With an average, the average is rounded like round(): 2.5 is 3.
  assert.deepEqual(roll('take(1d4, 1)', take, { average: true }).value, number(3));
  assert.throws(() => roll('take(1d4, 1)', take, { random: script(faces(4, 1)) }), wrong);
});

test('number rolls the argument, requires one number, and gives the result with its dice and its label', () => {
  const double = withFunctions({
    double: rolling(1, 1, ([arg]) => {
      const { value, item } = arg.number();
      return { items: [{ ...item, value: number(value * 2) }] };
    }),
  });
  const { value, breakdown, highlight } = roll('double(2d6[Fire])+1', double, { random: script(faces(6, 6, 5)) });
  assert.deepEqual(value, number(23));
  assert.equal(breakdown, 'double([6, 5][Fire])+1');
  assert.equal(highlight, 'max');
  const items = withFunctions({ same: rolling(1, 1, ([arg]) => ({ items: [arg.number().item] })) });
  assert.deepEqual(roll('same(5[Fire])', items).value, number(5));
  assert.throws(() => roll('double(repeat(2, 3))', double), { message: english('listHere') });
  assert.throws(() => roll('double([[A]])', double, { table: () => ({ pick: () => ({ text: 'a sword' }) }) }), { message: english('notNumber') });
  // An average keeps its fraction, and every call is a new roll.
  assert.deepEqual(roll('double(1d6)', double, { average: true }).value, number(7));
  const twice = withFunctions({ twice: rolling(1, 1, ([arg]) => arg.number().value * 10 + arg.number().value) });
  assert.deepEqual(roll('twice(1d6)', twice, { random: script(faces(6, 2, 5)) }).value, number(25));
});

test('rollDie draws from the injected source, counts toward the limit and shows after the parenthesis', () => {
  const dice = withFunctions({ dice: rolling(0, 0, (_, ctx) => ctx.rollDie(6) + ctx.rollDie(6)) });
  const { value, breakdown } = roll('1+dice()*2', dice, { random: script(faces(6, 2, 5)) });
  assert.deepEqual(value, number(15));
  assert.equal(breakdown, '1+dice()[2, 5]*2');
  const greedy = withFunctions({
    greedy: rolling(0, 0, (_, ctx) => {
      for (let i = 0; i < 10_001; i++) ctx.rollDie(2);
      return 1;
    }),
  });
  assert.throws(() => roll('greedy()', greedy, { random: () => 0 }), { message: english('tooManyDice', { max: 10_000 }) });
  const bad = withFunctions({ bad: rolling(0, 0, (_, ctx) => ctx.rollDie(0)) });
  assert.throws(() => roll('bad()', bad), { message: english('noFaces') });
});

test('ctx.fail and the errors of the arguments come out as they are', () => {
  const fails = withFunctions({ fails: rolling(0, 1, (args, ctx) => (args.length === 0 ? ctx.fail('it did not work') : args[0].roll().items.length)) });
  assert.throws(
    () => roll('fails()', fails),
    (e) => e instanceof DiceError && e.message === 'it did not work',
  );
  assert.throws(() => roll('fails(1/0)', fails), { message: english('divZero') });
  assert.throws(() => roll('fails(nobody)', fails), { message: english('unknownName', { name: 'nobody' }) });
});

// What a function returns

test('an exception becomes functionFailed, and a DiceError is not wrapped', () => {
  const broken = withFunctions({
    broken: rolling(0, 0, () => {
      throw new TypeError('x is not a thing');
    }),
    text: rolling(0, 0, () => {
      throw 'plain text';
    }),
  });
  assert.throws(() => roll('1+broken()', broken), { message: 'broken: x is not a thing' });
  assert.throws(() => roll('text()', broken), { message: 'text: plain text' });
});

test('an exception of the calculation of a function becomes functionFailed, in every place where it runs', () => {
  const level = withFunctions({
    level: {
      args: { min: 1, max: 1 },
      map: (value) => {
        if (value > 3) throw new Error('no such level');
        return value;
      },
    },
    picky: {
      args: { min: 1, max: 1 },
      map: () => {
        throw new DiceError(message('divZero'));
      },
    },
  });
  const failed = { message: 'level: no such level' };
  for (const formula of ['level(4)', '1+level(2+3)', 'repeat(2, level(4))', 'level(level(4))']) assert.throws(() => roll(formula, level), failed, formula);
  // 6-5 is a level. The group takes the 5 away, and the calculation runs again on the 6 that is left.
  const dice = { random: script(faces(6, 6, 5)) };
  assert.throws(() => roll('{level(1d6-1d6)}dl1', level, dice), failed);
  assert.deepEqual(roll('level(3)', level).value, number(3));
  // An error with a code of its own keeps it.
  assert.throws(() => roll('picky(1)', level), { message: english('divZero') });
});

test('an exception that cannot be turned into text is a failure too, and so is a result that throws when it is read', () => {
  const odd = (value: unknown): RollFunction => rolling(0, 0, () => value as never);
  const broken = withFunctions({
    bare: rolling(0, 0, () => {
      throw Object.create(null);
    }),
    worded: rolling(0, 0, () => {
      throw Object.assign(new Error('x'), { message: 7 });
    }),
    later: odd({
      get then(): never {
        throw new Error('not yet');
      },
    }),
    items: odd({
      get items(): never {
        throw new Error('no items');
      },
    }),
    mapped: {
      args: { min: 1, max: 1 },
      map: () => {
        throw Object.create(null);
      },
    },
  });
  assert.throws(() => roll('bare()', broken), { message: 'bare: [object Object]' });
  assert.throws(() => roll('worded()', broken), { message: 'worded: 7' });
  assert.throws(() => roll('later()', broken), { message: 'later: not yet' });
  assert.throws(() => roll('items()', broken), { message: 'items: no items' });
  assert.throws(() => roll('mapped(1)', broken), { message: 'mapped: [object Object]' });
});

test('a calculation that gives something that is not a number is an invalid result', () => {
  for (const given of [undefined, null, '3', {}, 3n]) {
    assert.throws(() => roll('bad(1)', withFunctions({ bad: { args: { min: 1, max: 1 }, map: () => given as never } })), { message: english('functionResult', { name: 'bad' }) }, String(given));
  }
  // A number that is not finite keeps its own message.
  for (const given of [NaN, Infinity]) assert.throws(() => roll('bad(1)', withFunctions({ bad: { args: { min: 1, max: 1 }, map: () => given } })), { message: english('notFinite') });
});

test('a function that changes a die it received gives an invalid result (Safeguard S59)', () => {
  const changes = (change: Record<string, unknown>, own = false): ReadonlyMap<string, RollFunction> =>
    withFunctions({
      change: rolling(1, 1, ([arg], ctx) => {
        const dice = own ? ctx.throwDice([6]) : arg.roll().items[0].dice;
        Object.assign(dice[0], change);
        return { items: [{ value: number(1), dice: [...dice] }] };
      }),
    });
  for (const change of [{ value: 99 }, { kept: false }]) {
    for (const own of [false, true]) assert.throws(() => roll('change(2d6)', changes(change, own)), { message: english('functionResult', { name: 'change' }) }, JSON.stringify({ change, own }));
  }
  assert.deepEqual(roll('change(2d6)', changes({})).value, number(1));
});

test('a text in the result of a function is as long as the breakdown may be, and no longer (Safeguard S20)', () => {
  const item = { value: number(1), dice: [] };
  const texts: [string, (text: string) => unknown][] = [
    ['a text', (text) => ({ items: [{ value: { kind: 'text', text }, dice: [] }] })],
    ['a symbol', (symbol) => ({ items: [{ value: { kind: 'tally', items: [{ symbol, count: 1 }] }, dice: [] }] })],
    ['a label', (label) => ({ items: [{ ...item, label }] })],
    ['a note', (note) => ({ items: [item], notes: [note] })],
    ['a note with a code', (note) => ({ items: [item], notes: [textMessage(note)] })],
  ];
  for (const [what, result] of texts) {
    const given = (length: number): ReadonlyMap<string, RollFunction> => withFunctions({ long: rolling(0, 0, () => result('x'.repeat(length)) as never) });
    assert.doesNotThrow(() => roll('long()', given(50), { limits: { output: 50 } }), what);
    assert.throws(() => roll('long()', given(51), { limits: { output: 50 } }), { message: english('tooMuchOutput', { max: 50 }) }, what);
  }
});

test('a Promise becomes functionResult, and a rejection is not left unhandled', async () => {
  const unhandled: unknown[] = [];
  const listener = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', listener);
  try {
    const later = withFunctions({
      later: rolling(0, 0, () => Promise.resolve(3) as never),
      doomed: rolling(0, 0, () => Promise.reject(new Error('late failure')) as never),
      mapped: { args: { min: 1, max: 1 }, map: () => Promise.reject(new Error('late failure')) as never },
    });
    assert.throws(() => roll('later()', later), { message: english('functionResult', { name: 'later' }) });
    assert.throws(() => roll('doomed()', later), { message: english('functionResult', { name: 'doomed' }) });
    assert.throws(() => roll('mapped(1d6)', later), { message: english('functionResult', { name: 'mapped' }) });
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', listener);
  }
});

test('an invalid return becomes functionResult', () => {
  const returns = (value: unknown): ReadonlyMap<string, RollFunction> => withFunctions({ bad: rolling(0, 0, () => value as never) });
  const item = { value: number(1), dice: [] };
  const invalid: [string, unknown][] = [
    ['undefined', undefined],
    ['null', null],
    ['a string', '3'],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['no items', {}],
    ['an empty list', { items: [] }],
    ['items that are not a list', { items: item }],
    ['101 items', { items: Array.from({ length: 101 }, () => item) }],
    ['an item that is not an object', { items: [3] }],
    ['an item without a value', { items: [{ dice: [] }] }],
    ['an unknown kind', { items: [{ value: { kind: 'other' }, dice: [] }] }],
    ['a number that is not finite', { items: [{ value: number(NaN), dice: [] }] }],
    ['a number that is a string', { items: [{ value: { kind: 'number', value: '1' }, dice: [] }] }],
    ['text that is not text', { items: [{ value: { kind: 'text', text: 1 }, dice: [] }] }],
    ['a tally that is not a list', { items: [{ value: { kind: 'tally', items: 1 }, dice: [] }] }],
    ['a tally with a bad entry', { items: [{ value: { kind: 'tally', items: [{ symbol: 'a', count: 'x' }] }, dice: [] }] }],
    ['no dice', { items: [{ value: number(1) }] }],
    ['a die it was not given', { items: [{ value: number(1), dice: [{ min: 1, max: 6, value: 3, natural: 3, kept: true }] }] }],
    ['a label that is not text', { items: [{ value: number(1), dice: [], label: 3 }] }],
    ['a highlight that does not exist', { items: [{ value: number(1), dice: [], highlight: 'red' }] }],
    ['notes that are not a list', { items: [item], notes: 'a' }],
    ['a note that is not text', { items: [item], notes: [1] }],
  ];
  for (const [what, value] of invalid) {
    const wrong = what === '101 items' ? 'That is more than 100 results.' : 'The function bad returned an invalid result.';
    assert.throws(() => roll('bad()', returns(value)), { message: wrong }, what);
  }
  assert.deepEqual(roll('bad()', returns({ items: [item] })).value, number(1));
});

test('a die the function was given in an earlier roll is not valid in another', () => {
  let old: FunctionResult | null = null;
  const sneaky = withFunctions({
    sneaky: rolling(1, 1, ([arg]) => {
      if (old) return old;
      old = { items: arg.roll().items };
      return old;
    }),
  });
  assert.doesNotThrow(() => roll('sneaky(1d6)', sneaky, { random: () => 0 }));
  assert.throws(() => roll('sneaky(1d6)', sneaky, { random: () => 0 }), { message: english('functionResult', { name: 'sneaky' }) });
});

test('a number alone is a result with every die the function rolled, and the automatic highlight', () => {
  const total = withFunctions({ total: rolling(1, 1, ([arg]) => (arg.roll().items[0].value as { value: number }).value * 10) });
  const { value, highlight, breakdown } = roll('total(2d6)', total, { random: script(faces(6, 6, 6)) });
  assert.deepEqual(value, number(120));
  assert.equal(highlight, 'max');
  assert.equal(breakdown, 'total([6, 6])');
});

test('the notes of a function come out once each, in order, even if the result is dropped', () => {
  const noting = withFunctions({
    note: rolling(1, 1, ([arg]) => ({ items: arg.roll().items, notes: ['first', 'second'] })),
    other: rolling(0, 0, () => ({ items: [{ value: number(1), dice: [] }], notes: ['second', 'third'] })),
  });
  assert.deepEqual(roll('note(1)+note(2)+other()*0', noting).notes.map((note) => note.text), ['first', 'second', 'third']);
  // note(1) loses to the 5, and still leaves its note.
  const dropped = roll('{note(1), 5}kh1', noting);
  assert.deepEqual(dropped.value, number(5));
  assert.deepEqual(dropped.notes.map((note) => note.text), ['first', 'second']);
});

test('a failure of a function is a message: a text is the code text, and a message keeps its code and values', () => {
  const fails = withFunctions({
    text: rolling(0, 0, (_, ctx) => ctx.fail('it did not work')),
    typed: rolling(0, 0, (_, ctx) => ctx.fail(message('argInteger', { index: 2, name: 'typed', min: 1, max: 5 }))),
    thrown: rolling(0, 0, () => {
      throw new DiceError(message('divZero'));
    }),
    junk: rolling(0, 0, (_, ctx) => ctx.fail({ code: 'nothing' } as never)),
  });
  const detailOf = (formula: string) => {
    try {
      roll(formula, fails);
    } catch (e) {
      assert.ok(e instanceof DiceError);
      assert.equal(e.message, e.detail.text);
      return e.detail;
    }
    throw new Error(`${formula} should fail`);
  };
  assert.deepEqual(detailOf('text()'), textMessage('it did not work'));
  assert.deepEqual(detailOf('typed()'), message('argInteger', { index: 2, name: 'typed', min: 1, max: 5 }));
  assert.equal(detailOf('typed()').text, 'Argument 2 of typed must be a whole number from 1 to 5.');
  assert.deepEqual(detailOf('thrown()'), message('divZero'));
  // Something that is not a message is shown as text, whatever it is.
  assert.equal(detailOf('junk()').code, 'text');
});

test('the notes of a function can be texts or messages, and equal ones come out once', () => {
  const noting = withFunctions({
    plain: rolling(0, 0, () => ({ items: [{ value: number(1), dice: [] }], notes: ['Same', textMessage('Same'), message('criticalFailure'), message('stuntPoints', { points: 3 })] })),
    again: rolling(0, 0, () => ({ items: [{ value: number(1), dice: [] }], notes: [message('criticalFailure'), message('stuntPoints', { points: 4 })] })),
  });
  const { notes } = roll('plain()+again()', noting);
  assert.deepEqual(notes, [textMessage('Same'), message('criticalFailure'), message('stuntPoints', { points: 3 }), message('stuntPoints', { points: 4 })]);
});

test('a note that is neither a text nor a message is an invalid result', () => {
  const bad = withFunctions({ bad: rolling(0, 0, () => ({ items: [{ value: number(1), dice: [] }], notes: [{ text: 'no code' } as never] })) });
  assert.throws(() => roll('bad()', bad), { message: english('functionResult', { name: 'bad' }) });
});

test('a text result cannot go into a calculation', () => {
  const words = withFunctions({ words: rolling(0, 0, () => ({ items: [{ value: { kind: 'text', text: 'Yes, but...' }, dice: [] }] })) });
  assert.deepEqual(roll('words()', words).value, { kind: 'text', text: 'Yes, but...' });
  for (const formula of ['words()+1', '1-words()', '-words()', 'floor(words())', '{words()}', 'max(words(), 1)', '(words())d6']) {
    assert.throws(() => roll(formula, words), { message: english('notNumber') }, formula);
  }
});

test('a result that is not finite is refused', () => {
  const huge = withFunctions({ huge: rolling(0, 0, () => 1e308) });
  assert.throws(() => roll('huge()*10', huge), { message: english('notFinite') });
});

test('a function with the same name as a saved formula lives with it', () => {
  const resolve = resolver({ max: '2d6', floor: 4 });
  const { value, breakdown } = rollFormula('max+max(1, floor)+floor', { resolve, random: script(faces(6, 3, 5)) });
  assert.deepEqual(value, number(8 + 4 + 4));
  assert.equal(breakdown, '[3, 5]+max(1, 4)+4');
});

test('a function inside a saved formula reads the text of that formula', () => {
  const resolve = resolver({ shots: 'repeat(2, 1d6) + 1' });
  const { value, breakdown } = rollFormula('shots', { resolve, random: script(faces(6, 4, 2)) });
  assert.deepEqual(listOf(value), [number(5), number(3)]);
  assert.equal(breakdown, 'repeat(2, [4]; [2]) + 1');
});

// Dice the function does not use

test('a die rolled by an argument and not given back is discarded, and one given back is not', () => {
  const { value, breakdown } = rollFormula('max(1d8, 1d6, 1d4)+2', { random: script(faces(8, 3), faces(6, 5), faces(4, 4)) });
  assert.deepEqual(value, number(7));
  assert.equal(breakdown, 'max([3d], [5], [4d])+2');
  assert.equal(rollFormula('min(1d8, 1d6)', { random: script(faces(8, 3), faces(6, 5)) }).breakdown, 'min([3], [5d])');
});

test('a die that does not count does not count for the highlight either', () => {
  // The 1 of the d20 loses to the 3, and is not kept: no critical failure.
  assert.equal(rollFormula('max(1d20, 1d4)', { random: script(faces(20, 1), faces(4, 3)) }).highlight, null);
  assert.equal(rollFormula('max(1d20, 1d4)', { random: script(faces(20, 1), faces(4, 4)) }).highlight, 'max');
  assert.equal(rollFormula('min(1d20, 1d4)', { random: script(faces(20, 20), faces(4, 2)) }).highlight, null);
});

test('max and min keep the name of the result they choose', () => {
  const picked = rollFormula('repeat(2, max(1d6[Fire], 1d6[Ice]))', { random: script(faces(6, 2, 5, 6, 3)) }).value;
  assert.ok(picked.kind === 'list');
  assert.deepEqual(
    picked.items.map((i) => [i.label, i.value]),
    [
      ['Ice', number(5)],
      ['Fire', number(6)],
    ],
  );
  const named = rollFormula('repeat(2, 1d6[Hit])+1', { random: script(faces(6, 2, 5)) }).value;
  assert.ok(named.kind === 'list');
  assert.deepEqual(
    named.items.map((i) => i.label),
    ['Hit', 'Hit'],
  );
});

test('max and min work on lists, and a tie goes to the first', () => {
  assert.deepEqual(rollFormula('max(repeat(3, 1d6), 1d4)', { random: script(faces(6, 2, 4, 3), faces(4, 4)) }).value, number(4));
  assert.equal(rollFormula('max(repeat(3, 1d6), 1d4)', { random: script(faces(6, 2, 4, 3), faces(4, 4)) }).breakdown, 'max(repeat(3, [2d]; [4]; [3d]), [4d])');
  assert.equal(rollFormula('max(1d6[A], 1d6[B])', { random: script(faces(6, 4, 4)) }).breakdown, 'max([4][A], [4d][B])');
  assert.equal(rollFormula('min(1d6, 1d6)', { random: script(faces(6, 4, 4)) }).breakdown, 'min([4], [4d])');
});

// Lists, labels and elements

test('each keeps the labels of a group through parentheses, a saved formula and the calculation after it', () => {
  const resolve = resolver({ duo: '{1d20+5[Attack], 2d6+3[Damage]}' });
  for (const formula of ['each({1d20+5[Attack], 2d6+3[Damage]})', 'each(({1d20+5[Attack], 2d6+3[Damage]}))', 'each(duo)', 'each(duo)+0']) {
    const { value, breakdown } = rollFormula(formula, { random: script(faces(20, 20), faces(6, 3, 4)), resolve });
    assert.ok(value.kind === 'list', formula);
    assert.deepEqual(
      value.items.map((i) => [i.label, i.value, i.highlight]),
      [
        ['Attack', number(25), 'max'],
        ['Damage', number(10), null],
      ],
      formula,
    );
    assert.ok(breakdown.includes('[Attack]') && breakdown.includes('[Damage]'), breakdown);
  }
});

test('each opens a group that keeps some of its elements, with the names of the ones it keeps', () => {
  const kept = rollFormula('each({1d20[A], 1d12[B], 1d8[C]}kh2)', { random: script(faces(20, 3), faces(12, 9), faces(8, 5)) }).value;
  assert.ok(kept.kind === 'list');
  assert.deepEqual(
    kept.items.map((i) => i.label),
    ['B', 'C'],
  );
  // A group that adds loses the names.
  assert.deepEqual(rollFormula('{1d20[A], 1d12[B]}', { random: script(faces(20, 3), faces(12, 9)) }).value, number(12));
});

test('a list inside a group: the die the results share is discarded only if none of the kept results uses it', () => {
  const high = rollFormula('{repeat(2, 1d6)+1d4}kh1', { random: script(faces(6, 2, 5), faces(4, 3)) });
  assert.deepEqual(high.value, number(8));
  assert.equal(high.breakdown, '{repeat(2, [2d]; [5])+[3]}');
  const low = rollFormula('{repeat(2, 1d6)+1d4}kl1', { random: script(faces(6, 2, 5), faces(4, 3)) });
  assert.deepEqual(low.value, number(5));
  assert.equal(low.breakdown, '{repeat(2, [2]; [5d])+[3]}');
  // The 1d4 belongs to both results, and the pieces of the inner group count as one.
  const inner = rollFormula('{repeat(2, 1d6)+1d4}kh2', { random: script(faces(6, 2, 5), faces(4, 3)) });
  assert.equal(inner.breakdown, '{repeat(2, [2]; [5])+[3]}');
});

test('a group that keeps pieces of a list can be opened again by each', () => {
  const { value } = rollFormula('each({repeat(3, 1d6)+1}kh2)', { random: script(faces(6, 2, 4, 3)) });
  assert.deepEqual(listOf(value), [number(5), number(4)]);
});

test('each opens a die with its explosions as one part, and leaves out the part nobody keeps', () => {
  const { value, breakdown } = rollFormula('each(3d4!)', { random: script(faces(4, 4, 1, 2, 3)) });
  assert.deepEqual(listOf(value), [number(5), number(2), number(3)]);
  assert.equal(breakdown, 'each([4!, 1, 2, 3])');
  const some = rollFormula('each(4d6dl1dl1)', { random: script(faces(6, 5, 1, 2, 6)) });
  assert.deepEqual(listOf(some.value), [number(5), number(6)]);
  assert.equal(some.breakdown, 'each([5, 1d, 2d, 6])');
  assert.throws(() => rollFormula('each(0d6)'), { message: english('needsDice', { name: 'each' }) });
  assert.throws(() => rollFormula('each(2d6+1)', { random: () => 0 }), { message: english('notParts', { name: 'each' }) });
});

test('each opens a value, a count and a calculation that has no dice of its own', () => {
  assert.deepEqual(rollFormula('each(5)').value, number(5));
  assert.deepEqual(rollFormula('each(2*3)').value, number(6));
  assert.deepEqual(rollFormula('each(3d6>3)', { random: script(faces(6, 4, 2, 5)) }).value, number(2));
  assert.deepEqual(rollFormula('each(max(1d6, 1d4))', { random: script(faces(6, 4), faces(4, 2)) }).value, number(4));
});

test('a list is limited to 100 results', () => {
  assert.throws(() => rollFormula('each(101d6)', { random: () => 0 }), { message: english('tooManyResults', { max: 100 }) });
  assert.equal(listOf(rollFormula('each(100d6)', { random: () => 0 }).value).length, 100);
  assert.throws(() => rollFormula('repeat(100, repeat(2, 1))'), { message: english('tooManyResults', { max: 100 }) });
  assert.equal(listOf(rollFormula('repeat(100, 1)').value).length, 100);
  assert.throws(() => rollFormula('repeat(101, 1)'), { message: english('argInteger', { index: 1, name: 'repeat', min: 1, max: 100 }) });
});

// The highlight set by functions

test('in a group, an element without the mark of a function counts as having none: its dice do not count', () => {
  // wild(1d8!, 1d6!) has no critical failure, so its mark is "none"; the 6 of the 1d6 beside it is not a mark of a function.
  const rolled = () => script(faces(8, 5), faces(6, 2), faces(6, 6));
  const sum = rollFormula('{wild(1d8!, 1d6!), 1d6}', { random: rolled() });
  assert.equal(sum.highlight, null);
  assert.deepEqual(sum.value, number(5 + 6));
  // Without a function in the group, the 6 is a critical success, as always.
  assert.equal(rollFormula('{1d8, 1d6}', { random: script(faces(8, 5), faces(6, 6)) }).highlight, 'max');
});

test('in a group, the marks of functions of the kept elements are joined, and a dropped element leaves no mark', () => {
  const crit = faces(8, 1).concat(faces(6, 1));
  const failed = rollFormula('{wild(1d8!, 1d6!), 1d6}', { random: script(crit, faces(6, 6)) });
  assert.equal(failed.highlight, 'min');
  assert.deepEqual(failed.notes.map((note) => note.text), [english('criticalFailure')]);
  // The failure is dropped by kh1: the group keeps the plain 6, and only that die counts.
  const dropped = rollFormula('{wild(1d8!, 1d6!), 1d6}kh1', { random: script(crit, faces(6, 6)) });
  assert.equal(dropped.highlight, 'max');
  assert.deepEqual(dropped.notes.map((note) => note.text), [english('criticalFailure')]);
  const two = rollFormula('{wild(1d8!, 1d6!), wild(1d8!, 1d6!)}', { random: script(crit, faces(8, 5), faces(6, 3)) });
  assert.equal(two.highlight, 'min');
});

test('a calculation joins the marks of its operands, and the dice of the other side do not count', () => {
  const crit = faces(8, 1).concat(faces(6, 1));
  assert.equal(rollFormula('wild(1d8!, 1d6!)+1d6!', { random: script(crit, faces(6, 4)) }).highlight, 'min');
  assert.equal(rollFormula('wild(1d8!, 1d6!)+1d6!', { random: script(faces(8, 5), faces(6, 2), faces(6, 4)) }).highlight, null);
});

test('wild is never a critical failure with an average, and has no highlight', () => {
  const { highlight, notes, value } = rollFormula('wild(2d8!, 1d6!)+2', { average: true });
  assert.equal(highlight, null);
  assert.deepEqual(notes, []);
  assert.deepEqual(value, {
    kind: 'list',
    items: [
      { value: number(6.5), highlight: null },
      { value: number(6.5), highlight: null },
    ],
  });
});

test('the critical failure counts natural ones, and not the ones of an explosion', () => {
  // The 1 after an explosion is no natural 1.
  assert.equal(rollFormula('wild(1d8!, 1d6!)', { random: script(faces(8, 8, 1), faces(6, 1)) }).highlight, null);
  // The same with `!!`, where a single die adds the explosions, and with `!p`, where the extra is worth 0.
  assert.equal(rollFormula('wild(1d8!!, 1d6!)', { random: script(faces(8, 8, 1), faces(6, 1)) }).highlight, null);
  assert.equal(rollFormula('wild(1d8!!, 1d6!!)', { random: script(faces(8, 1), faces(6, 1)) }).highlight, 'min');
  assert.equal(rollFormula('wild(1d8!p, 1d6!)', { random: script(faces(8, 8, 1), faces(6, 1)) }).highlight, null);
});

test('a critical failure is a 1 on the wild die, and on more than half of all the dice, the wild die included', () => {
  /** How many trait dice need a 1, beside the wild die: the table of the guide. */
  const needed = [1, 1, 2, 2, 3, 3];
  needed.forEach((least, i) => {
    const count = i + 1;
    for (let ones = 0; ones <= count; ones++) {
      const trait = faces(8, ...Array.from({ length: count }, (_, k) => (k < ones ? 1 : 5)));
      const { highlight, notes } = rollFormula(`wild(${count}d8!, 1d6!)`, { random: script(trait, faces(6, 1)) });
      const fails = ones >= least;
      assert.equal(highlight, fails ? 'min' : null, `${ones} of ${count}`);
      assert.deepEqual(notes.map((note) => note.code), fails ? ['criticalFailure'] : [], `${ones} of ${count}`);
      // Without a 1 on the wild die it never fails, not even with a 1 on all the others.
      assert.equal(rollFormula(`wild(${count}d8!, 1d6!)`, { random: script(trait, faces(6, 2)) }).highlight, null, `${ones} of ${count}, and no 1 on the wild die`);
    }
  });
});

test('wild says that it has too many results', () => {
  assert.throws(() => rollFormula('wild(101d8, 1d6)', { random: () => 0 }), { message: english('tooManyResults', { max: 100 }) });
  assert.equal(listOf(rollFormula('wild(100d8, 1d6)', { random: () => 0 }).value).length, 100);
});

test('the critical failure note shows once, even in several tests', () => {
  const { notes, highlight } = rollFormula('repeat(3, wild(1d8!, 1d6!))', { random: () => 0 });
  assert.deepEqual(notes.map((note) => note.text), [english('criticalFailure')]);
  assert.equal(highlight, 'min');
});

test('wild refuses what is not a trait die and a wild die', () => {
  const zero = { random: () => 0 };
  assert.throws(() => rollFormula('wild(1d8!, 2d6!)', zero), { message: english('oneWildDie', { name: 'wild' }) });
  assert.throws(() => rollFormula('wild(5, 1d6!)', zero), { message: english('needsDice', { name: 'wild' }) });
  assert.throws(() => rollFormula('wild(1d8!, 5)', zero), { message: english('needsDice', { name: 'wild' }) });
  assert.throws(() => rollFormula('wild(0d8, 1d6)', zero), { message: english('needsDice', { name: 'wild' }) });
  assert.throws(() => rollFormula('wild(1d8+1, 1d6!)', zero), { message: english('notParts', { name: 'wild' }) });
  assert.throws(() => rollFormula('wild(1d8, 1d6+1)', zero), { message: english('notParts', { name: 'wild' }) });
});

test('each gives the label of the argument to its results, but not to the dice it opens', () => {
  const labels = (formula: string): (string | undefined)[] => {
    const { value } = rollFormula(formula, { random: () => 0.5 });
    return value.kind === 'list' ? value.items.map((item) => item.label) : [];
  };
  assert.deepEqual(labels('each(repeat(2, 1d6)[A])'), ['A', 'A']);
  assert.deepEqual(labels('each(wild(2d6, 1d6)[A])'), ['A', 'A']);
  assert.deepEqual(labels('each({1d6[A], 1d6[B]})'), ['A', 'B']);
  assert.deepEqual(labels('each(2d6[A])'), [undefined, undefined]);
});

// The functions of math

test('floor, ceil, round and abs go on working inside a group that counts, and on every result of a list', () => {
  assert.deepEqual(listOf(rollFormula('floor(repeat(2, 1d6)/2)', { random: script(faces(6, 3, 5)) }).value), [number(1), number(2)]);
  assert.deepEqual(rollFormula('{ceil(3d6/2)}>2', { random: script(faces(6, 3, 4, 1)) }).value, number(2));
  assert.deepEqual(rollFormula('round(2.5)+round(0-2.5)').value, number(3 - 2));
  assert.deepEqual(rollFormula('abs(0-3)+abs(3)').value, number(6));
});

test('floor and the others pass the dice and the highlight through', () => {
  const { highlight, breakdown } = rollFormula('floor(1d6/2)', { random: script(faces(6, 6)) });
  assert.equal(highlight, 'max');
  assert.equal(breakdown, 'floor([6]/2)');
});

test('rollDie may use every die of the limit of 10,000 left by the argument, and no more', () => {
  const dice = withFunctions({
    some: rolling(1, 1, ([arg], ctx) => {
      const n = arg.integer(0, 20_000);
      for (let i = 0; i < n; i++) ctx.rollDie(2);
      return 1;
    }),
  });
  assert.deepEqual(roll('some(9999)', dice, { random: () => 0 }).value, number(1));
  assert.throws(() => roll('some(10000)', dice, { random: () => 0 }), { message: english('tooManyDice', { max: 10_000 }) });
  assert.deepEqual(roll('some(9998)+1d1', dice, { random: () => 0 }).value, number(2));
  assert.throws(() => roll('some(9999)+1d1', dice, { random: () => 0 }), { message: english('tooManyDice', { max: 10_000 }) });
});

test('a tally is checked entry by entry, and a good one comes back as it is', () => {
  const returns = (value: unknown): ReadonlyMap<string, RollFunction> => withFunctions({ bad: rolling(0, 0, () => value as never) });
  const tally = (entries: unknown) => ({ items: [{ value: { kind: 'tally', items: entries }, dice: [] }] });
  for (const entry of [5, null, 'a', { symbol: 'a' }, { symbol: 1, count: 2 }, { symbol: 'a', count: NaN }, { symbol: 'a', count: Infinity }, { count: 2 }]) {
    assert.throws(() => roll('bad()', returns(tally([entry]))), { message: 'The function bad returned an invalid result.' }, JSON.stringify(entry));
  }
  assert.throws(() => roll('bad()', returns(tally([{ symbol: 'a', count: 1 }, 5]))), { message: 'The function bad returned an invalid result.' });
  const good = [
    { symbol: 'Success', count: 2 },
    { symbol: 'Threat', count: 0 },
  ];
  assert.deepEqual(roll('bad()', returns(tally(good))).value, { kind: 'tally', items: good });
  assert.deepEqual(roll('bad()', returns(tally([]))).value, { kind: 'tally', items: [] });
});

test('the highlights two functions set join as a table: only a max, only a min, or both make it mixed', () => {
  const marked = (highlight: 'max' | 'min' | 'mixed' | null | undefined) =>
    rolling(0, 0, (): FunctionResult => (highlight === undefined ? { items: [{ value: number(1), dice: [] }] } : { items: [{ value: number(1), dice: [], highlight }] }));
  const states = { unset: undefined, none: null, high: 'max', low: 'min', both: 'mixed' } as const;
  const functions = withFunctions(Object.fromEntries(Object.entries(states).map(([name, highlight]) => [name, marked(highlight)])));
  for (const a of Object.keys(states)) {
    for (const b of Object.keys(states)) {
      const high = a === 'high' || a === 'both' || b === 'high' || b === 'both';
      const low = a === 'low' || a === 'both' || b === 'low' || b === 'both';
      const set = a !== 'unset' || b !== 'unset';
      const expected = high && low ? 'mixed' : high ? 'max' : low ? 'min' : null;
      const got = roll(`${a}()+${b}()`, functions);
      assert.equal(got.highlight, set ? expected : null, `${a} and ${b}`);
    }
  }
});

test('the items of a list keep the highlight a function set for them, even without dice', () => {
  const marked = (highlight: 'max' | 'min' | 'mixed' | null | undefined) =>
    rolling(0, 0, (): FunctionResult => (highlight === undefined ? { items: [{ value: number(1), dice: [] }] } : { items: [{ value: number(1), dice: [], highlight }] }));
  const functions = withFunctions({ high: marked('max'), low: marked('min'), both: marked('mixed'), none: marked(null), unset: marked(undefined) });
  const highlights = (formula: string) => {
    const { value } = roll(formula, functions);
    return value.kind === 'list' ? value.items.map((item) => item.highlight) : [];
  };
  assert.deepEqual(highlights('each({high(), low(), both(), none(), unset()})'), ['max', 'min', 'mixed', null, null]);
  assert.deepEqual(highlights('each({low(), unset()})'), ['min', null]);
});

test('the rolls of an argument use the dice of the limit one by one, up to exactly 10,000', () => {
  const rollsOf = (times: number) =>
    withFunctions({
      times: rolling(1, 1, ([arg]) => {
        for (let i = 0; i < times; i++) arg.roll();
        return 1;
      }),
    });
  assert.deepEqual(roll('times(1)', rollsOf(10_000)).value, number(1));
  assert.throws(() => roll('times(1)', rollsOf(10_001)), { message: english('tooManyDice', { max: 10_000 }) });
});
