import assert from 'node:assert/strict';

import { random, roll as rollThrough } from './all.ts';
import type { DiceModifier, FunctionsConfig, ModifiersConfig, Outcome, RandomSource, Resolved, RollFunction, RollOptions, TraceNode } from './all.ts';
import { message } from '../src/messages.ts';
import type { DiceMessage } from '../src/messages.ts';

/** A result, or a failure, without the `rollId` that the engine makes: the one field that is another in each roll. */
export function unnamed(got: object): Record<string, unknown> {
  const { rollId, ...rest } = got as Record<string, unknown>;
  if (rest.ok === true) assert.ok(typeof rollId === 'string' && rollId !== '', 'every result has a rollId');
  return rest;
}

/**
 * The same, with how many thrown dice each die has in place of their numbers. For a roll with `rollDice` and one without
 * it: the first throws the explosions a round at a time and the other one die after the other, so the numbers may differ.
 */
export function unnumbered(got: object): Record<string, unknown> {
  const rest = unnamed(got);
  if (rest.ok !== true) return rest;
  return { ...rest, dice: (rest as unknown as Outcome).dice.map((die) => ({ ...die, thrownIds: die.thrownIds.length })) };
}

/** The five fields of a result that say what was rolled, without the shortcuts and the details. */
export function fields(outcome: Outcome): Pick<Outcome, 'value' | 'breakdown' | 'highlight' | 'notes' | 'average'> {
  const { value, breakdown, highlight, notes, average } = outcome;
  return { value, breakdown, highlight, notes, average };
}

/** The English text the engine gives for a message: `english('divZero')`, `english('tooManyDice', { max: 10000 })`. */
export function english(code: string, vars?: Record<string, unknown>): string {
  return (message as (code: string, vars?: Record<string, unknown>) => DiceMessage)(code, vars).text;
}

/** Random numbers that make dice with faces from `min` to `max` show these ones: each number is in the middle of the part of 0 to 1 that gives its face. */
export const ranged = (min: number, max: number, ...shown: number[]): number[] => shown.map((face) => (2 * (face - min) + 1) / (2 * (max - min + 1)));

/** The same for dice that start at 1: `faces(6, 3, 5)` is for a `2d6` that shows 3 and 5. */
export const faces = (sides: number, ...shown: number[]): number[] => ranged(1, sides, ...shown);

/** A random source that returns `values` in order and fails if it runs out (`random.sequence`). */
export function script(...parts: number[][]): RandomSource {
  return random.sequence(parts.flat());
}

/**
 * Rolls `formula` with a notation (`plain` unless told otherwise) and throws the `DiceError`
 * the engine gives, without the hint of the facade: the plain failure of the engine.
 */
export function rollFormula(formula: string, options: Omit<RollOptions, 'notation'> = {}, notation: string = 'plain'): Outcome {
  return rollThrough(formula, { notation, ...options });
}

/** A `resolve` for the plain notation: a number is worth itself, and text is a saved formula of that notation. */
export function resolver(names: Record<string, number | string>): (name: string) => Resolved | undefined {
  return (name) => {
    const found = Object.prototype.hasOwnProperty.call(names, name) ? names[name] : undefined;
    return typeof found === 'string' ? { formula: found, notation: 'plain' } : found;
  };
}

/** The functions of a call that take the place of the ones of the package: `functions: fns([...BUILT_IN, ['f', fn]])`. */
export function fns(entries: Iterable<readonly [string, RollFunction]>): FunctionsConfig {
  return { builtIns: false, add: Object.fromEntries(entries) };
}

/** The external modifiers of a call: `modifiers: mods([['twice', modifier]])`. */
export function mods(entries: Iterable<readonly [string, DiceModifier]>): ModifiersConfig {
  return { add: Object.fromEntries(entries) };
}

/** A node of the trace with its level of objects (the root is 1), as decision D51 (docs/decisions.md) counts them. */
export interface Level {
  node: TraceNode;
  level: number;
  parent: TraceNode | null;
}

/**
 * Every node of a trace, from the top, with its level of objects and its parent. A property that is the node itself
 * (`expr`, `left`, `right`, `count`, `faces`) adds 1, an element of a list (`targets[i]`, `args[i]` of a group) and `formula.root` add 2,
 * and an evaluation of an argument of a call adds 4. It walks with a list, so a deep tree is no problem.
 */
export function levelsOf(root: TraceNode): Level[] {
  const out: Level[] = [];
  const todo: Level[] = [{ node: root, level: 1, parent: null }];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    out.push(next);
    const { node, level } = next;
    const add = (child: TraceNode | null, by: number): void => {
      if (child) todo.push({ node: child, level: level + by, parent: node });
    };
    switch (node.kind) {
      case 'paren':
      case 'unary':
      case 'inline':
        add(node.expr, 1);
        break;
      case 'binary':
        add(node.right, 1);
        add(node.left, 1);
        break;
      case 'dice':
        add(node.count, 1);
        add(node.faces, 1);
        for (const target of node.targets) add(target, 2);
        break;
      case 'group':
        for (const arg of node.args) add(arg, 2);
        for (const target of node.targets) add(target, 2);
        break;
      case 'call':
        for (const arg of node.args) for (const evaluation of arg.evaluations) add(evaluation, 4);
        break;
      case 'name':
      case 'table':
        add(node.formula?.root ?? null, 2);
        break;
      default:
        break;
    }
  }
  return out;
}

/** The methods that go over a whole array. A copy with `...`, a `for...of` and a `new Set` use its iterator. */
const WHOLE = ['concat', 'every', 'filter', 'find', 'findIndex', 'findLast', 'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'lastIndexOf', 'map', 'reduce', 'slice', 'some', 'sort', 'splice'] as const;

/**
 * How many items of arrays `work` goes over, and how many it adds with `push`: the same number on every computer, which
 * a time is not. With `push`, a copy that a loop with an index makes is counted too.
 */
export function itemsOf(work: () => void): number {
  type Method = (this: unknown[], ...args: unknown[]) => unknown;
  const methods = Array.prototype as unknown as Record<string, Method>;
  const iterator = Object.getPrototypeOf([][Symbol.iterator]()) as { next: () => unknown };
  const { next } = iterator;
  const own = WHOLE.map((name) => [name, methods[name]] as const);
  const set = (name: string, value: Method): unknown => Object.defineProperty(methods, name, { value, writable: true, enumerable: false, configurable: true });
  const { push } = methods;
  let items = 0;
  try {
    iterator.next = function (this: unknown) {
      items++;
      return Reflect.apply(next, this, []);
    };
    for (const [name, method] of own) {
      set(name, function (...args) {
        items += this.length;
        return Reflect.apply(method, this, args);
      });
    }
    set('push', function (...args) {
      items += args.length;
      return Reflect.apply(push, this, args);
    });
    work();
  } finally {
    set('push', push);
    iterator.next = next;
    for (const [name, method] of own) set(name, method);
  }
  return items;
}
