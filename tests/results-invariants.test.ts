/**
 * What is true of the result of every formula of the fixtures: it is plain JSON,
 * its shortcuts agree with its value, its dice and trace point to each other
 * and to the right places, the draws roll it again, and the trace keeps within
 * its limits. The formulas are made at random (`tests/formulas.ts`).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { check, DiceError, formatNumber, random, roll } from './all.ts';
import type { ItemValue, Outcome, ResultValue, RollOptions, TraceNode } from './all.ts';
import { EXTENDED, functions, generate, modifiers, resolve, table } from './formulas.ts';
import { levelsOf, unnamed } from './helpers.ts';

/** The formulas made at random for a notation, once each, and the ones written for `plain`. */
const formulasOf = (notation: string): string[] => [...new Set([...generate(8000, 20261222).filter((made) => made.notation === notation).map((made) => made.formula), ...(notation === 'plain' ? EXTENDED : [])])];

/** The English names of the symbols, which `text` uses when `symbolName` is not given. */
const ENGLISH: Record<string, string> = { sun: 'Sun', cloud: 'Cloud', moon: 'Moon', star: 'Star', storm: 'Storm' };

function itemText(value: ItemValue): string {
  if (value.kind === 'number') return formatNumber(value.value);
  if (value.kind === 'text') return value.text;
  return value.items.map((entry) => `${entry.count} ${ENGLISH[entry.symbol]}`).join(', ');
}

/** The value as the end of `text` shows it. */
function valueText(value: ResultValue): string {
  if (value.kind !== 'list') return itemText(value);
  return value.items.map((item) => (item.label !== undefined ? `${item.label}: ` : '') + itemText(item.value)).join(', ');
}

/** What is left of a piece of the formula next to the root once the spaces, the labels (`[...]`, even one that is not closed), the braces and a `+` are taken out. */
const aside = (text: string): string => text.replace(/\[[^\]]*\]?|[\s{}+]/g, '');

