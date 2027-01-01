/** What a mistake of the author of a notation says, and the functions that a notation may take from the program. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random, readContext, signs, TextReader } from './all.ts';
import type { Notation, RollFunction } from './all.ts';

const engineOf = (over: object) => createEngine({ notation: { ...plain, name: 'mine', ...over } as Notation });

test('read has to give an object with a tree (Safeguard S68)', () => {
  const tree = { type: 'number', value: 1, start: 0, end: 1 };
  for (const given of [undefined, null, 1, {}, tree, { tree: null }, Promise.resolve({ tree }), new Error('no')]) {
    const engine = engineOf({ read: () => given });
    for (const run of [() => engine.roll('1'), () => engine.tryRoll('1')]) assert.throws(run, /^TypeError: The notation "mine" must give an object with a `tree` from `read`\. What it gave has none\.$/);
  }
  assert.throws(() => engineOf({ read: () => ({ tree }) }).roll('1'), /the node "number" at 0 was not made by `build` in this reading\.$/);
});

test('a rule with a typo is a TypeError, and a right one is not (Safeguard S26)', () => {
  const wrong: [object, RegExp][] = [
    [{ highlihgt: 'all' }, /^TypeError: The rules of the notation "mine" has an unknown key "highlihgt"/],
    [{ highlight: 'every' }, /^TypeError: The rules of the notation "mine" have a wrong highlight: it must be "any" or "all"; it is "every"\.$/],
    [{ averageOfCount: 'ignore' }, /wrong averageOfCount: it must be "error" or "ignoreCount"/],
    [{ countsSavedFormulas: 1 }, /wrong countsSavedFormulas: it must be true or false; it is 1/],
    [{ commentMark: '#' }, /wrong commentMark: it must be a RegExp; it is "#"/],
  ];
  for (const [rules, error] of wrong) assert.throws(() => engineOf({ rules }), error);
  engineOf({ rules: { highlight: 'all', averageOfCount: 'ignoreCount', countsSavedFormulas: false, savedConstantAs: 'total', remainderSign: 'divisor', commentMark: /^#/ } });
  engineOf({ rules: { highlight: undefined } });
});

test('a symbol that no die shows is a TypeError (Safeguard S26)', () => {
  const symbols = signs.symbols as NonNullable<Notation['symbols']>;
  for (const over of [{ cancels: [['sun', 'clod']] }, { countsAs: [['clod', 'sun']] }, { highlight: { min: 'clod' } }]) {
    assert.throws(() => createEngine({ notation: { ...signs, symbols: { ...symbols, ...over } } as Notation }), /^TypeError: The symbols of the notation "signs" have no die that shows "clod"\.$/);
  }
  // A symbol that only comes from another one is right.
  createEngine({ notation: { ...signs, symbols: { ...symbols, countsAs: [...(symbols.countsAs ?? []), ['moon', 'light']], cancels: [['light', 'cloud']] } } });
});

const gives = (value: number): RollFunction => ({ args: { min: 0, max: 0 }, evaluate: () => value });

test('a notation with functions of its own may take the ones of the program too', () => {
  const functions = { own: gives(1), both: gives(2) };
  const add = { both: gives(20), theirs: gives(30) };
  const total = (takesFunctions: boolean | undefined, formula: string): number | string => {
    const result = createEngine({ notation: { ...plain, name: 'mine', functions, ...(takesFunctions !== undefined && { takesFunctions }) }, functions: { add } }).tryRoll(formula);
    return result.ok ? (result.total as number) : result.error.code;
  };
  // The function of the notation wins, so its formulas read the same in every program.
  assert.deepEqual(['own()', 'both()', 'theirs()', 'floor(2.5)'].map((formula) => total(true, formula)), [1, 2, 30, 2]);
  for (const takes of [false, undefined]) assert.deepEqual(['own()', 'both()', 'theirs()', 'floor(2.5)'].map((formula) => total(takes, formula)), [1, 2, 'unknownFunction', 'unknownFunction']);
  // Without functions of its own, they are the ones of the program, as always.
  const rest: Notation = { ...plain, name: 'mine' };
  assert.equal(rest.functions, undefined);
  assert.equal(createEngine({ notation: { ...rest, takesFunctions: false }, functions: { add } }).rollTotal('both()'), 20);
});

test('the functions of two engines with one notation do not mix, and a saved formula and an edit have them too', () => {
  const notation: Notation = { ...plain, name: 'mine', functions: { own: gives(1) }, takesFunctions: true };
  const engines = [2, 3].map((value) => createEngine({ notation, functions: { add: { other: gives(value) } }, resolve: () => ({ formula: 'other()', notation: 'mine' }) }));
  for (let time = 0; time < 2; time++) assert.deepEqual(engines.map((engine) => engine.rollTotal('other()+own()+saved')), [5, 7]);
  const first = engines[0].roll('1d6+other()', { random: random.seeded(1) });
  assert.equal(engines[0].roll(engines[0].edit(first)).total, first.total);
});

test('read can be called alone with the functions of the notation, as the guide says', () => {
  const functions = { own: gives(1) };
  const notation: Notation = { ...plain, functions };
  assert.throws(() => notation.read('own()', readContext()), /Unknown function "own"/);
  assert.equal(notation.read('own()', readContext({ functions: { add: functions } })).tree.type, 'call');
});

test('readNumber is 0 and readInteger is null when there is no number (compromise C15)', () => {
  assert.deepEqual([new TextReader('abc').readNumber(), new TextReader('abc').readInteger()], [0, null]);
});

test('a node made by hand is never said to be in two places, whatever else is wrong in the tree', () => {
  const hand = { type: 'paren', expr: undefined, start: 0, end: 1 };
  const read: Notation['read'] = (_, { build }) => {
    const one = build.number({ value: 1, start: 0, end: 1 });
    return { tree: build.binary({ op: '+', left: build.binary({ op: '+', left: one, right: one }), right: hand as never }) };
  };
  assert.throws(() => engineOf({ read }).roll('1'), /the node "paren" at 0 was not made by `build` in this reading\.$/);
  assert.throws(() => engineOf({ read: () => ({ tree: hand }) }).roll('1'), /the node "paren" at 0 was not made by `build` in this reading\.$/);
});

test('a node that the notation takes out after it was made is missing', () => {
  const read: Notation['read'] = (_, { build }) => {
    const paren = build.paren({ expr: build.number({ value: 1, start: 0, end: 1 }), start: 0, end: 1 });
    (paren as { expr: unknown }).expr = undefined;
    return { tree: paren };
  };
  assert.throws(() => engineOf({ read }).roll('1'), /^TypeError: The notation "mine" gave a wrong tree: a node is missing\.$/);
});
