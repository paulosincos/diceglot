import assert from 'node:assert/strict';
import test from 'node:test';

import type { DiceNode } from '../src/ast.ts';
import { DiceError } from '../src/errors.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { check, message } from './all.ts';
import { NO_MODIFIERS } from '../src/modifiers/registry.ts';
// The modifiers of these tests see nothing but the contract, as an external one would.
import type { DiceModifier, ModifierArg, ModifierDice, Piece } from './all.ts';
import type { ModifierRegistry } from '../src/modifiers/types.ts';
import { plain } from './plain.ts';
import { createModifiers, parse } from './read.ts';
import { english, faces, mods, ranged, rollFormula, script, fields } from './helpers.ts';


const number = (value: number) => ({ kind: 'number' as const, value });

/** A small, fixed source of chance, so two rolls with the same seed draw the same. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const modifier = (apply: (dice: ModifierDice, arg: ModifierArg) => void, over: Partial<DiceModifier> = {}): DiceModifier => ({
  takes: 'nothing',
  required: false,
  groups: true,
  average: false,
  apply,
  ...over,
});

/** The highest `n` pieces stay (one by default), and the first one stays among equals: the same as `kh`. */
const keepTop = (dice: ModifierDice, arg: ModifierArg): void => {
  for (const piece of [...dice.kept].sort((a, b) => b.value - a.value).slice(arg.number ?? 1)) dice.discard(piece);
};

/** Draws again every piece that passes the test, or all of them without one. */
const drawAgain = (dice: ModifierDice, arg: ModifierArg): void => {
  for (const piece of dice.kept) if (!arg.test || arg.test(piece.value)) dice.reroll(piece);
};

/** Discards every piece that passes the test. */
const loseThose = (dice: ModifierDice, arg: ModifierArg): void => {
  for (const piece of dice.kept) if (arg.test?.(piece.value)) dice.discard(piece);
};

const MODIFIERS: [string, DiceModifier][] = [
  ['top', modifier(keepTop, { takes: 'number' })],
  // Discards the highest piece: it shows which of `kh` and `khx` was read.
  ['khx', modifier((dice) => keepTop(dice, { number: 1, test: null }))],
  ['again', modifier(drawAgain, { takes: 'target' })],
  ['lose', modifier(loseThose, { takes: 'target', required: true })],
  ['pts', modifier((dice) => dice.score((value) => value * 10))],
  ['one', modifier((dice) => dice.score(() => 1))],
  // The same, but it also acts on an average.
  ['tops', modifier(keepTop, { takes: 'number', average: true })],
  ['againavg', modifier(drawAgain, { takes: 'target', average: true })],
  ['loseavg', modifier(loseThose, { takes: 'target', required: true, average: true })],
  // It does not work after a group.
  ['diceonly', modifier(() => undefined, { groups: false })],
  ['topn', modifier(keepTop, { takes: 'number', required: true })],
];
const modifiers = createModifiers(MODIFIERS);
/** The same external modifiers as the option of a roll. */
const external = mods(MODIFIERS);

const roll = (formula: string, extra: Parameters<typeof rollFormula>[1] = {}, notation?: Parameters<typeof rollFormula>[2]) =>
  rollFormula(formula, { modifiers: external, ...extra }, notation);

/** Rolls with a registry made for one test. */
const rollWith = (entries: [string, DiceModifier][], formula: string, extra: Parameters<typeof rollFormula>[1] = {}) =>
  rollFormula(formula, { modifiers: mods(entries), ...extra });

const listOf = (value: ReturnType<typeof rollFormula>['value']): unknown[] => (value.kind === 'list' ? value.items.map((item) => item.value) : []);

/** What a roll shows, or the error it gives. */
function shown(formula: string, extra: Parameters<typeof rollFormula>[1]): string {
  try {
    const { value, breakdown, highlight, notes } = rollFormula(formula, extra);
    return `${JSON.stringify(value)} | ${breakdown} | ${highlight} | ${notes.join('; ')}`;
  } catch (e) {
    if (e instanceof DiceError) return `error: ${e.message}`;
    throw e;
  }
}

const stepsOf = (formula: string, registry: ModifierRegistry = modifiers): string[] =>
  ((parse(formula, BUILT_IN, registry).node as DiceNode).steps).map((step) => (step.type === 'custom' ? step.name : step.type));

const diceOf = (formula: string, registry: ModifierRegistry = modifiers): DiceNode => parse(formula, BUILT_IN, registry).node as DiceNode;

/** Runs a modifier built for one test and gives the error it ends in. */
const failureOf = (apply: (dice: ModifierDice, arg: ModifierArg) => void, formula = '3d6x', extra: Parameters<typeof rollFormula>[1] = {}): string => {
  try {
    rollWith([['x', modifier(apply, { takes: 'target' })]], formula, extra);
  } catch (e) {
    if (e instanceof DiceError) return e.message;
    throw e;
  }
  return '';
};

// The registry

test('createModifiers refuses names that change a formula that works, and the ones outside the grammar', () => {
  const fn = modifier(() => undefined);
  for (const name of ['khd', 'sf', 'dd', 'kh', 'k', 'ro', 'mt', 'khdl', 'Top', 'a1', '', 'a b', 'a-b', '!', '>', 'ação']) {
    assert.throws(() => createModifiers([[name, fn]]), /modifier/, JSON.stringify(name));
  }
  for (const name of ['top', 'khx', 'sc', 'x', 'again', 'drp']) assert.doesNotThrow(() => createModifiers([[name, fn]]), name);
});

test('the registry refuses a repeated name and a modifier that is not one', () => {
  const fn = modifier(() => undefined);
  assert.throws(
    () =>
      createModifiers([
        ['top', fn],
        ['top', fn],
      ]),
    /twice/,
  );
  assert.throws(() => createModifiers([['x', { takes: 'nothing', required: false, groups: true, average: false } as unknown as DiceModifier]]), /not valid/);
  assert.throws(() => createModifiers([['x', { ...fn, takes: 'both' } as unknown as DiceModifier]]), /not valid/);
});

test('a notation says the names of its modifiers, and the registry has only the ones of the program', () => {
  const names = [...(plain.modifierNames ?? [])].sort();
  assert.deepEqual(names, ['!', '!!', '!p', '<', '<=', '=', '>', '>=', 'cf', 'cs', 'd', 'dh', 'dl', 'f', 'k', 'kh', 'kl', 'm', 'mt', 'r', 'ro', 's', 'sa', 'sd']);
  assert.deepEqual([...createModifiers(MODIFIERS).keys()], MODIFIERS.map(([name]) => name));
});

