/**
 * The trace: how each part of the formula was resolved, as a tree. Nothing
 * here is built while the roll goes on. Each part of the evaluator leaves a
 * function that makes its node, and the functions of the nodes above call the
 * ones below at the end. The size of the tree is decided while the roll goes
 * on, at the entry of each node, so a node that is left out costs a number and
 * not a closure (Safeguard S28, docs/safeguards.md).
 *
 * Every function that makes a node lives here, outside the code that rolls:
 * V8 puts all the variables that the closures of one call capture in one
 * context, so a closure made inside a big function would keep the whole
 * roll alive until the end (Safeguard S30, docs/safeguards.md).
 */
import type { Operator, FormulaNode, SymbolId } from '../ast.ts';
import type { DieRef, ResultValue, TraceFormula, TraceNode } from '../types.ts';
import type { Die, Run } from './types.ts';

/** Something that makes a node of the trace, once, at the end of the roll. */
export type Branch = () => TraceNode;

/** What every result of a part of the evaluator says about its place in the tree. */
export interface Traced {
  /** Makes the node; null when the node is left out (or the roll keeps no trace), and then `nodes` says how many it would be. */
  trace: Branch | null;
  /** The nodes of this part and of everything below it, counting the ones that are left out. Only the nodes that are left out read it. */
  nodes: number;
}

/**
 * The deepest level of objects of the trace (Safeguard S29, docs/safeguards.md). The root is level 1. A node that
 * is left out is an object too, so `omitted` is the deepest object, and `JSON.stringify` and `structuredClone` of the
 * result never go deeper than about this.
 */
export const TRACE_DEPTH = 1000;

/**
 * How many levels a node can put between itself and a child (`expr` 1, an element of a list 2, an evaluation of an
 * argument 4): a node is left out when its children, even if they are left out too, would be below `TRACE_DEPTH`.
 * A node with no children counts as 1: nothing is made at level 1 000.
 */
export const REACH: Readonly<Record<FormulaNode['type'], number>> = {
  number: 1,
  symbols: 1,
  paren: 1,
  sign: 1,
  binary: 1,
  inline: 1,
  dice: 2,
  group: 2,
  name: 2,
  table: 2,
  call: 4,
};

/** The level of a node that is not part of the tree: a literal that the parent shows as its own field, or an evaluation after the first ones of an argument. */
export const NOT_IN_TREE = 0;

/** What a child of a list adds to the level (`targets[i]`, `args[i]` of a group, `formula.root`): the list, and the element. */
export const IN_LIST = 2;

/** What an evaluation of an argument of a call adds: the node, `args`, the argument and `evaluations`. */
export const IN_CALL = 4;

/** The level of a child `by` levels below, or none when the parent is not part of the tree. */
export const deeper = (level: number, by: number): number => (level === NOT_IN_TREE ? NOT_IN_TREE : level + by);

/**
 * The entry of a node: is it part of the tree? The nodes are counted in the order they will be made, depth first and
 * from left to right, so once the count or the depth says no, it says no to everything that comes after and
 * to everything below (Safeguard S28 and Safeguard S29, docs/safeguards.md).
 */
export function enter(run: Run, level: number, reach: number): boolean {
  if (level === NOT_IN_TREE || level + reach > TRACE_DEPTH || run.traceCount >= run.limits.traceNodes) return false;
  run.traceCount++;
  return true;
}

/** A node that stands for `count` nodes that were left out. */
export function omitted(count: number): Branch {
  return () => ({ kind: 'omitted', count });
}

/** How to make the node of a child: its own, or the one that says how many nodes were left out in its place. */
export function branch(child: Traced): Branch {
  return child.trace ?? omitted(child.nodes);
}

/** The ids of dice and whether each one is kept now. */
export function refsOf(dice: readonly Die[]): DieRef[] {
  return dice.map((die) => ({ id: die.id, kept: die.kept }));
}

/** The place of a text in `outcome.texts`, which keeps each text once, in the order it was first read. */
export function textIndex(run: Run, text: string): number {
  let index = run.textIndex.get(text);
  if (index === undefined) {
    index = run.texts.length;
    run.texts.push(text);
    run.textIndex.set(text, index);
  }
  return index;
}

/** What the parts that roll a node with children of its own collect for the dice and groups: the count, the faces and the targets. */
export interface Side {
  /** False when the node is left out: only the number of nodes is kept. */
  readonly keep: boolean;
  count: Branch | null;
  faces: Branch | null;
  targets: Branch[];
  /** The nodes of everything collected. */
  nodes: number;
}

export const newSide = (keep: boolean): Side => ({ keep, count: null, faces: null, targets: [], nodes: 0 });

// The functions that make a node. Each takes only what the node needs.

export function numberTrace(start: number, end: number, value: ResultValue): Branch {
  return () => ({ kind: 'number', start, end, value });
}

