/**
 * Small rules that no other test noticed when they were broken on purpose, one
 * at a time (a `<` in place of a `<=`, a sign, a missing check).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILT_IN } from '../src/functions/registry.ts';
import { createModifiers, createRegistry, roll } from '../src/index.ts';
import type { DiceModifier, FunctionContext, FunctionResult, Outcome, RollRequest } from '../src/index.ts';
import { faces, script } from './helpers.ts';

function rolled(formula: string, request: Partial<RollRequest> = {}): Outcome {
  const result = roll(formula, { notation: 'roll20', ...request });
  if ('error' in result) throw new Error(`${formula}: ${result.error.text}`);
  return result.outcome;
}

function failed(formula: string, request: Partial<RollRequest> = {}): string {
  const result = roll(formula, { notation: 'roll20', ...request });
  return 'error' in result ? result.error.code : 'no error';
}

/** The functions of the package and `f()`, which does what is given. */
const f = (evaluate: (ctx: FunctionContext) => number | FunctionResult): Partial<RollRequest> => ({
  functions: createRegistry([...BUILT_IN, ['f', { args: { min: 0, max: 0 }, evaluate: (_args, ctx) => evaluate(ctx) }]]),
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

test('the Dice Roller notation never gives -0', () => {
  const { value } = rolled('(0-1)*0', { notation: 'diceroller' });
  assert.ok(value.kind === 'number' && Object.is(value.value, 0));
});

test('the Dice Roller notation shows a saved formula without the spaces around it', () => {
  const resolve: RollRequest['resolve'] = () => ({ formula: '  1d6+1  ', notation: 'diceroller' });
  assert.equal(rolled('a*2', { notation: 'diceroller', resolve, random: script(faces(6, 3)) }).breakdown, '([3]+1)*2');
});

test('of two external modifiers, the longest name is read, whatever the order they came in', () => {
  const used: string[] = [];
  const named = (name: string): [string, DiceModifier] => [
    name,
    { takes: 'nothing', required: false, groups: false, average: false, apply: () => void used.push(name) },
  ];
  for (const names of [['to', 'top'], ['top', 'to']]) {
    used.length = 0;
    rolled('2d6topkh1', { modifiers: createModifiers(names.map(named)) });
    assert.deepEqual(used, ['top']);
  }
});

test('the column of a table goes up to the largest number of a formula', () => {
  const table: RollRequest['table'] = () => ({ pick: (random, column) => (random(), { text: `column ${column}` }) });
  assert.deepEqual(rolled('[[A|1000000000]]', { table }).value, { kind: 'text', text: 'column 1000000000' });
  assert.equal(failed('[[A|1000000001]]', { table }), 'tableShape');
});