// The modifiers of the notation come from the same registry and give what they gave

/** What the engine of the commit before this registry gave, for two sets of dice. */
const RECORDED: [string, number, string][] = [
  ['4d6>4f1', 1, '{"kind":"number","value":2} | [4*, 1-, 4*, 6*] | mixed'],
  ['4d6>4f1', 2, '{"kind":"number","value":2} | [5*, 2, 2, 4*] | null'],
  ['4d6f1>4', 1, 'error: "f" at position 4 only works with a success target, such as 3d6>4f1.'],
  ['4d6f1>4', 2, 'error: "f" at position 4 only works with a success target, such as 3d6>4f1.'],
  ['4d6>4f1f2', 1, '{"kind":"number","value":2} | [4*, 1-, 4*, 6*] | mixed'],
  ['4d6>4f1f2', 2, '{"kind":"number","value":0} | [5*, 2-, 2-, 4*] | null'],
  ['4d6>4>5', 1, 'error: ">" at position 6 repeats or conflicts with another modifier.'],
  ['4d6>4>5', 2, 'error: ">" at position 6 repeats or conflicts with another modifier.'],
  ['4d6f1', 1, 'error: "f" at position 4 only works with a success target, such as 3d6>4f1.'],
  ['4d6f1', 2, 'error: "f" at position 4 only works with a success target, such as 3d6>4f1.'],
  ['1d6!!!', 1, 'error: "!" at position 6 repeats or conflicts with another modifier.'],
  ['1d6!!!', 2, 'error: "!" at position 6 repeats or conflicts with another modifier.'],
  ['1d6!!', 1, '{"kind":"number","value":4} | [4] | null'],
  ['1d6!!', 2, '{"kind":"number","value":5} | [5] | null'],
  ['1d6!p', 1, '{"kind":"number","value":4} | [4] | null'],
  ['1d6!p', 2, '{"kind":"number","value":5} | [5] | null'],
  ['4d6!>5', 1, '{"kind":"number","value":23} | [4, 1, 4, 6!, 6!, 2] | mixed'],
  ['4d6!>5', 2, '{"kind":"number","value":23} | [5!, 2, 2, 4, 6!, 4] | max'],
  ['4d6r1r3', 1, '{"kind":"number","value":20} | [4, 4r, 6, 6] | max'],
  ['4d6r1r3', 2, '{"kind":"number","value":13} | [5, 2, 2, 4] | null'],
  ['4d6r<2ro>5', 1, '{"kind":"number","value":18} | [4, 4r, 6r, 4r] | max'],
  ['4d6r<2ro>5', 2, '{"kind":"number","value":14} | [4r, 4r, 3, 3] | null'],
  ['4d6m3', 1, '{"kind":"number","value":15} | [4, 1, 4, 6] | mixed'],
  ['4d6m3', 2, '{"kind":"number","value":13} | [5, 2, 2, 4] | null'],
  ['4d6m', 1, '{"kind":"number","value":15} | [4m, 1, 4m, 6] | mixed'],
  ['4d6m', 2, '{"kind":"number","value":13} | [5, 2m, 2m, 4] | null'],
  ['4d6m2>4', 1, '{"kind":"number","value":15} | [4m, 1, 4m, 6] | mixed'],
  ['4d6m2>4', 2, '{"kind":"number","value":13} | [5, 2, 2, 4] | null'],
  ['4d6mt3', 1, '{"kind":"number","value":0} | [4, 1, 4, 6] | mixed'],
  ['4d6mt3', 2, '{"kind":"number","value":0} | [5, 2, 2, 4] | null'],
  ['4d6mt', 1, '{"kind":"number","value":1} | [4m, 1, 4m, 6] | mixed'],
  ['4d6mt', 2, '{"kind":"number","value":1} | [5, 2m, 2m, 4] | null'],
  ['4d6m2mt2', 1, 'error: "mt" at position 6 repeats or conflicts with another modifier.'],
  ['4d6m2mt2', 2, 'error: "mt" at position 6 repeats or conflicts with another modifier.'],
  ['3d20cs20', 1, '{"kind":"number","value":25} | [13, 1, 11] | min'],
  ['3d20cs20', 2, '{"kind":"number","value":28} | [15, 7, 6] | null'],
  ['3d20cs>18cf<3', 1, '{"kind":"number","value":25} | [13, 1, 11] | min'],
  ['3d20cs>18cf<3', 2, '{"kind":"number","value":28} | [15, 7, 6] | null'],
  ['4d6cs', 1, 'error: Write a number after "cs".'],
  ['4d6cs', 2, 'error: Write a number after "cs".'],
  ['4d6cf2cs5', 1, '{"kind":"number","value":15} | [4, 1, 4, 6] | null'],
  ['4d6cf2cs5', 2, '{"kind":"number","value":13} | [5, 2, 2, 4] | mixed'],
  ['{4d6,3d6}>4f1', 1, '{"kind":"number","value":2} | {[4, 1, 4, 6],[6, 2, 4]} | mixed'],
  ['{4d6,3d6}>4f1', 2, '{"kind":"number","value":2} | {[5, 2, 2, 4],[6, 4, 3]} | max'],
  ['{4d6}kh2>4', 1, '{"kind":"number","value":2} | {[4*, 1d, 4d, 6*]} | max'],
  ['{4d6}kh2>4', 2, '{"kind":"number","value":2} | {[5*, 2d, 2d, 4*]} | null'],
  ['{4d6,3d6}kh1', 1, '{"kind":"number","value":15} | {[4, 1, 4, 6],[6d, 2d, 4d]} | mixed'],
  ['{4d6,3d6}kh1', 2, '{"kind":"number","value":13} | {[5, 2, 2, 4],[6d, 4d, 3d]} | null'],
  ['{2d6,1d8}r', 1, 'error: There is no modifier "r", at position 10.'],
  ['{2d6,1d8}r', 2, 'error: There is no modifier "r", at position 10.'],
  ['{2d6,1d8}s', 1, 'error: There is no modifier "s", at position 10.'],
  ['{2d6,1d8}s', 2, 'error: There is no modifier "s", at position 10.'],
  ['4d6sa', 1, '{"kind":"number","value":15} | [1, 4, 4, 6] | mixed'],
  ['4d6sa', 2, '{"kind":"number","value":13} | [2, 2, 4, 5] | null'],
  ['4d6sd', 1, '{"kind":"number","value":15} | [6, 4, 4, 1] | mixed'],
  ['4d6sd', 2, '{"kind":"number","value":13} | [5, 4, 2, 2] | null'],
  ['4d6s', 1, '{"kind":"number","value":15} | [1, 4, 4, 6] | mixed'],
  ['4d6s', 2, '{"kind":"number","value":13} | [2, 2, 4, 5] | null'],
  ['4d6sas', 1, 'error: "s" at position 6 repeats or conflicts with another modifier.'],
  ['4d6sas', 2, 'error: "s" at position 6 repeats or conflicts with another modifier.'],
  ['4d6kh2dl1', 1, '{"kind":"number","value":6} | [4d, 1d, 4d, 6] | max'],
  ['4d6kh2dl1', 2, '{"kind":"number","value":5} | [5, 2d, 2d, 4d] | null'],
  ['4d6khd1', 1, '{"kind":"number","value":0} | [4d, 1d, 4d, 6d] | null'],
  ['4d6khd1', 2, '{"kind":"number","value":0} | [5d, 2d, 2d, 4d] | null'],
  ['4d6KH3', 1, '{"kind":"number","value":14} | [4, 1d, 4, 6] | max'],
  ['4d6KH3', 2, '{"kind":"number","value":11} | [5, 2, 2d, 4] | null'],
  ['4d6k', 1, '{"kind":"number","value":6} | [4d, 1d, 4d, 6] | max'],
  ['4d6k', 2, '{"kind":"number","value":5} | [5, 2d, 2d, 4d] | null'],
  ['4d6d', 1, '{"kind":"number","value":14} | [4, 1d, 4, 6] | max'],
  ['4d6d', 2, '{"kind":"number","value":11} | [5, 2d, 2, 4] | null'],
  ['4d6dh', 1, '{"kind":"number","value":9} | [4, 1, 4, 6d] | min'],
  ['4d6dh', 2, '{"kind":"number","value":8} | [5d, 2, 2, 4] | null'],
  ['1d6kh', 1, '{"kind":"number","value":4} | [4] | null'],
  ['1d6kh', 2, '{"kind":"number","value":5} | [5] | null'],
  ['4d6>', 1, 'error: Write a number after ">".'],
  ['4d6>', 2, 'error: Write a number after ">".'],
  ['4d6r>', 1, 'error: Write a number after ">".'],
  ['4d6r>', 2, 'error: Write a number after ">".'],
  ['4d6m>', 1, 'error: Write a number after ">".'],
  ['4d6m>', 2, 'error: Write a number after ">".'],
  ['4d6xyz', 1, 'error: There is no modifier "xyz", at position 4.'],
  ['4d6xyz', 2, 'error: There is no modifier "xyz", at position 4.'],
  ['4d6khx', 1, 'error: There is no modifier "x", at position 6.'],
  ['4d6khx', 2, 'error: There is no modifier "x", at position 6.'],
  ['4d6top', 1, 'error: There is no modifier "top", at position 4.'],
  ['4d6top', 2, 'error: There is no modifier "top", at position 4.'],
  ['4d6kh', 1, '{"kind":"number","value":6} | [4d, 1d, 4d, 6] | max'],
  ['4d6kh', 2, '{"kind":"number","value":5} | [5, 2d, 2d, 4d] | null'],
  ['4d6>=(1d4)f(1d3)', 1, '{"kind":"number","value":2} | [4*, 1-, 4*, 6*] | mixed'],
  ['4d6>=(1d4)f(1d3)', 2, '{"kind":"number","value":0} | [5*, 2-, 2-, 4*] | null'],
  ['{4d6}>4f1kh1', 1, '{"kind":"number","value":1} | {[4d, 1d, 4d, 6*]} | max'],
  ['{4d6}>4f1kh1', 2, '{"kind":"number","value":1} | {[5*, 2d, 2d, 4d]} | null'],
];