export function parenTrace(start: number, end: number, value: ResultValue, expr: Branch): Branch {
  return () => ({ kind: 'paren', start, end, value, expr: expr() });
}

export function unaryTrace(start: number, end: number, value: ResultValue, sign: '+' | '-', expr: Branch): Branch {
  return () => ({ kind: 'unary', start, end, value, sign, expr: expr() });
}

/** One operator of a chain, with what it gave and its right side. */
export interface Link {
  start: number;
  end: number;
  op: Operator;
  value: ResultValue;
  right: Branch;
}

/**
 * A chain of operators (`a+b+c...`), made with a loop from the bottom up, so a chain of thousands of terms does not
 * overflow the stack (Safeguard S22, docs/safeguards.md). `links` are the operators that are part of the tree, from the top
 * one down; `below` makes the left side of the last one: the first term of the chain, or a node that stands for the operators
 * that were left out.
 */
export function chainTrace(links: readonly Link[], below: Branch): Branch {
  return () => {
    let left = below();
    for (let k = links.length - 1; k >= 0; k--) {
      const { start, end, op, value, right } = links[k];
      left = { kind: 'binary', start, end, value, op, left, right: right() };
    }
    return left;
  };
}

export function diceTrace(start: number, end: number, value: ResultValue, side: Side, dice: DieRef[], shown: string | null): Branch {
  const { count, faces, targets } = side;
  return () => ({
    kind: 'dice',
    start,
    end,
    value,
    count: count === null ? null : count(),
    faces: faces === null ? null : faces(),
    targets: targets.map((target) => target()),
    dice,
    shown,
  });
}

export function groupTrace(start: number, end: number, value: ResultValue, args: readonly Branch[], targets: readonly Branch[], units: { value: number; kept: boolean; dice: number[] }[]): Branch {
  return () => ({ kind: 'group', start, end, value, args: args.map((arg) => arg()), targets: targets.map((target) => target()), units });
}

/** What a roll read in a name or in a table, as the parts of an edit keep it (`PartRolled`). */
export type Read = readonly [key: string, value: number | string, formula?: string | null, notation?: string];

/**
 * What a name was when it has no number and no formula: the error that `resolve` gave for it, or null when nobody knew it. The null
 * at the end says so, and no formula is the same, whatever its text is (Safeguard S66, docs/safeguards.md).
 */
export const nothingRead = (name: string, error: string | null): [name: string, value: string, formula: null] => [name, JSON.stringify({ error }), null];

/**
 * What a table was when it gave an error: nothing that a cell can be. An error of the row is another thing (`'row'`): picking it took
 * a number.
 */
export const noCell = (target: string, error: '' | 'row'): Read => [target, '', null, error];

/** The evaluations of one argument of a call: the ones that are part of the tree, and how many were left out. */
export interface ArgTrace {
  start: number;
  end: number;
  label: string | undefined;
  evaluations: Branch[];
  omitted: number;
}

/** A name that a function asked for: its number, its formula or its error. */
export type AskedName = NonNullable<Extract<TraceNode, { kind: 'call' }>['names']>[number];

export function callTrace(start: number, end: number, value: ResultValue, name: string, args: readonly ArgTrace[], dice: DieRef[], names: readonly AskedName[] = []): Branch {
  return () => ({
    kind: 'call',
    start,
    end,
    value,
    name,
    args: args.map((arg) => {
      const made: { start: number; end: number; label?: string; evaluations: TraceNode[]; omitted: number } = {
        start: arg.start,
        end: arg.end,
        evaluations: arg.evaluations.map((evaluation) => evaluation()),
        omitted: arg.omitted,
      };
      if (arg.label !== undefined) made.label = arg.label;
      return made;
    }),
    dice,
    ...(names.length > 0 ? { names: [...names] } : {}),
  });
}

/** A saved formula or a cell that was rolled: where its text is, how it was read and how it was resolved. */
export function formulaTrace(text: number, notation: string, root: Branch): () => TraceFormula {
  return () => ({ text, notation, root: root() });
}

export function nameTrace(start: number, end: number, value: ResultValue, name: string, formula: (() => TraceFormula) | null): Branch {
  return () => ({ kind: 'name', start, end, value, name, formula: formula === null ? null : formula() });
}

export function tableTrace(start: number, end: number, value: ResultValue, target: string, column: number | null, cell: number, formula: (() => TraceFormula) | null): Branch {
  return () => ({ kind: 'table', start, end, value, target, column, cell, formula: formula === null ? null : formula() });
}

export function inlineTrace(start: number, end: number, value: ResultValue, expr: Branch): Branch {
  return () => ({ kind: 'inline', start, end, value, expr: expr() });
}

export function symbolsTrace(start: number, end: number, value: ResultValue, dice: { start: number; end: number; faces: SymbolId[][] }[], rolled: { symbol: SymbolId; count: number }[]): Branch {
  return () => ({ kind: 'symbols', start, end, value, dice, rolled });
}
