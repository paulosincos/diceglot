/**
 * What a result has besides its value and how it was rolled: `ok`, `formula`,
 * `notation`, `comment`, `total`, `totals` and `text`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { renderCalls } from '../src/evaluator/breakdown.ts';
import { check, random, tryRoll } from './all.ts';
import type { Outcome, RollOptions } from './all.ts';
import { faces, fields, resolver } from './helpers.ts';

/** Rolls and gives the outcome; the roll has to work. */
function rolled(formula: string, options: RollOptions = {}): Outcome {
  const result = tryRoll(formula, options);
  assert.ok(result.ok, result.ok ? '' : result.error.text);
  return result;
}

/** A source with the faces of one die, in order. */
const seq = (sides: number, ...values: number[]) => random.sequence(faces(sides, ...values));

test('text is the formula, how it was rolled and the value, and the middle goes away when it says nothing new', () => {
  assert.equal(rolled('2d6+3', { random: seq(6, 4, 2) }).text, '2d6+3 = [4, 2]+3 = 9');
  assert.equal(rolled('1+2').text, '1+2 = 3');
  assert.equal(rolled('dex+1', { resolve: resolver({ dex: 2 }) }).text, 'dex+1 = 2+1 = 3');
  assert.equal(rolled('repeat(3, 1d6)', { random: seq(6, 1, 3, 5) }).text, 'repeat(3, 1d6) = repeat(3, [1]; [3]; [5]) = 1, 3, 5');
  });

test('text of signs dice counts each symbol with its name, and symbolName is not asked again for a symbol it named', () => {
  const asked: string[] = [];
  const symbolName = (symbol: string): string => {
    asked.push(symbol);
    return `<${symbol}>`;
  };
  const out = rolled('1g1y', { notation: 'signs', random: random.sequence([...faces(6, 5), ...faces(4, 4)]), symbolName });
  assert.equal(out.text, '1g1y = [<sun> + <moon>][<star>] = 2 <sun>, 1 <moon>, 1 <star>');
  // The roll asked once for each symbol on a face, and the line of text asked for no more.
  assert.deepEqual(asked, ['sun', 'moon', 'star']);
});

test('text of a tally with the English names, in the order of the result', () => {
  const out = rolled('2g1y', { notation: 'signs', random: random.sequence([...faces(6, 3, 5), ...faces(4, 4)]) });
  assert.equal(out.text, '2g1y = [2 Sun, Sun + Moon][Star] = 4 Sun, 1 Moon, 1 Star');
});

test('text of a list names each result by its label', () => {
  const out = rolled('each({1d20[Atk], 2d6[Dano]})', { random: random.sequence([...faces(20, 10), ...faces(6, 3, 4)]) });
  assert.equal(out.value.kind, 'list');
  assert.ok(out.text.endsWith(' = Atk: 10, Dano: 7'), out.text);
});

test('the comment is the free text after a plain formula, without the marks that start it', () => {
  assert.equal(rolled('1d20+5 Initiative', { random: seq(20, 12) }).comment, 'Initiative');
  assert.equal(rolled('1d20+5: Attack', { random: seq(20, 12) }).comment, 'Attack');
  assert.equal(rolled('1d20+5, Attack', { random: seq(20, 12) }).comment, 'Attack');
  assert.equal(rolled('1d20+5 \\ Attack', { random: seq(20, 12) }).comment, 'Attack');
  assert.equal(rolled('1d20+5 ;. Attack  ', { random: seq(20, 12) }).comment, 'Attack');
  assert.equal(rolled('1d20+5', { random: seq(20, 12) }).comment, null);
  assert.equal(rolled('1d20+5 : ', { random: seq(20, 12) }).comment, null);
  // The breakdown keeps the free text; the line of text puts it at the end.
  const out = rolled('1d20+5 Initiative', { random: seq(20, 12) });
  assert.equal(out.breakdown, '[12]+5 Initiative');
  assert.equal(out.text, '1d20+5 = [12]+5 = 17 (Initiative)');
});

test('the Dice Roller and the signs notations have no free text: the comment is null', () => {
  assert.equal(rolled('2d6', { notation: 'obsidiandiceroller', random: seq(6, 1, 2) }).comment, null);
  assert.equal(rolled('2g1y', { notation: 'signs', random: random.sequence([...faces(6, 1, 1), ...faces(4, 1)]) }).comment, null);
  assert.ok(!tryRoll('2g1y Attack', { notation: 'obsidiandiceroller' }).ok);
});