test('the modifiers of the notation give the same results and the same errors as before', () => {
  assert.ok(RECORDED.length >= 80);
  for (const withExternals of [false, true]) {
    for (const [formula, seed, expected] of RECORDED) {
      if (withExternals && /top|khx/.test(formula)) continue; // these two mean something else with the external ones
      const extra = { random: seeded(seed), ...(withExternals ? { modifiers: external } : {}) };
      const text = shown(formula, extra).replace(/ \| [^|]*$/, '');
      assert.equal(text, expected, `${formula} (${seed}${withExternals ? ', with external modifiers' : ''})`);
    }
  }
});

test('the symbols and the failure are read as a count, and a count is one step', () => {
  assert.deepEqual(stepsOf('4d6>4f1'), ['count']);
  const [count] = diceOf('4d6>4f1f2').steps;
  assert.ok(count.type === 'count' && count.onBoth === 'both');
  assert.deepEqual(count.successes.map((hit) => [hit.op, hit.value]), [['>=', { type: 'number', value: 4, start: 4, end: 5 }]]);
  assert.deepEqual(count.failures.map((miss) => [miss.op, miss.value]), [
    ['=', { type: 'number', value: 1, start: 6, end: 7 }],
    ['=', { type: 'number', value: 2, start: 8, end: 9 }],
  ]);
  assert.deepEqual(diceOf('1d6!!').draw.explode, { merge: true, penetrate: false, times: Infinity, targets: [] });
  assert.deepEqual(diceOf('4d6r1r3').draw.rerolls.map((r) => r.targets[0].value), [
    { type: 'number', value: 1, start: 4, end: 5 },
    { type: 'number', value: 3, start: 6, end: 7 },
  ]);
  assert.deepEqual((diceOf('4d6m3').steps[0] as { count: number; target: unknown }).count, 3);
  assert.deepEqual((diceOf('4d6m2>4').steps[0] as { count: number; target: unknown }).count, 2);
  assert.equal(diceOf('3d20cs20').critical.successes.length, 1);
});

// The external modifiers are read as the notation says

