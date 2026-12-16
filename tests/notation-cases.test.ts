import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { message } from '../src/messages.ts';
import type { DiceMessage } from '../src/messages.ts';
import type { Highlight } from '../src/types.ts';
import { english, resolver, rollFormula } from './helpers.ts';

/** The cases of the spec (fixtures/notation-cases.json): every group, with nothing left out. */

interface Case {
  group: string;
  formula: string;
  /** The dice that come out, in order: `[faces, value, value, ...]`; "F" is a Fate die. */
  dice?: [number | 'F', ...number[]][];
  value?: number;
  list?: number[];
  breakdown?: string;
  highlight?: Highlight;
  itemHighlights?: Highlight[];
  labels?: string[];
  notes?: string[];
  average?: boolean;
  names?: boolean;
  /** Every draw gives 0: the smallest face. */
  ones?: boolean;
  error?: string;
  vars?: Record<string, string | number>;
}

const file = JSON.parse(fs.readFileSync(new URL('./fixtures/notation-cases.json', import.meta.url), 'utf8')) as {
  names: Record<string, string | number>;
  cases: Case[];
};

/** The message a key of the file stands for: `error.divZero` is the code `divZero`. */
const messageOf = (key: string, vars?: Record<string, unknown>): DiceMessage => (message as (code: string, vars?: Record<string, unknown>) => DiceMessage)(key.replace(/^(error|result)\./, ''), vars);

/** The expected error: a `vars.message` that is a key is a message too. */
function expectedError(key: string, vars: Record<string, string | number> = {}): DiceMessage {
  const filled: Record<string, unknown> = { ...vars };
  if (typeof filled.message === 'string' && filled.message.startsWith('error.')) filled.message = messageOf(filled.message);
  return messageOf(key, filled);
}

/**
 * The random source of a case: one draw for each value of `dice`. For a die of
 * `n` faces, the face `v` comes from `(v - 0.5) / n`; for a Fate die, from
 * `(v + 1.5) / 3`. It fails when a draw is missing and counts the ones left.
 */
