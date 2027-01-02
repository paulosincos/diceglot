/**
 * The small pieces every part of the evaluator uses: numbers, the conditions
 * of the targets, and the dice of several results.
 */
import { message } from '../messages.ts';
import type { DiceMessage } from '../messages.ts';
import { countNodes } from '../ast.ts';
import type { Formula, FormulaNode, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { ItemValue } from '../types.ts';
import { outOfSteps } from './host.ts';
import { withPlan } from './outside.ts';
import { branch, NOT_IN_TREE } from './trace.ts';
import type { Side } from './trace.ts';
import type { Cond, Die, Evaluated, Run, Scope } from './types.ts';

// The work of a roll

/** Adds `amount` steps of work; past the limit, the roll stops (Safeguard S19, docs/safeguards.md). */
export function spendSteps(run: Run, amount = 1): void {
  run.steps += amount;
  if (run.steps > run.limits.steps) throw outOfSteps(run);
}

/**
 * The work of a step that goes over `count` dice, or over the pieces of a group: half a step for each, rounded up, because
 * to look at a die costs less than to make one (Safeguard S19, docs/safeguards.md).
 */
export function spendPass(run: Run, count: number): void {
  spendSteps(run, Math.ceil(count / 2));
}

/** Adds a note to the roll, once: a function in a `repeat`, and a saved formula, may give the same one many times. */
export function addNote(run: Run, note: DiceMessage): void {
  if (!run.notes.some((known) => known.text === note.text)) run.notes.push(note);
}

/** Counts the nodes of a tree that was read, the first time this roll sees it: a tree that comes again from the memo costs nothing more. */
export function chargeRead(run: Run, formula: Formula): void {
  if (run.charged.has(formula)) return;
  run.charged.add(formula);
  spendSteps(run, formula.size ?? countNodes(formula.node));
}

// Numbers and arithmetic

export const numberValue = (value: number): ItemValue => ({ kind: 'number', value });

/** The number of a result; anything else cannot be used in a calculation. */
export function numeric(item: RolledItem): number {
  if (item.value.kind !== 'number') throw new DiceError(message('notNumber'));
  return item.value.value;
}

/**
 * The total of a calculation that has no unit a group could discard: it is the same whatever the group does, so it is
 * a plain value. Safeguard S23 (docs/safeguards.md): this function lives here, outside the code that builds the
 * result, because a closure made there would keep every tree it was made from alive for the rest of the roll
 * (V8 puts the variables a closure captures in one context for all the closures of the call).
 */
export function fixedTotal(value: number): () => number {
  return () => value;
}

/** A result that is a plain number. The caller gives it a `trace` when the number is a node of the tree. */
export function plainNumber(value: number): Evaluated {
  return {
    items: [{ value: numberValue(value), dice: [] }],
    pool: { terms: [], total: () => value, parts: 'value' },
    trace: null,
    nodes: 1,
  };
}

/**
 * A value for a place that takes a single number: a quantity, faces or a target.
 * Its dice stay out of the result, and out of the highlight unless `record` says so.
 * For the trace, `level` is the level of the node, and `side` collects it as the `slot` of the term that asked for it. A number written in the
 * formula is no node of the tree: the term shows it as its own field, so it is not collected.
 */
export function numberOf(node: FormulaNode, scope: Scope, record = false, level = NOT_IN_TREE, side: Side | null = null, slot: 'count' | 'faces' | 'targets' = 'targets'): number {
  const collected = side !== null && node.type !== 'number';
  const alone: Scope = { run: scope.run, text: scope.text, snippets: [], rules: scope.rules, terms: record ? scope.terms : [] };
  const evaluated = scope.run.evaluate(node, withPlan(alone, node), false, collected ? level : NOT_IN_TREE);
  if (collected) {
    side.nodes += evaluated.nodes;
    if (side.keep) {
      if (slot === 'targets') side.targets.push(branch(evaluated));
      else side[slot] = branch(evaluated);
    }
  }
  const { items } = evaluated;
  if (items.length !== 1) throw new DiceError(message('listHere'));
  return numeric(items[0]);
}

// Conditions

/** What each comparison says of the value of a die and the number of the condition. */
const COMPARE: Readonly<Record<Cond['op'], (value: number, wanted: number) => boolean>> = {
  '=': (value, wanted) => value === wanted,
  '!=': (value, wanted) => value !== wanted,
  '>': (value, wanted) => value > wanted,
  '>=': (value, wanted) => value >= wanted,
  '<': (value, wanted) => value < wanted,
  '<=': (value, wanted) => value <= wanted,
  never: () => false,
};

export const matches = (cond: Cond, value: number): boolean => COMPARE[cond.op](value, cond.value);

export const some = (conds: readonly Cond[], value: number): boolean => conds.some((cond) => matches(cond, value));

/** The score of a die in a count: a success is worth 1 and a failure -1; a value that is both is worth 0, or what `onBoth` says. */
export function scoreOf(hits: readonly Cond[], misses: readonly Cond[], onBoth: 'both' | 'failure' | 'success'): (value: number) => number {
  if (onBoth === 'success') return (value) => (some(hits, value) ? 1 : some(misses, value) ? -1 : 0);
  return (value) => (onBoth === 'failure' ? (some(misses, value) ? -1 : some(hits, value) ? 1 : 0) : (some(hits, value) ? 1 : 0) - (some(misses, value) ? 1 : 0));
}

/** The targets rolled together, in the order they were written. `level` and `side` are those of the term the targets belong to (`level` is the level of the term, as a target is an element of a list). */
export function rollTargets(targets: readonly Target[], scope: Scope, level = NOT_IN_TREE, side: Side | null = null): Map<Target, Cond> {
  const rolled = new Map<Target, Cond>();
  for (const target of [...targets].sort((a, b) => a.start - b.start)) rolled.set(target, { op: target.op, value: numberOf(target.value, scope, false, level, side) });
  return rolled;
}

export function rolledTarget(rolled: ReadonlyMap<Target, Cond>, target: Target): Cond {
  const cond = rolled.get(target);
  if (!cond) throw new Error('A target was not rolled.');
  return cond;
}

// Dice

/** The dice of several results, each once and in order. */
export function uniqueDice(lists: readonly (readonly RolledDie[])[]): Die[] {
  const seen = new Set<RolledDie>();
  const out: Die[] = [];
  for (const list of lists) {
    for (const die of list) {
      if (seen.has(die)) continue;
      seen.add(die);
      out.push(die as Die);
    }
  }
  return out;
}