test('khx and top are read by the names of the registry, and the reading of the notation does not change with them', () => {
  assert.deepEqual(stepsOf('4d6khx'), ['khx']);
  assert.deepEqual(stepsOf('4d6khtop'), ['keep', 'top']);
  assert.deepEqual(stepsOf('4d6topkh1'), ['keep', 'top']);
  assert.deepEqual(stepsOf('4d6khtop2'), ['keep', 'top']);
  const [, top] = diceOf('4d6khtop2').steps;
  assert.equal(top.type === 'custom' && top.number, 2);
  const [keep] = diceOf('4d6topkh2').steps;
  assert.equal(keep.type === 'keep' && keep.count, 2);
  const plain = NO_MODIFIERS;
  for (const formula of ['4d6khd1', '4d6kh3', '1d6kh', '4d6dh1kl2', '{4d6, 3d6}kh1', '4d6s', '4d6!>5']) {
    assert.deepEqual(parse(formula, BUILT_IN, modifiers), parse(formula, BUILT_IN, plain), formula);
  }
  assert.deepEqual(stepsOf('4d6khd1'), ['keep', 'drop']);
  // Without the external modifier the same text is an error, as it was.
  assert.throws(() => parse('4d6khx', BUILT_IN, plain), { message: english('unknownModifier', { name: 'x', pos: 6 }) });
  assert.throws(() => parse('4d6topkh1', BUILT_IN, plain), { message: english('unknownModifier', { name: 'topkh1', pos: 4 }) });
});

test('an external modifier is written in any case, and the notation keeps its own reading of it', () => {
  assert.deepEqual(fields(roll('4d6TOP3', { random: seeded(3) })), fields(roll('4d6top3', { random: seeded(3) })));
  assert.deepEqual(fields(roll('4d6KhTop2', { random: seeded(3) })), fields(roll('4d6kh1top2', { random: seeded(3) })));
});

test('what an external modifier takes after its name', () => {
  const seen: ModifierArg[] = [];
  const spy = (takes: DiceModifier['takes'], required = false): DiceModifier =>
    modifier(
      (_, arg) => {
        seen.push(arg);
      },
      { takes, required },
    );
  const registry: [string, DiceModifier][] = [
    ['nothing', spy('nothing')],
    ['number', spy('number')],
    ['target', spy('target')],
    ['must', spy('target', true)],
  ];
  const run = (formula: string): void => {
    rollWith(registry, formula, { random: () => 0 });
  };
  run('2d6number');
  run('2d6number3');
  run('2d6target');
  run('2d6target>4');
  run('2d6target4');
  run('2d6target<(1d4)');
  run('2d6nothing');
  assert.deepEqual(
    seen.map((arg) => [arg.number, arg.test === null ? null : [3, 4, 5].map((value) => arg.test?.(value))]),
    [
      [null, null],
      [3, null],
      [null, null],
      [null, [false, true, true]],
      [null, [false, true, false]],
      // 1d4 gives 1 here, and `<` includes the target
      [null, [false, false, false]],
      [null, null],
    ],
  );
  // `nothing` does not read a number: the 3 is left over, and nothing can start with it.
  assert.throws(() => run('2d6nothing3'), { message: english('unknownModifier', { name: '3', pos: 11 }) });
  assert.throws(() => run('2d6must'), { message: english('conditionNumber', { condition: 'must' }) });
  assert.throws(() => run('2d6must>'), { message: english('conditionNumber', { condition: '>' }) });
  assert.throws(() => rollFormula('2d6topn', { modifiers: external }), { message: english('conditionNumber', { condition: 'topn' }) });
  assert.deepEqual(rollFormula('2d6topn1', { modifiers: external, random: script(faces(6, 2, 5)) }).value, number(5));
});

test('an external modifier works after a group, unless it says it does not', () => {
  assert.deepEqual(roll('{2d6, 1d8}top', { random: script(faces(6, 2, 5), faces(8, 3)) }).value, number(7));
  const refused = { message: english('modifierGroup', { name: 'diceonly' }) };
  assert.throws(() => roll('{2d6, 1d8}diceonly'), refused);
  assert.throws(() => roll('{2d6}diceonly'), refused);
  // It is a failure of the reading, so a check finds it too.
  assert.deepEqual(check('{2d6}diceonly', { notation: 'plain', modifiers: external }), { ok: false, error: message('modifierGroup', { name: 'diceonly' }), notation: 'plain' });
  assert.deepEqual(check('2d6diceonly', { notation: 'plain', modifiers: external }), { ok: true, end: 11, notation: 'plain' });
  // A modifier that only a die has is still unknown after a group, with or without external ones.
  assert.throws(() => roll('{2d6}r'), { message: english('unknownModifier', { name: 'r', pos: 6 }) });
});

test('a request without a registry reads only the modifiers of the notation, and the check uses the one of the request', () => {
  assert.throws(() => rollFormula('4d6top'), { message: english('unknownModifier', { name: 'top', pos: 4 }) });
  assert.deepEqual(check('4d6top', { notation: 'plain', modifiers: external }), { ok: true, end: 6, notation: 'plain' });
  const failed = check('4d6top', { notation: 'plain' });
  assert.ok('error' in failed);
});

test('the Dice Roller notation does not use the registry: top stays unknown', () => {
  assert.throws(() => roll('4d6top', {}, 'obsidiandiceroller'), { message: english('unknownModifier', { name: 'top', pos: 4 }) });
  assert.deepEqual(fields(roll('4d6kh3', { random: seeded(4) }, 'obsidiandiceroller')), fields(roll('4d6k3', { random: seeded(4) }, 'obsidiandiceroller')));
});

test('a saved formula is read with the registry of the request', () => {
  const resolve = (name: string) => (name === 'attack' ? { formula: '4d6top3', notation: 'plain' as const } : undefined);
  assert.deepEqual(roll('attack+1', { resolve, random: seeded(5) }).value, roll('4d6kh3+1', { random: seeded(5) }).value);
  assert.throws(() => rollFormula('attack+1', { resolve }), { message: english('savedFormula', { name: 'attack', message: english('unknownModifier', { name: 'top3', pos: 4 }) }) });
});

// An external modifier gives what kh gives

