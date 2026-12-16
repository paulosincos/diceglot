/**
 * The small pieces every part of the evaluator uses: numbers, the conditions
 * of the targets, and the dice of several results.
 */
import { message } from '../messages.ts';
import type { BinaryOp, Node, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { ItemValue } from '../types.ts';
import type { Cond, Die, Evaluated, Scope } from './types.ts';

// Numbers and arithmetic

export const numberValue = (value: number): ItemValue => ({ kind: 'number', value });

/** The number of a result; anything else cannot be used in a calculation. */
export function numeric(item: RolledItem): number {
  if (item.value.kind !== 'number') throw new DiceError(message('notNumber'));
  return item.value.value;
}

export function arith(op: BinaryOp, a: number, b: number, finite: boolean): number {
  let result: number;
  switch (op) {
    case '+':
      result = a + b;
      break;
    case '-':
      result = a - b;
      break;
    case '*':
      result = a * b;
      break;
    case '/':
      if (b === 0) throw new DiceError(message('divZero'));
      result = a / b;
      break;
    case '%':
      if (b === 0) throw new DiceError(message('divZero'));
      result = a % b;
      break;
    default:
      result = Math.pow(a, b);
  }
  if (finite && !Number.isFinite(result)) throw new DiceError(message('notFinite'));
  return result;
}

export function plainNumber(value: number): Evaluated {
  return {
    items: [{ value: numberValue(value), dice: [] }],
    pool: { terms: [], total: () => value, parts: 'value' },
  };
}

/**
 * A value for a place that takes a single number: a quantity, faces or a target.
 * Its dice stay out of the result, and out of the highlight unless `record` says so.
 */
export function numberOf(node: Node, scope: Scope, record = false): number {
  const { items } = scope.run.evaluate(node, { run: scope.run, text: scope.text, snippets: [], rules: scope.rules, terms: record ? scope.terms : [] });
  if (items.length !== 1) throw new DiceError(message('listHere'));
  return numeric(items[0]);
}

// Conditions

export function matches(cond: Cond, value: number): boolean {
  switch (cond.op) {
    case '=':
      return value === cond.value;
    case '!=':
      return value !== cond.value;
    case '>':
      return value > cond.value;
    case '>=':
      return value >= cond.value;
    case '<':
      return value < cond.value;
    case '<=':
      return value <= cond.value;
    default:
      return false;
  }
}

export const some = (conds: readonly Cond[], value: number): boolean => conds.some((cond) => matches(cond, value));

/** The score of a die in a count: a success is worth 1 and a failure -1; with `exclusive`, a failure wins. */
export function scoreOf(hits: readonly Cond[], misses: readonly Cond[], exclusive: boolean): (value: number) => number {
  return (value) => (exclusive ? (some(misses, value) ? -1 : some(hits, value) ? 1 : 0) : (some(hits, value) ? 1 : 0) - (some(misses, value) ? 1 : 0));
}

/** The targets rolled together, in the order they were written. */
export function rollTargets(targets: readonly Target[], scope: Scope): Map<Target, Cond> {
  const rolled = new Map<Target, Cond>();
  for (const target of [...targets].sort((a, b) => a.start - b.start)) rolled.set(target, { op: target.op, value: numberOf(target.value, scope) });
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