function scripted(c: Case): { random: () => number; left: () => number } {
  const queue: number[] = [];
  for (const [faces, ...values] of c.dice ?? []) {
    for (const v of values) queue.push(faces === 'F' ? (v + 1.5) / 3 : (v - 0.5) / faces);
  }
  // A formula that fails because of a limit draws until it stops; its draws are not scripted.
  const free = c.ones === true || (c.error !== undefined && c.dice === undefined);
  let next = 0;
  return {
    random: () => {
      if (free) return 0;
      if (next >= queue.length) throw new Error(`the formula asked for draw ${next + 1} and the case has only ${queue.length}`);
      return queue[next++];
    },
    left: () => (free ? 0 : queue.length - next),
  };
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9;

function check(c: Case): void {
  const { random, left } = scripted(c);
  const names = c.names ? file.names : {};
  const request = { average: c.average, random, resolve: resolver(names) };
  const where = `${c.group}: ${c.formula}`;

  let failure: DiceMessage | null = null;
  let outcome: ReturnType<typeof rollFormula> | null = null;
  try {
    outcome = rollFormula(c.formula, request);
  } catch (e) {
    if (!(e instanceof DiceError)) throw new Error(`${where}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    failure = e.detail;
  }

  if (c.error !== undefined) {
    assert.deepEqual(failure, expectedError(c.error, c.vars), `${where}: wrong error`);
    assert.equal(outcome, null, `${where}: it should fail`);
  } else {
    assert.equal(failure, null, `${where}: failed with "${failure?.text}"`);
  }
  assert.equal(left(), 0, `${where}: ${left()} scripted dice were not used`);
  if (c.error !== undefined || outcome === null) return;

  const expected = c.list ?? (c.value === undefined ? [] : [c.value]);
  const actual =
    outcome.value.kind === 'list'
      ? outcome.value.items.map((item) => (item.value.kind === 'number' ? item.value.value : NaN))
      : outcome.value.kind === 'number'
        ? [outcome.value.value]
        : [NaN];
  assert.equal(outcome.value.kind === 'list', c.list !== undefined, `${where}: ${c.list ? 'it should be a list' : 'it should be a single value'}`);
  assert.equal(actual.length, expected.length, `${where}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  actual.forEach((value, i) => assert.ok(close(value, expected[i]), `${where}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`));

  if (c.breakdown !== undefined) assert.equal(outcome.breakdown, c.breakdown, `${where}: wrong breakdown`);
  if (c.highlight !== undefined) assert.equal(outcome.highlight, c.highlight, `${where}: wrong highlight`);
  assert.deepEqual(outcome.notes, (c.notes ?? []).map((key) => messageOf(key)), `${where}: wrong notes`);
  assert.equal(outcome.average, c.average === true, `${where}: wrong average flag`);

  const items = outcome.value.kind === 'list' ? outcome.value.items : null;
  const highlights = items ? items.map((item) => item.highlight) : [outcome.highlight];
  assert.deepEqual(highlights, c.itemHighlights ?? highlights.map(() => c.highlight ?? null), `${where}: wrong highlight of the items`);
  const labels = items ? items.map((item) => item.label) : [];
  assert.deepEqual(labels, c.labels ?? labels.map(() => undefined), `${where}: wrong labels`);
}

test('every case of the file runs, in every group', () => {
  assert.equal(file.cases.length, 249);
  assert.equal(new Set(file.cases.map((c) => c.group)).size, 19);
});

for (const c of file.cases) {
  test(`${c.group}: ${c.formula}${c.error ? ` fails with ${c.error}` : ''}`, () => check(c));
}

// Distribution: every face comes up about the same number of times.

test('the faces of 1d6 come up evenly in 60,000 rolls', () => {
  const seen = new Map<number, number>();
  for (let i = 0; i < 60_000; i++) {
    const { value } = rollFormula('1d6', { random: Math.random });
    assert.equal(value.kind, 'number');
    if (value.kind === 'number') seen.set(value.value, (seen.get(value.value) ?? 0) + 1);
  }
  assert.deepEqual([...seen.keys()].sort(), [1, 2, 3, 4, 5, 6]);
  for (const [face, times] of seen) assert.ok(times >= 9500 && times <= 10_500, `the face ${face} came up ${times} times`);
});

test('the faces of 1dF come up evenly in 60,000 rolls', () => {
  const seen = new Map<number, number>();
  for (let i = 0; i < 60_000; i++) {
    const { value } = rollFormula('1dF', { random: Math.random });
    assert.equal(value.kind, 'number');
    if (value.kind === 'number') seen.set(value.value, (seen.get(value.value) ?? 0) + 1);
  }
  assert.deepEqual([...seen.keys()].sort(), [-1, 0, 1]);
  for (const [face, times] of seen) assert.ok(times >= 19_300 && times <= 20_700, `the face ${face} came up ${times} times`);
});

// Details the cases do not reach

test('a total of -0 is shown as 0', () => {
  const { value } = rollFormula('-0');
  assert.ok(value.kind === 'number' && Object.is(value.value, 0));
});

test('the limit of dice also holds for an average and for a calculated quantity', () => {
  const tooMany = english('error.tooManyDice', { max: 10_000 });
  assert.throws(() => rollFormula('10001d6', { average: true }), { message: tooMany });
  assert.throws(() => rollFormula('(5000*3)d6', { random: () => 0 }), { message: tooMany });
  assert.doesNotThrow(() => rollFormula('10000d6', { random: () => 0 }));
});

test('the target of a success is rolled after the dice, once for the written die', () => {
  // 5d6>(1d6): the five dice come first, then the target die (4), which every die is compared with.
  const random = ((values: number[]) => () => values.shift() ?? NaN)([2.5 / 6, 1.5 / 6, 4.5 / 6, 3.5 / 6, 3.5 / 6, 3.5 / 6]);
  const { value, breakdown } = rollFormula('5d6>(1d6)', { random });
  assert.equal(breakdown, '[3, 2, 5*, 4*, 4*]');
  assert.deepEqual(value, { kind: 'number', value: 3 });
});

test('the Roll20 notation rolls a target once for all the dice, and the Dice Roller one for each die', () => {
  const count = (formula: string, notation: 'roll20' | 'diceroller') => {
    let draws = 0;
    rollFormula(formula, { random: () => (draws++, 0.5) }, notation);
    return draws;
  };
  assert.equal(count('4d6>(1d6)', 'roll20'), 5);
  assert.equal(count('4d6>1d6', 'diceroller'), 8);
  assert.equal(count('4d6>3', 'diceroller'), 4);
});

// Groups and names: details the cases do not reach

test('a group keeps and discards with the average, and the discarded die shows its mark', () => {
  const { value, breakdown } = rollFormula('{2d6}kh1', { average: true });
  assert.deepEqual(value, { kind: 'number', value: 3.5 });
  assert.equal(breakdown, '{[3.5, 3.5d]}');
});

test('a group over a saved formula discards the dice of that formula', () => {
  const resolve = resolver({ forte: '2d6' });
  const random = ((values: number[]) => () => values.shift() ?? NaN)([1.5 / 6, 5.5 / 6]);
  const { value, breakdown } = rollFormula('{forte}kh1', { random, resolve });
  assert.deepEqual(value, { kind: 'number', value: 6 });
  assert.equal(breakdown, '{[2d, 6]}');
});

test('a saved formula that is a calculation goes in parentheses only next to an operator', () => {
  const resolve = resolver({ soma: '2+3' });
  assert.equal(rollFormula('soma', { resolve }).breakdown, '2+3');
  assert.equal(rollFormula('(soma)', { resolve }).breakdown, '(2+3)');
  assert.equal(rollFormula('{soma}', { resolve }).breakdown, '{2+3}');
  assert.equal(rollFormula('soma*2', { resolve }).breakdown, '(2+3)*2');
  assert.equal(rollFormula('-soma', { resolve }).breakdown, '-(2+3)');
});

test('a saved formula that is only another name is as much a calculation as that name', () => {
  const resolve = resolver({ a: 'b', b: '2+3' });
  assert.equal(rollFormula('a', { resolve }).breakdown, '2+3');
  assert.equal(rollFormula('a*2', { resolve }).breakdown, '(2+3)*2');
});

test('names can go ten levels deep, and the eleventh is a self reference', () => {
  const names: Record<string, string> = {};
  for (let i = 1; i <= 11; i++) names[`n${i}`] = i === 11 ? '5' : `n${i + 1}`;
  const resolve = resolver(names);
  assert.deepEqual(rollFormula('n2', { resolve }).value, { kind: 'number', value: 5 });
  assert.throws(() => rollFormula('n1', { resolve }), { message: english('error.selfRef', { name: 'n11' }) });
});

test('each saved formula used counts as a die toward the limit', () => {
  const resolve = resolver({ um: '1' });
  const formula = Array.from({ length: 10_001 }, () => 'um').join('+');
  assert.throws(() => rollFormula(formula, { resolve }), { message: english('error.tooLong', { max: 1000 }) });
  const ok = Array.from({ length: 250 }, () => 'um').join('+');
  assert.deepEqual(rollFormula(ok, { resolve }).value, { kind: 'number', value: 250 });
});

test('an error that is not in the reading of a saved formula comes out as it is', () => {
  const resolve = resolver({ zero: '1/0' });
  assert.throws(() => rollFormula('zero', { resolve }), { message: english('error.divZero') });
});