test('top gives the total, the breakdown and the highlight of kh in a thousand rolls, on a die and on a group', () => {
  const pairs: [string, string][] = [
    ['4d6top3', '4d6kh3'],
    ['4d6top', '4d6kh'],
    ['5d8!top2', '5d8!kh2'],
    ['3d6cs>5top2', '3d6cs>5kh2'],
    ['{4d6, 2d8, 1d20}top2', '{4d6, 2d8, 1d20}kh2'],
    ['{4d6}top2', '{4d6}kh2'],
    ['{1d20+2, 1d20}top', '{1d20+2, 1d20}kh'],
    ['{4d6, 3d6}top1>6', '{4d6, 3d6}kh1>6'],
    ['{2d6!!, 3d6}top1+1d4', '{2d6!!, 3d6}kh1+1d4'],
  ];
  for (const [external, builtIn] of pairs) {
    for (let seed = 1; seed <= 1000; seed++) {
      const a = roll(external, { random: seeded(seed) });
      const b = roll(builtIn, { random: seeded(seed) });
      assert.deepEqual([a.value, a.breakdown, a.highlight, a.notes], [b.value, b.breakdown, b.highlight, b.notes], `${external} (${seed})`);
    }
  }
});

// Discarding

test('a die that an external modifier discards is shown as discarded, once, whatever the number of times', () => {
  const twice = modifier((dice) => {
    const [first] = dice.kept;
    dice.discard(first);
    dice.discard(first);
  });
  const { value, breakdown } = rollWith([['twice', twice]], '3d6twice', { random: script(faces(6, 4, 2, 6)) });
  assert.deepEqual(value, number(8));
  assert.equal(breakdown, '[4d, 2, 6]');
  // A die the notation has already discarded keeps its marks.
  const after = rollWith([['twice', twice]], '3d6dl1twice', { random: script(faces(6, 4, 2, 6)) });
  assert.equal(after.breakdown, '[4d, 2d, 6]');
  assert.deepEqual(after.value, number(6));
});

test('kept is a new list each time, with the same pieces, and it follows the discards and rerolls', () => {
  const log: (number | boolean)[] = [];
  const probe = modifier((dice) => {
    const first = dice.kept;
    log.push(first.length, dice.kept[0] === first[0], dice.kept === first);
    dice.discard(first[1]);
    log.push(dice.kept.length, first.length, dice.kept.includes(first[1]));
    // Going through the list while discarding does not skip a piece.
    for (const piece of dice.kept) dice.discard(piece);
    log.push(dice.kept.length);
  });
  const { value, breakdown } = rollWith([['probe', probe]], '3d6probe', { random: script(faces(6, 4, 2, 6)) });
  assert.deepEqual(log, [3, true, false, 2, 3, false, 0]);
  assert.deepEqual(value, number(0));
  assert.equal(breakdown, '[4d, 2d, 6d]');
  const rerolled: (number | null)[] = [];
  const live = modifier((dice) => {
    const [piece] = dice.kept;
    const before = piece.value;
    dice.reroll(piece);
    rerolled.push(before, piece.value, piece.min, piece.max);
  });
  rollWith([['live', live]], '1d8live', { random: script(faces(8, 3, 7)) });
  assert.deepEqual(rerolled, [3, 7, 1, 8]);
});

test('a piece that is not one of the dice of the modifier is refused', () => {
  const foreign = (piece: Piece) => modifier((dice) => dice.discard(piece));
  const fake = { value: 1, min: 1, max: 6 };
  const refused = 'x: That piece was not given by the dice of this modifier.';
  assert.equal(failureOf((dice) => dice.discard(fake)), refused);
  assert.equal(failureOf((dice) => dice.reroll(fake)), refused);
  // A piece kept from another die, or from another roll.
  const held: { piece?: Piece } = {};
  const steal = modifier((dice) => {
    if (held.piece) dice.discard(held.piece);
    else [held.piece] = dice.kept;
  });
  assert.throws(() => rollWith([['steal', steal]], '2d6steal+2d6steal', { random: () => 0.5 }), { message: 'steal: That piece was not given by the dice of this modifier.' });
  assert.ok(held.piece);
  assert.throws(() => rollWith([['x', foreign(held.piece as Piece)]], '2d6x'), { message: 'x: That piece was not given by the dice of this modifier.' });
  // The same goes inside a group, and for a piece of a die in another group.
  assert.equal(failureOf((dice) => dice.discard(fake), '{2d6, 1d8}x'), refused);
});

test('a piece that is discarded cannot be drawn again, and discarding it twice is not an error', () => {
  const message = 'x: A piece that is discarded cannot be rolled again.';
  assert.equal(
    failureOf((dice) => {
      const [piece] = dice.kept;
      dice.discard(piece);
      dice.reroll(piece);
    }),
    message,
  );
  // One that the notation discarded before is not in `kept`, so it cannot be reached; the one a modifier kept a reference to can.
  let old: Piece | null = null;
  const hold = modifier((dice) => {
    [old] = dice.kept;
    dice.discard(dice.kept[0]);
  });
  const again = modifier((dice) => {
    assert.ok(old);
    dice.reroll(old);
  });
  assert.throws(() => rollWith([['hold', hold], ['again', again]], '2d6holdagain', { random: () => 0.5 }), { message: 'again: That piece was not given by the dice of this modifier.' });
});

// Drawing again

test('reroll draws again from the faces of the die, marks it, and the highlight uses the new value', () => {
  const six = rollWith(MODIFIERS, '1d6again', { random: script(faces(6, 6, 3)) });
  assert.deepEqual(six.value, number(3));
  assert.equal(six.breakdown, '[3r]');
  assert.equal(six.highlight, null);
  const one = rollWith(MODIFIERS, '1d6again', { random: script(faces(6, 3, 6)) });
  assert.deepEqual(one.value, number(6));
  assert.equal(one.highlight, 'max');
  // With a target: only the dice that pass it, and the target is rolled when the modifier's turn comes.
  const some = rollWith(MODIFIERS, '3d6again<(1d4)', { random: script(faces(6, 1, 5, 2), faces(4, 2), faces(6, 6, 4)) });
  assert.equal(some.breakdown, '[6r, 5, 4r]');
  assert.deepEqual(some.value, number(15));
  // A Fate die is drawn again from its own faces.
  assert.equal(rollWith(MODIFIERS, '1dFagain', { random: script(ranged(-1, 1, -1, 1)) }).breakdown, '[1r]');
});

test('reroll replaces the whole value of a die that adds its explosions', () => {
  const { value, breakdown } = rollWith(MODIFIERS, '1d6!!again>8', { random: script(faces(6, 6, 3, 4)) });
  assert.deepEqual(value, number(4));
  assert.equal(breakdown, '[4!r]');
  // An exploded die of `!` is a die of its own, and only the one that is rolled again changes.
  const chain = rollWith(MODIFIERS, '1d6!again>5', { random: script(faces(6, 6, 2, 3)) });
  assert.equal(chain.breakdown, '[3!r, 2]');
});