test('ok, formula and notation: the formula as given and the notation that read it, also with auto', () => {
  const out = rolled(' 2d6 + 3 ', { random: seq(6, 4, 2) });
  assert.equal(out.ok, true);
  assert.equal(out.formula, ' 2d6 + 3 ');
  assert.equal(out.notation, 'plain');
  assert.equal(out.text, '2d6 + 3 = [4, 2] + 3 = 9');
  assert.equal(rolled('2d6', { notation: 'obsidiandiceroller', random: seq(6, 4, 2) }).notation, 'obsidiandiceroller');
  assert.equal(rolled('2g1y', { notation: 'auto', random: random.sequence([...faces(6, 1, 1), ...faces(4, 1)]) }).notation, 'signs');
  assert.equal(rolled('2d6', { notation: 'auto', random: seq(6, 1, 2) }).notation, 'plain');
});

test('a failure has ok false and the notation, and check says the notation it chose', () => {
  const failed = tryRoll('2d6+', { notation: 'auto' });
  assert.ok(!failed.ok);
  assert.equal(failed.notation, 'plain');
  const signs = tryRoll('2g1', { notation: 'auto' });
  assert.ok(!signs.ok);
  assert.equal(signs.notation, 'plain');
  assert.deepEqual(check('2d6', { notation: 'auto' }), { ok: true, end: 3, notation: 'plain' });
  assert.deepEqual(check('2g1y', { notation: 'auto' }), { ok: true, end: 4, notation: 'signs' });
  const bad = check('2d6+', { notation: 'obsidiandiceroller' });
  assert.ok(!bad.ok && bad.notation === 'obsidiandiceroller');
  // The failure of a roll, and not of the reading, has the notation of the formula of the roll, even when a saved formula of another notation failed.
  const resolve = () => ({ formula: '1/0', notation: 'obsidiandiceroller' as const });
  const inside = tryRoll('x+1', { notation: 'plain', resolve });
  assert.ok(!inside.ok && inside.notation === 'plain');
});

test('total is the number of a result of one number, and totals the numbers of the result', () => {
  const one = rolled('2d6+3', { random: seq(6, 4, 2) });
  assert.equal(one.total, 9);
  assert.deepEqual(one.totals, [9]);
  const list = rolled('repeat(3, 1d6)', { random: seq(6, 1, 3, 5) });
  assert.equal(list.total, null);
  assert.deepEqual(list.totals, [1, 3, 5]);
  const labeled = rolled('each({1d6[a], 2d4[b]})', { random: random.sequence([...faces(6, 3), ...faces(4, 2, 2)]) });
  assert.equal(labeled.total, null);
  assert.deepEqual(labeled.totals, [3, 4]);
  const table = rolled('[[T]]', { table: () => ({ pick: () => ({ text: 'Orc' }) }), random: seq(6, 1) });
  assert.equal(table.total, null);
  assert.deepEqual(table.totals, []);
  const tally = rolled('1g', { notation: 'signs', random: random.sequence(faces(6, 2)) });
  assert.equal(tally.total, null);
  assert.deepEqual(tally.totals, []);
});

test('a result gives the value, the breakdown, the highlight, the notes and the average', () => {
  const out = rolled('4d6kh3', { random: seq(6, 1, 3, 5, 1) });
  assert.deepEqual(fields(out), { value: { kind: 'number', value: 9 }, breakdown: '[1, 3, 5, 1d]', highlight: 'min', notes: [], average: false });
});

test('the detail of a roll is put together once (renderCalls): free text, repeat and a saved formula with a die', () => {
  const resolve = resolver({ x: '1d6' });
  for (const [formula, options] of [
    ['1d20+5: Attack', {}],
    ['repeat(3, 1d6)', {}],
    ['x+1', { resolve }],
    ['[[2d6]]+1', {}],
    ['{3d6}kh2+x', { resolve }],
  ] as [string, RollOptions][]) {
    renderCalls.count = 0;
    rolled(formula, { random: seq(6, 1, 2, 3, 4, 5, 6, 1, 2, 3), ...options });
    assert.equal(renderCalls.count, 1, formula);
  }
});