/** The checks on one result. */
function invariants(formula: string, options: RollOptions, out: Outcome, recorded: readonly number[], traceNodes: number): void {
  const where = `${formula} (${options.notation})`;
  // 1. Plain JSON: nothing is lost, and nothing is undefined or -0.
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out, where);

  // 2. total and totals.
  if (out.value.kind === 'number') {
    assert.equal(out.total, out.value.value, where);
    assert.deepEqual(out.totals, [out.total], where);
  } else {
    assert.equal(out.total, null, where);
  }

  // 3. The end of text.
  const shown = valueText(out.value);
  if (out.comment !== null) assert.ok(out.text.endsWith(` (${out.comment})`), where);
  else if (shown !== '') assert.ok(out.text.endsWith(shown), `${where}: ${out.text}`);

  // 4. Ids and references.
  assert.deepEqual(
    out.dice.map((die) => die.id),
    out.dice.map((_, i) => i),
    where,
  );
  for (const die of out.dice) assert.ok(die.from === null || die.from < die.id, `${where}: from`);
  assert.equal(new Set(out.texts).size, out.texts.length, `${where}: texts repeat`);
  assert.ok(out.trace, where);
  const nodes = levelsOf(out.trace);
  const known = (id: number): boolean => Number.isInteger(id) && id >= 0 && id < out.dice.length;
  const formulas = (node: TraceNode): { text: number }[] => ('formula' in node && node.formula ? [node.formula] : []);
  for (const { node } of nodes) {
    if (node.kind === 'dice') for (const ref of node.dice) assert.ok(known(ref.id), `${where}: DieRef`);
    if (node.kind === 'call') for (const ref of node.dice) assert.ok(known(ref.id), `${where}: DieRef`);
    if (node.kind === 'group') for (const unit of node.units) for (const id of unit.dice) assert.ok(known(id), `${where}: unit`);
    for (const f of formulas(node)) assert.ok(Number.isInteger(f.text) && f.text >= 0 && f.text < out.texts.length, `${where}: TraceFormula.text`);
    if (node.kind === 'table') assert.ok(Number.isInteger(node.cell) && node.cell >= 0 && node.cell < out.texts.length, `${where}: cell`);
  }

  // 5. The last face drawn for a die is its natural face, unless an average drew none or `!!` added the faces.
  if (!out.average && !formula.includes('!!')) {
    for (const die of out.dice) {
      assert.ok(die.rolls.length >= 1, `${where}: rolls`);
      assert.equal(die.rolls.at(-1), die.natural, `${where}: natural`);
    }
  }

  // 6. The draws are the numbers the source gave.
  assert.deepEqual(out.draws, recorded, where);

  // 7. Replay.
  const again = roll(formula, { ...options, random: random.sequence(out.draws) });
  assert.deepEqual(unnamed(again), unnamed(out), `${where}: replay`);

  // 8. The root of the trace is the formula without what the tree leaves out around any node: spaces, the `[label]`s and
  // the braces that only group in the Dice Roller notation and a sign `+` that starts the formula (`{5}d1`, `{2d6}`, `+3`).
  const checked = check(formula, options);
  assert.ok(checked.ok, where);
  const root = out.trace;
  assert.ok(root.kind !== 'omitted', where);
  assert.equal(aside(formula.slice(0, root.start)), '', `${where}: before the root`);
  assert.ok(root.end <= checked.end, `${where}: root ${root.end} past ${checked.end}`);
  assert.equal(aside(formula.slice(root.end, checked.end)), '', `${where}: after the root`);

  // 9. The tree keeps within its limits.
  const shownNodes = nodes.filter((level) => level.node.kind !== 'omitted');
  assert.ok(shownNodes.length <= traceNodes, `${where}: ${shownNodes.length} nodes`);
  for (const level of nodes) if (level.node.kind === 'omitted') assert.ok(level.parent !== null && level.parent.kind !== 'omitted', `${where}: omitted`);
  assert.ok(Math.max(...nodes.map((level) => level.level)) <= 1000, `${where}: depth`);

  // 10. The thrown dice: each one is in one die of the result, and none is left out but the explosions of `!!` that a reroll
  // took away and the signs dice of a saved formula. An average, and a die of one face, throw nothing.
  const thrown = out.dice.flatMap((die) => die.thrownIds);
  assert.equal(new Set(thrown).size, thrown.length, `${where}: a thrown die is in two dice`);
  if (out.average) assert.equal(thrown.length, 0, `${where}: thrown dice in an average`);
  else for (const die of out.dice) if (die.min < die.max) assert.ok(die.thrownIds.length > 0, `${where}: a die that nobody threw`);
  if (!formula.includes('!!') && out.texts.length === 0) assert.deepEqual([...thrown].sort((a, b) => a - b), thrown.map((_, i) => i), `${where}: numbers`);
}

/** Rolls each formula with recorded sources, under a notation, and checks the results that worked. Gives how many worked. */
function run(formulas: readonly string[], notation: string, extra: RollOptions = {}): number {
  let worked = 0;
  for (const formula of formulas) {
    for (const [seed, traceNodes] of [[1, 10_000], [2, 10_000], [3, 6]] as const) {
      const recorder = random.record(random.sequence([], { then: random.seeded(seed) }));
      const options: RollOptions = { notation, resolve, table, functions: { add: functions }, modifiers: { add: modifiers }, limits: { traceNodes }, ...extra };
      let out: Outcome;
      try {
        out = roll(formula, { ...options, random: recorder });
      } catch (e) {
        // Anything else is a crash of the engine.
        if (!(e instanceof DiceError)) throw e;
        // A formula that does not roll (a mistake the fixtures want, or a name or a table it needs) has no result to check.
        break;
      }
      worked++;
      invariants(formula, options, out, recorder.draws, traceNodes);
    }
  }
  return worked;
}

test('the result of every formula of the notation plain holds the invariants', () => {
  const worked = run(formulasOf('plain'), 'plain');
  assert.ok(worked > 6000, `only ${worked} rolls worked`);
});

test('the result of every formula of the Dice Roller notation holds the invariants', () => {
  const worked = run(formulasOf('obsidiandiceroller'), 'obsidiandiceroller');
  assert.ok(worked > 4000, `only ${worked} rolls worked`);
});

test('the result of every formula holds the invariants with an average', () => {
  const worked = run(formulasOf('plain'), 'plain', { average: true });
  assert.ok(worked > 3000, `only ${worked} rolls worked`);
});

test('the result of every formula of the notation signs holds the invariants', () => {
  const worked = run(formulasOf('signs'), 'signs');
  assert.ok(worked > 1000, `only ${worked} rolls worked`);
});