test('every draw of a reroll counts toward the limit of dice', () => {
  const tooMany = { message: english('tooManyDice', { max: 10_000 }) };
  assert.doesNotThrow(() => rollWith(MODIFIERS, '5000d6again', { random: () => 0.5 }));
  assert.throws(() => rollWith(MODIFIERS, '5001d6again', { random: () => 0.5 }), tooMany);
  // A reroll of a die that is not drawn again (a value that the test refuses) costs nothing.
  assert.doesNotThrow(() => rollWith(MODIFIERS, '9999d6again>6', { random: () => 0.5 }));
});

test('reroll draws nothing in an average, and an average runs only the modifiers that ask for it', () => {
  const never = (): number => {
    throw new Error('Nothing is drawn in an average.');
  };
  assert.deepEqual(roll('4d6top', { average: true, random: never }).value, number(14));
  assert.deepEqual(roll('4d6tops', { average: true, random: never }).value, number(3.5));
  assert.deepEqual(roll('4d6tops3', { average: true, random: never }).value, number(10.5));
  assert.deepEqual(roll('4d6againavg', { average: true, random: never }).value, number(14));
  assert.equal(roll('4d6againavg', { average: true, random: never }).breakdown, '[3.5, 3.5, 3.5, 3.5]');
  // The target of a modifier that acts is the average too.
  assert.deepEqual(roll('4d6loseavg<(1d8)', { average: true, random: never }).value, number(0));
  assert.deepEqual(roll('{1d6, 1d8}tops', { average: true, random: never }).value, number(4.5));
  assert.deepEqual(roll('{1d6, 1d8}top', { average: true, random: never }).value, number(8));
});

// A score

test('a score is the total, and it is not shown in the dice', () => {
  const { value, breakdown, highlight } = roll('3d6pts', { random: script(faces(6, 6, 5, 2)) });
  assert.deepEqual(value, number(130));
  assert.equal(breakdown, '[6, 5, 2]');
  assert.equal(highlight, 'max');
  // The dice that are out do not count, whichever of the two comes first.
  assert.deepEqual(roll('3d6ptstop2', { random: script(faces(6, 6, 5, 2)) }).value, number(110));
  assert.deepEqual(roll('3d6toppts', { random: script(faces(6, 6, 5, 2)) }).value, number(60));
  assert.deepEqual(roll('3d6dl1pts', { random: script(faces(6, 6, 5, 2)) }).value, number(110));
  // The total follows the calculation around it.
  assert.deepEqual(roll('2*3d6pts+1', { random: script(faces(6, 6, 5, 2)) }).value, number(261));
});

test('a written count wins over a score, and so does mt; m only marks, so the score stays', () => {
  const dice = script(faces(6, 6, 5, 2));
  assert.deepEqual(roll('3d6pts>4', { random: dice }).value, number(2));
  assert.deepEqual(roll('3d6>4pts', { random: script(faces(6, 6, 5, 2)) }).value, number(2));
  assert.deepEqual(roll('3d6pts>4f2', { random: script(faces(6, 6, 5, 2)) }).value, number(1));
  assert.deepEqual(roll('5d6ptsmt2', { random: script(faces(6, 2, 2, 5, 5, 6)) }).value, number(2));
  const marked = roll('5d6ptsm2', { random: script(faces(6, 2, 2, 5, 5, 6)) });
  assert.deepEqual(marked.value, number(200));
  assert.equal(marked.breakdown, '[2m, 2m, 5m, 5m, 6]');
});

test('with two scores the last one wins', () => {
  assert.deepEqual(roll('3d6ptsone', { random: script(faces(6, 6, 5, 2)) }).value, number(3));
  assert.deepEqual(roll('3d6onepts', { random: script(faces(6, 6, 5, 2)) }).value, number(130));
});

test('a term with a score is worth a count: each does not open it and wild takes it as a single part', () => {
  const dice = () => script(faces(6, 6, 5, 2));
  assert.deepEqual(roll('each(3d6pts)', { random: dice() }).value, number(130));
  assert.deepEqual(roll('each(3d6>4)', { random: dice() }).value, number(2));
  // As with a count, wild receives one trait part, worth its total.
  const withScore = roll('wild(3d6pts, 1d6)', { random: script(faces(6, 6, 5, 2), faces(6, 3)) });
  const withCount = roll('wild(3d6>4, 1d6)', { random: script(faces(6, 6, 5, 2), faces(6, 3)) });
  assert.deepEqual(withScore.value, number(130));
  assert.deepEqual(withCount.value, number(3));
  assert.equal(withScore.breakdown, 'wild([6, 5, 2], [3d])');
  assert.equal(withCount.breakdown, 'wild([6*d, 5*d, 2d], [3])');
  // The dice that a modifier discards are not opened by each.
  const opened = roll('each(4d6top2)', { random: script(faces(6, 3, 6, 1, 4)) });
  assert.deepEqual(listOf(opened.value), [number(6), number(4)]);
  assert.equal(opened.breakdown, 'each([3d, 6, 1d, 4])');
});

test('a score of an average counts only when the modifier asks for it', () => {
  const avg = modifier((dice) => dice.score((value) => value * 2), { average: true });
  assert.deepEqual(rollWith([['dbl', avg]], '2d6dbl', { average: true }).value, number(14));
  assert.deepEqual(rollWith([['dbl', { ...avg, average: false }]], '2d6dbl', { average: true }).value, number(7));
});

test('a score that is not a number, is infinite, or throws is a failure of the modifier', () => {
  const invalid = { message: english('functionResult', { name: 'x' }) };
  for (const bad of [NaN, Infinity, -Infinity, '3', null, undefined]) {
    assert.throws(() => rollWith([['x', modifier((dice) => dice.score(() => bad as number))]], '2d6x', { random: () => 0.5 }), invalid, String(bad));
  }
  const broke = modifier((dice) =>
    dice.score(() => {
      throw new TypeError('no points');
    }),
  );
  assert.throws(() => rollWith([['x', broke]], '2d6x'), { message: 'x: no points' });
  // Only the die that is out is not asked.
  const asked: number[] = [];
  const spy = modifier((dice) => {
    dice.score((value) => (asked.push(value), 1));
  });
  assert.deepEqual(rollWith([['x', spy], ['y', modifier(keepTop)]], '3d6xy', { random: script(faces(6, 6, 5, 2)) }).value, number(1));
  assert.deepEqual(asked, [6]);
});

