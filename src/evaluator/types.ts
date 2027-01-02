/**
 * The types the parts of the evaluator share. They do not leave the
 * evaluator: `index.ts` is the only door, and it hands out `ReadFormula`
 * and `ReadCell`.
 */
import type { DiceNode, Formula, FormulaNode, Rules, Target } from '../ast.ts';
import type { DiceError } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { DiceMessage } from '../messages.ts';
import type { Term } from './highlight.ts';
import type { Limits } from '../limits.ts';
import type { Settings } from '../types.ts';
import type { Next, Outside, Plan, Supply } from './outside.ts';
import type { Side, Traced } from './trace.ts';

/** Reads a saved formula into a tree; the caller knows how. Throws `DiceError`. */
export type ReadFormula = (formula: string, notation: string) => Formula;

/**
 * Reads the text of a table cell as a formula of `notation`, or gives null when it is only text:
 * it does not read as a formula, something is left over, or it has no die, table or function.
 */
export type ReadCell = (text: string, notation: string) => Formula | null;

export interface Die extends RolledDie {
  /** Its place among the dice of the roll, from 0, counting the dice of functions too. */
  id: number;
  /** Every face drawn for it, in order. Stays empty in an average and with `detail: 'none'` (Safeguard S30, docs/safeguards.md). */
  rolls: number[];
  value: number; // the contract only reads it; the evaluator changes it
  natural: number;
  kept: boolean;
  counted: boolean;
  minus: boolean; // of a count below zero that is subtracted, as `(1-3)d6` in a notation that takes it
  from: Die | null; // the die whose explosion made this one; null for a die of the formula
  thrownIds: number[] | null; // the thrown dice that its value is made of; null when nobody reads them
  faces?: readonly number[]; // the number on each face, of a die that a function threw with a list of them
  marks: string; // 'r', '!', 'u', 'd', '*', '-', 'm', '^' (raised), 'v' (lowered), in the order they happen
  good: boolean; // critical success, by cs or by the largest face
  bad: boolean; // critical failure, by cf or by the smallest face
}

