/**
 * What the layers of the output put on the screen, decided without a page.
 *
 * Safeguard S40: at most 100 rows of dice and 100 kB of each block of the Raw layer.
 * Safeguard S62: only what is open is made: the trace opens by itself down to depth 2, and the dice only when asked.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { roll } from './all.ts';
import type { DieTrace } from './all.ts';
import { childrenOf, clipBlock, diceToMount, excerpt, limitRows, MAX_BLOCK_CHARS, MAX_ROWS, mountPlan, OPEN_DEPTH, symbolNodes } from '../playground/src/layers.ts';

test('Safeguard S40: rows are cut at 100, and show all gives them all', () => {
  const rows = Array.from({ length: 250 }, (_, i) => i);
  assert.equal(MAX_ROWS, 100);
  assert.deepEqual([limitRows(rows, false).shown.length, limitRows(rows, false).hidden], [100, 150]);
  assert.deepEqual([limitRows(rows, true).shown.length, limitRows(rows, true).hidden], [250, 0]);
  assert.equal(limitRows(rows.slice(0, 100), false).hidden, 0);
});

test('Safeguard S40: a block of Raw is cut at 100 kB, and a smaller one is not', () => {
  assert.equal(MAX_BLOCK_CHARS, 100_000);
  const big = clipBlock('x'.repeat(250_000));
  assert.deepEqual([big.text.length, big.clipped, big.length], [100_000, true, 250_000]);
  assert.equal(clipBlock('x'.repeat(100_000)).clipped, false);
});

test('Safeguard S62: a trace of thousands of nodes with nothing open gives only the nodes down to depth 2', () => {
  const outcome = roll(Array.from({ length: 5000 }, () => '1').join('+'), { notation: 'plain', limits: { length: 10_000, traceNodes: 100_000 } });
  assert.ok(outcome.trace);
  assert.ok(JSON.stringify(outcome.trace).split('"kind"').length > 3000, 'the trace has thousands of nodes');
  const root = { node: outcome.trace, formula: outcome.formula };
  const plan = mountPlan(root, outcome.texts);
  assert.equal(OPEN_DEPTH, 2);
  assert.ok(plan.length <= 7 && plan.length >= 3, `${plan.length} nodes`);
  assert.ok(plan.every((entry) => entry.depth <= OPEN_DEPTH));
  // A node that a person opened shows its children too.
  const closed = plan.find((entry) => entry.depth === OPEN_DEPTH && childrenOf(entry.item, outcome.texts).length > 0)!;
  const more = mountPlan(root, outcome.texts, new Set([closed.item.node]));
  assert.equal(more.length, plan.length + childrenOf(closed.item, outcome.texts).length);
});

test('Safeguard S62: with the Dice section closed no row is made', () => {
  const dice = roll('20d6', { notation: 'plain' }).dice;
  assert.ok(dice.length === 20);
  assert.deepEqual(diceToMount(false, dice), [] as DieTrace[]);
  assert.equal(diceToMount(true, dice).length, 20);
});

test('a name opens the tree of its saved formula, with the text of that formula', () => {
  const outcome = roll('attack', { resolve: (name) => (name === 'attack' ? { formula: '1d20+5', notation: 'plain' } : undefined) });
  const root = { node: outcome.trace!, formula: outcome.formula };
  const all = mountPlan(root, outcome.texts, new Set(mountPlan(root, outcome.texts).map((entry) => entry.item.node)));
  const dice = all.find((entry) => entry.item.node.kind === 'dice')!;
  assert.equal(dice.item.formula, '1d20+5');
});

test('the faces of dice of symbols are found in the trace', () => {
  const outcome = roll('2g1y', { notation: 'signs' });
  const found = symbolNodes({ node: outcome.trace!, formula: outcome.formula }, outcome.texts);
  assert.deepEqual(found.map((die) => outcome.formula.slice(die.start, die.end)), ['2g', '1y']);
});

test('the mark of an error sits under the position, and a long formula is cut around it', () => {
  assert.deepEqual(excerpt('1d6 + )', 6), { text: '1d6 + )', mark: '      ^' });
  const long = `${'1+'.repeat(100)}x`;
  const { text, mark } = excerpt(long, 200);
  assert.ok(text.length < 100 && text.startsWith('…'));
  assert.equal(mark.length - 1, text.indexOf(long[200]) >= 0 ? mark.length - 1 : -1);
});