// In a group

test('reroll and score after a group are errors of the modifier, and fail reaches the user', () => {
  const refused = (name: string) => ({ message: english('modifierGroup', { name }) });
  const entries: [string, DiceModifier][] = [
    ['again', modifier(drawAgain)],
    ['pts', modifier((dice) => dice.score((value) => value))],
    ['look', modifier(() => undefined)],
  ];
  assert.throws(() => rollWith(entries, '{4d6}again'), refused('again'));
  assert.throws(() => rollWith(entries, '{2d6, 1d8}again'), refused('again'));
  assert.throws(() => rollWith(entries, '{2d6, 1d8}pts'), refused('pts'));
  assert.throws(() => rollWith(entries, '{4d6}pts>4'), refused('pts'));
  // Not when the modifier does not call them, and not in a die.
  assert.deepEqual(rollWith(entries, '{2d6}look', { random: script(faces(6, 2, 3)) }).value, number(5));
  assert.deepEqual(rollWith(entries, '2d6pts', { random: script(faces(6, 2, 3)) }).value, number(5));
  const fails = modifier((dice) => dice.fail('too hot'));
  assert.throws(
    () => rollWith([['hot', fails]], '{2d6}hot'),
    (e) => e instanceof DiceError && e.message === 'too hot',
  );
  assert.throws(
    () => rollWith([['hot', fails]], '2d6hot'),
    (e) => e instanceof DiceError && e.message === 'too hot',
  );
});

test('a modifier that fails with a text gives a message of the code text, and one with a message keeps its code and values', () => {
  const detailOf = (given: Parameters<ModifierDice['fail']>[0], formula: string) => {
    try {
      rollWith([['hot', modifier((dice) => dice.fail(given))]], formula);
    } catch (e) {
      assert.ok(e instanceof DiceError);
      assert.equal(e.message, e.detail.text);
      return e.detail;
    }
    throw new Error(`${formula} should fail`);
  };
  assert.deepEqual(detailOf('too hot', '2d6hot'), message('text', { text: 'too hot' }));
  assert.deepEqual(detailOf(message('noAverage'), '{2d6}hot'), message('noAverage'));
  const typed = detailOf(message('argInteger', { index: 1, name: 'hot', min: 1, max: 9 }), '2d6hot');
  assert.equal(typed.code, 'argInteger');
  assert.equal(typed.text, 'Argument 1 of hot must be a whole number from 1 to 9.');
});

test('after a group an external modifier acts on the pieces, after kh and dl, and before a count', () => {
  // {4d6}: the pieces are the dice. kh3 leaves 6, 5, 4; lose<5 takes the 4 out; the count ends with 5 and 6.
  const dice = () => script(faces(6, 4, 1, 6, 5));
  const first = roll('{4d6}kh3lose<4>4', { random: dice() });
  assert.deepEqual(first.value, number(2));
  assert.equal(first.breakdown, '{[4d, 1d, 6*, 5*]}');
  // Several elements: each result is a piece, with no faces of its own.
  const faced: (Piece | null)[] = [];
  const peek = modifier((d) => faced.push(...d.kept));
  const elements = rollWith([['peek', peek]], '{1d6, 2d6+1}peek', { random: script(faces(6, 4, 2, 3)) });
  assert.deepEqual(elements.value, number(10));
  assert.deepEqual(faced.map((piece) => [piece?.value, piece?.min, piece?.max]), [
    [4, null, null],
    [6, null, null],
  ]);
  // A whole group inside is a result without faces.
  faced.length = 0;
  rollWith([['peek', peek]], '{{2d8}kh1}peek', { random: script(faces(8, 3, 6)) });
  assert.deepEqual(faced.map((piece) => [piece?.value, piece?.min, piece?.max]), [[6, null, null]]);
  faced.length = 0;
  rollWith([['peek', peek]], '{2d8}peek', { random: script(faces(8, 3, 6)) });
  assert.deepEqual(faced.map((piece) => [piece?.value, piece?.min, piece?.max]), [
    [3, 1, 8],
    [6, 1, 8],
  ]);
});

test('a die with an external modifier inside a group that keeps', () => {
  // The first die term loses its two lowest dice; the group then keeps the larger of the two terms.
  const dice = () => script(faces(6, 1, 6, 2, 5), faces(8, 3, 4));
  const kept = roll('{4d6top2, 2d8}kh1', { random: dice() });
  assert.deepEqual(kept.value, number(11));
  assert.equal(kept.breakdown, '{[1d, 6, 2d, 5], [3d, 4d]}');
  // With a single term in the group, the modifiers of the group act on the dice that are left.
  const pool = roll('{4d6top3}kh2', { random: script(faces(6, 1, 6, 2, 5)) });
  assert.deepEqual(pool.value, number(11));
  assert.equal(pool.breakdown, '{[1d, 6, 2d, 5]}');
});

// A modifier that fails

test('an exception in apply becomes a failure of the modifier, and a DiceError is not wrapped', () => {
  assert.equal(
    failureOf(() => {
      throw new TypeError('x is not a thing');
    }),
    'x: x is not a thing',
  );
  assert.equal(
    failureOf(() => {
      throw 'plain text';
    }),
    'x: plain text',
  );
  assert.equal(
    failureOf(() => {
      throw new DiceError('already readable');
    }),
    'already readable',
  );
  // An error of the formula in the target comes out as it is.
  assert.equal(failureOf(() => undefined, '3d6x>(1/0)'), english('divZero'));
  assert.equal(failureOf(() => undefined, '3d6x>(nobody)'), english('unknownName', { name: 'nobody' }));
  assert.equal(failureOf(() => undefined, '3d6x>(repeat(2, 1))'), english('listHere'));
});

test('a Promise becomes functionResult, and a rejection is not left unhandled', async () => {
  const unhandled: unknown[] = [];
  const listener = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', listener);
  try {
    const later = modifier((() => Promise.resolve(3)) as never);
    const doomed = modifier((() => Promise.reject(new Error('late failure'))) as never);
    const entries: [string, DiceModifier][] = [
      ['later', later],
      ['doomed', doomed],
    ];
    assert.throws(() => rollWith(entries, '2d6later'), { message: english('functionResult', { name: 'later' }) });
    assert.throws(() => rollWith(entries, '2d6doomed'), { message: english('functionResult', { name: 'doomed' }) });
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', listener);
  }
});

// Several modifiers

