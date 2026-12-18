/**
 * The types the parts of the evaluator share. They do not leave the
 * evaluator: `index.ts` is the only door, and it hands out `EvalRequest`,
 * `ReadFormula` and the limits.
 */
import type { DiceNode, Formula, Node, Rules, Target } from '../ast.ts';
import type { DiceError } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { DiceMessage } from '../messages.ts';
import type { Term } from './highlight.ts';
import type { Notation, RollRequest } from '../types.ts';

/** Dice drawn in one roll, with explosions, rerolls and saved formulas. */
export const MAX_DICE = 10_000;
/** Results in one list. */
export const MAX_RESULTS = 100;
/** Saved formulas inside saved formulas. */
export const MAX_NAME_DEPTH = 10;
/** Saved formulas used in one roll, and table cells that are formulas, in every notation. */
export const MAX_NAMES = 1_000;

/** What the evaluator reads of the request. */
export type EvalRequest = Omit<RollRequest, 'notation'>;

/** Reads a saved formula into a tree; the caller knows how. Throws `DiceError`. */
export type ReadFormula = (formula: string, notation: Notation) => Formula;

/**
 * Reads the text of a table cell as a formula, or gives null when it is only text:
 * it does not read as a formula, something is left over, or it has no die, table or function.
 */
export type ReadCell = (text: string) => Formula | null;

export interface Die extends RolledDie {
  value: number; // the contract only reads it; the evaluator changes it
  natural: number;
  kept: boolean;
  from: Die | null; // the die whose explosion made this one; null for a die of the formula
  marks: string; // 'r', '!', 'd', '*', '-', 'm', in the order they happen
  good: boolean; // critical success, by cs or by the largest face
  bad: boolean; // critical failure, by cf or by the smallest face
}

export interface Evaluated {
  /** 1 = a plain number; 2 or more = a list. */
  items: RolledItem[];
  /** How to redo the calculation after a group changes the dice. null in a list. */
  pool: Pool | null;
  /** The kept elements of a group, for each(). */
  elements?: RolledItem[];
  /** The text of the result is a calculation (`a+b`, a sign): a saved formula that gives it goes in parentheses. */
  compound?: boolean;
}

/** What a group compares, keeps and discards: a die, or a whole inner group. */
export interface Unit {
  value: number; // the value of the die, or the total of the inner group
  kept: boolean;
  dice: Die[]; // one die, or all the dice of the inner group
  die?: Die; // the die itself, when the unit is exactly one die and not a result; it gives the faces of a piece
}

export interface Pool {
  /** One list per written die or inner group, in the order they were rolled. */
  terms: Unit[][];
  /** Redoes the calculation with the kept units. With `one`, every term is worth only the value of that unit. */
  total(one?: Unit): number;
  /** For each(): only added dice, a value without dice of its own, or neither. */
  parts: 'dice' | 'value' | null;
}

/** A piece of the breakdown: the text that replaces `start..end` of the formula, put together at the end. */
export interface Snippet {
  start: number;
  end: number;
  text: () => string;
}

/** Evaluates a node. `alone`: nothing around the node needs it to be a single value, so a saved formula needs no parentheses. */
export type Evaluate = (node: Node, scope: Scope, alone?: boolean) => Evaluated;

/** What the whole roll shares. */
export interface Run {
  readonly random: () => number;
  readonly average: boolean;
  readonly request: EvalRequest;
  readonly read: ReadFormula;
  readonly readCell: ReadCell;
  /**
   * The evaluator of nodes. The parts that roll dice, groups, functions and
   * names call it, and `index.ts` is what gives it to them: this way no part
   * has to import the file that imports it.
   */
  readonly evaluate: Evaluate;
  /** The dice drawn so far, saved formulas included. */
  rolled: number;
  /** The saved formulas and the table cells that are formulas rolled so far. */
  names: number;
  notes: DiceMessage[];
  /** Saved formulas inside saved formulas, and table cells that are formulas. */
  nameDepth: number;
  /**
   * Set when a table was not loaded. Whatever the roll does after that, it does not finish:
   * not even a function that catches the error can make the roll go on.
   */
  notLoaded: DiceError | null;
  /** Set when `random` gave a bad number. It is a mistake of the program, so it always reaches the caller, even through a function. */
  badRandom: RangeError | null;
}

/** Where a node writes its snippets: each argument that is rolled again has a list of its own. */
export interface Scope {
  readonly run: Run;
  /** The text the positions of the nodes refer to: the formula, or the saved formula being read. */
  readonly text: string;
  readonly snippets: Snippet[];
  /** The rules of the formula this text belongs to. */
  readonly rules: Rules;
  /** The written dice of this formula, for the highlight that looks at all of them. */
  readonly terms: Term[];
}

/** A condition with its target already rolled. */
export interface Cond {
  op: Target['op'];
  value: number;
}

/** What the steps of a die know about it: the range of its faces and how to draw one. */
export interface DiceContext {
  readonly scope: Scope;
  readonly node: DiceNode;
  readonly average: boolean;
  /** The smallest and the largest face. */
  readonly min: number;
  readonly max: number;
  /** A new die, which keeps the faces of this term. `from` is the die whose explosion made it. */
  newDie(from: Die | null, value?: number): Die;
  /** Draws one face; it counts toward the limit of dice. */
  draw(): number;
}

/** What the steps of a die change as they run, in the order of the notation. */
export interface DiceState {
  dice: Die[];
  /** The dice in the order `s` shows them, when it only changes the breakdown. */
  shown: Die[] | null;
  /** The score of a die in a count. */
  score: ((die: Die) => number) | null;
  match: { distinct: boolean; count: number; cond: Cond | null } | null;
  /** The targets of the counts and of `m`/`mt`, rolled together the first time one is needed. */
  late: Map<Target, Cond> | null;
}
