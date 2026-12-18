/**
 * The contract between the evaluator and the functions called in a formula,
 * such as `max(1d8, 1d6)`. A function only sees the types below, never the
 * tree, so the parser can change without breaking it. The contract is internal
 * and carries no promise of stability until external functions exist.
 */
import type { DiceMessage } from '../messages.ts';
import type { Highlight, ItemValue } from '../types.ts';

export type RollFunction = ValueFunction | RollingFunction;

/** A calculation on a number, such as floor. It applies to each result and keeps working inside a group. */
export interface ValueFunction {
  args: { min: 1; max: 1 };
  map(value: number): number;
}

export interface RollingFunction {
  /** Number of arguments; max null = no limit. Checked when the formula is read, without running the function. */
  args: { min: number; max: number | null };
  evaluate(args: FunctionArg[], ctx: FunctionContext): number | FunctionResult;
}

/** An argument that is not rolled yet. */
export interface FunctionArg {
  /** The text as it was written. */
  text: string;
  /** `2d6[Damage]`. */
  label?: string;
  /** Every call is a new roll. */
  roll(): Rolled;
  /** Rolls and requires a whole number in the range, like the n of repeat(n, x). Its dice stay out of the result. */
  integer(min: number, max: number): number;
}

export interface Rolled {
  /** One or more results. */
  items: RolledItem[];
  /** The argument opened in parts, as in each(); null when it cannot be opened. */
  parts: RolledItem[] | null;
}

export interface RolledItem {
  value: ItemValue;
  /** The dice that make up this result. */
  dice: readonly RolledDie[];
  label?: string;
  /** Absent: the automatic rule; null: no highlight. */
  highlight?: Highlight;
}

export interface RolledDie {
  /** -1 on a Fate die. */
  readonly min: number;
  readonly max: number;
  /** What counts in the total. */
  readonly value: number;
  /** The face after the rerolls and before the explosions are added. */
  readonly natural: number;
  readonly kept: boolean;
}

export interface FunctionContext {
  /** The request asked for the average. */
  readonly average: boolean;
  /** The injected random source; counts toward the limit. */
  rollDie(faces: number): number;
  /** A message the user can read. */
  fail(message: string | DiceMessage): never;
}

export interface FunctionResult {
  items: RolledItem[];
  /** Extra lines for the result. A text is the same as a message of the code `text`; equal notes show once. */
  notes?: (string | DiceMessage)[];
}