test('the same modifier twice on a die acts twice, in the order written', () => {
  const dice = () => script(faces(6, 3, 6, 1, 4));
  assert.equal(roll('4d6top3top2', { random: dice() }).breakdown, '[3d, 6, 1d, 4]');
  assert.deepEqual(roll('4d6top3top2', { random: dice() }).value, number(10));
  // The second one has only what the first left.
  assert.deepEqual(roll('4d6top2top3', { random: dice() }).value, number(10));
  assert.deepEqual(roll('4d6top1top1', { random: dice() }).value, number(6));
  // Two of a modifier of the notation that can be repeated stay as they were.
  assert.deepEqual(roll('4d6dl1dl1', { random: dice() }).value, number(10));
});

test('several external modifiers with kh, a count and s: the notation first, then the external ones as written, then the count', () => {
  // kh4 takes the 1 out first, lose<2 takes the 2 out, top3 finds three left, and the count ends with the 6 and the 5.
  const dice = () => script(faces(6, 5, 1, 3, 2, 6));
  const first = roll('5d6lose<2top3kh4>4sd', { random: dice() });
  assert.deepEqual(first.value, number(2));
  assert.equal(first.breakdown, '[6*, 5*, 3, 2d, 1d]');
  assert.deepEqual(stepsOf('5d6lose<2top3kh4>4sd'), ['keep', 'lose', 'top', 'count', 'sort']);
  const second = roll('5d6top3lose<2', { random: dice() });
  assert.equal(second.breakdown, '[5, 1d, 3, 2d, 6]');
  assert.deepEqual(second.value, number(14));
  // The order written matters between two external modifiers: lose takes the 5 and the 6 out, and then top2 keeps the 3 and the 2...
  const order = () => script(faces(6, 5, 1, 3, 2, 6));
  assert.deepEqual(roll('5d6lose>5top2', { random: order() }).value, number(5));
  // ...or top2 keeps the 6 and the 5, and then lose takes both out.
  assert.deepEqual(roll('5d6top2lose>5', { random: order() }).value, number(0));
});

test('the targets of an external modifier are rolled in its turn, before those of the count', () => {
  // 5, 3, 2, 6; then the 1d4 of lose (4), and then the 1d6 of the count (2).
  const dice = () => script(faces(6, 5, 3, 2, 6), faces(4, 4), faces(6, 2));
  const { value, breakdown } = roll('4d6lose<(1d4)>(1d6)', { random: dice() });
  assert.deepEqual(value, number(2));
  assert.equal(breakdown, '[5*, 3d, 2d, 6*]');
  // The order of writing does not change the order of the turns.
  assert.deepEqual(roll('4d6>(1d6)lose<(1d4)', { random: dice() }).value, number(2));
  // And in a group, where nothing is drawn after the dice.
  assert.deepEqual(roll('{4d6}lose<(1d4)>(1d6)', { random: dice() }).value, number(2));
  // The quantity comes first, then the faces and the dice, as they do for the notation.
  assert.deepEqual(roll('(1d2)d6lose<(1d4)', { random: script(faces(2, 2), faces(6, 3, 6), faces(4, 4)) }).value, number(6));
});

test('a modifier acts on every roll of a function that rolls its argument again', () => {
  const { value, breakdown } = roll('repeat(2, 3d6top1)', { random: script(faces(6, 2, 5, 3), faces(6, 6, 1, 4)) });
  assert.deepEqual(listOf(value), [number(5), number(6)]);
  assert.equal(breakdown, 'repeat(2, [2d, 5, 3d]; [6, 1d, 4d])');
  assert.deepEqual(roll('max(3d6top1, 4)', { random: script(faces(6, 2, 5, 3)) }).value, number(5));
});

test('a saved formula and a name can be the target of a modifier', () => {
  const resolve = (name: string) => (name === 'limit' ? 5 : undefined);
  const { value } = roll('4d6lose<(limit)', { resolve, random: script(faces(6, 5, 3, 2, 6)) });
  assert.deepEqual(value, number(6));
});

test('a modifier marks a die as a success or a failure, and only a die that is kept (Safeguard S59)', () => {
  const marking = (apply: (dice: ModifierDice) => void, over: Partial<DiceModifier> = {}) => ({ modifiers: mods([['tag', modifier(apply, over)]]) });
  const evens = marking((dice) => {
    for (const piece of dice.kept) {
      dice.mark(piece, piece.value % 2 === 0 ? 'success' : 'failure');
      // A second time changes nothing.
      if (piece.value === 4) dice.mark(piece, 'success');
    }
  }, { average: true });
  const outcome = rollFormula('3d6dl1tag', { random: script(faces(6, 1, 4, 5)), ...evens });
  assert.equal(outcome.breakdown, '[1d, 4*, 5-]');
  assert.deepEqual(outcome.value, number(9));
  assert.deepEqual(outcome.dice.map(({ success, failure }) => [success, failure]), [[false, false], [true, false], [false, true]]);
  // An average has no faces to mark.
  assert.equal(rollFormula('2d6tag', { average: true, ...evens }).breakdown, '[3.5, 3.5]');

  const fails = (formula: string, apply: (dice: ModifierDice) => void, text: string) =>
    assert.throws(() => rollFormula(formula, { random: () => 0, ...marking(apply) }), { message: text });
  fails('2d6tag', (dice) => {
    const [piece] = dice.kept;
    dice.discard(piece);
    dice.mark(piece, 'success');
  }, english('functionFailed', { name: 'tag', message: 'A piece that is discarded cannot be marked.' }));
  fails('2d6tag', (dice) => dice.mark({ value: 1, min: 1, max: 6 }, 'success'), english('functionFailed', { name: 'tag', message: 'That piece was not given by the dice of this modifier.' }));
  fails('2d6tag', (dice) => dice.mark(dice.kept[0], 'good' as 'success'), english('functionFailed', { name: 'tag', message: 'A piece is marked as a success or as a failure.' }));
  fails('{2d6, 1d4}tag', (dice) => dice.mark(dice.kept[0], 'success'), english('modifierGroup', { name: 'tag' }));
});

test('the codes for the notations of other packages have their text', () => {
  assert.equal(message('modifierDice', { name: 'cs', pos: 4, dice: '4df' }).text, '"cs" at position 4 does not work on 4df.');
  assert.equal(message('neverMatches', { text: 'x10', pos: 4 }).text, '"x10" at position 4 does nothing: these dice have no such face.');
});