export interface Evaluated extends Traced {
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

/**
 * A piece of the breakdown: the text that replaces `start..end` of the formula, put together at the end.
 * `room` is how many characters are left for the whole text being put together, so a piece that is made of other
 * pieces can stop at once (Safeguard S20, docs/safeguards.md).
 */
export interface Snippet {
  start: number;
  end: number;
  text: (room: number) => string;
  /** Puts the dice in order, only in this text. Absent when the text has no dice that can be put in order. */
  sort?: (order: 'asc' | 'desc') => void;
}

/**
 * Evaluates a node. `alone`: nothing around the node needs it to be a single value, so a saved formula needs no
 * parentheses. `level` is the level of objects the node has in the trace (the root is 1); 0 is a node that is not
 * part of the tree (see `trace.ts`).
 */
export type Evaluate = (node: FormulaNode, scope: Scope, alone?: boolean, level?: number) => Evaluated;

/** What the whole roll shares. */
export interface Run {
  /** The next random number, written down in `draws`. */
  readonly random: () => number;
  /** The next random number, checked and not written down yet: for a die drawn before its turn, which `record` writes later. */
  readonly source: () => number;
  /** Writes a number in `draws`, and gives it back. */
  readonly record: (value: number) => number;
  /** Where the dice from outside come from (`outside.ts`); null when every die comes from `random`. */
  readonly outside: Outside | null;
  readonly average: boolean;
  readonly settings: Settings;
  readonly limits: Limits;
  /** Whether `limits.steps` is only what the attempts before this one left, and not the limit of a roll (Safeguard S34, docs/safeguards.md). */
  readonly cut: boolean;
  readonly read: ReadFormula;
  readonly readCell: ReadCell;
  /**
   * The evaluator of nodes. The parts that roll dice, groups, functions and
   * names call it, and `index.ts` is what gives it to them: this way no part
   * has to import the file that imports it.
   */
  readonly evaluate: Evaluate;
  /** Whether the result lists the dice and their faces: false with `detail: 'none'` (Safeguard S30, docs/safeguards.md). */
  readonly tracking: boolean;
  /** Whether the result has a trace: `detail: 'full'`. */
  readonly tracing: boolean;
  /** The nodes of the trace so far, the ones that are part of the tree (Safeguard S28, docs/safeguards.md). */
  traceCount: number;
  /** How many characters the names that functions asked for put in the trace (Safeguard S31, docs/safeguards.md). */
  asked: number;
  /** The texts the roll read besides the formula, once each, in the order they were first read; only when `tracing`. */
  readonly texts: string[];
  /** The place of each text of `texts`. */
  readonly textIndex: Map<string, number>;
  /** The next `id` of a die. */
  nextDie: number;
  /** The number of the next thrown die (`thrown.ts`). */
  nextThrown: number;
  /** The dice of the terms, in the order of their `id`; only when `tracking`. */
  readonly dice: Die[];
  /** The dice a function rolled with `ctx.rollDie` and `ctx.throwDice`, in the order of their `id`; only when `tracking`. */
  readonly functionDice: Die[];
  /** Every random number the roll used, in order. */
  readonly draws: number[];
  /** The dice drawn so far, saved formulas included. */
  rolled: number;
  /** The work done so far: nodes, dice and the nodes of what was read (Safeguard S19, docs/safeguards.md). */
  steps: number;
  /** The trees whose reading was already counted in `steps`: a tree that comes again from the memo of readings is not counted again. */
  readonly charged: Set<Formula>;
  /** The names of the symbols the roll asked `symbolName` for, so each symbol is asked once. */
  readonly symbolNames: Map<string, string>;
  /** The names of the symbols that the notations give, for the ones `symbolName` does not. */
  readonly symbolWords: Readonly<Record<string, string>>[];
  /** The saved formulas and the table cells that are formulas rolled so far. */
  names: number;
  notes: DiceMessage[];
  /** The saved formulas that are being rolled, each one inside the one before, and the tables whose cell is a formula (`insideKey`). */
  readonly inside: string[];
  /**
   * Set when a table was not loaded. Whatever the roll does after that, it does not finish:
   * not even a function that catches the error can make the roll go on.
   */
  notLoaded: DiceError | null;
  /**
   * Set when the program did something wrong: `random` threw or gave a bad number, or `resolve`, `table`, `pick` or
   * `symbolName` threw or returned the wrong shape. It is a mistake of the program, so it always reaches the caller as
   * it is, even through a function or a modifier. The first one stays.
   */
  hostError: { error: unknown } | null;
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
  /** Where the formula of this text starts and ends without the spaces around it; found the first time a saved formula needs it. */
  root?: { first: number; end: number };
  /** The first throws of this expression that came from outside, asked for before it was rolled. */
  readonly plan?: Plan;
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
  /** The level of the term in the trace. */
  readonly level: number;
  /** What the term collects of its count, faces and targets for the trace; null when the roll keeps no trace of it. */
  readonly side: Side | null;
  readonly average: boolean;
  /** The smallest and the largest face. */
  readonly min: number;
  readonly max: number;
  /** A new die, which keeps the faces of this term. `from` is the die whose explosion made it. */
  newDie(from: Die | null, value?: number): Die;
  /** The faces that come from outside; null when the engine draws them all. */
  readonly supply: Supply | null;
  /** The face a random number gives. */
  readonly faceOf: (number: number) => number;
  /** Draws one face; it counts toward the limit of dice. `reason` is why, and `die` the one it is thrown for, null when it has none yet. */
  draw(reason: 'throw' | NonNullable<Next>, die: Die | null): number;
  /** Says that the face `draw` gave last is a face of `die`, so the thrown die goes to its `thrownIds`. */
  give(die: Die, reason: 'throw' | NonNullable<Next>): void;
  /** Draws a face for `die`, writes it in its `rolls` and gives it the thrown die. */
  drawFor(die: Die, reason: 'throw' | NonNullable<Next>): number;
}

/** What the steps of a die change as they run, in the order of the notation. */
export interface DiceState {
  dice: Die[];
  /** The dice in the order `s` shows them, when it only changes the breakdown. */
  shown: Die[] | null;
  /** The score of a die in a count. */
  score: ((die: Die) => number) | null;
  match: { gives: 'sum' | 'matches'; count: number; cond: Cond | null } | null;
  /** The targets of the counts and of `m`/`mt`, rolled together the first time one is needed. */
  late: Map<Target, Cond> | null;
  /** In an average, the least and the most that a die is worth after the clamps. */
  clamp: { low: number; high: number } | null;
}
