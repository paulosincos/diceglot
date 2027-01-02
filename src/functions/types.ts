/**
 * The contract between the evaluator and the functions called in a formula,
 * such as `max(1d8, 1d6)`. A function only sees the types below, never the
 * tree, so the parser can change without breaking it. The contract is part of
 * the public API: a program adds functions of its own with these types.
 */
import type { DiceMessage } from '../messages.ts';
import type { Limits } from '../limits.ts';
import type { Highlight, ItemValue, Resolved } from '../types.ts';

/**
 * A function a formula can call: one that works on a number, or one that rolls.
 *
 * @category Extending
 */
export type RollFunction = ValueFunction | RollingFunction;

/**
 * A calculation on a number, such as floor. It applies to each result and keeps working inside a group.
 *
 * @category Extending
 */
export interface ValueFunction {
  /** Always one argument. */
  args: { min: 1; max: 1 };
  /** Gives the result for one number. */
  map(value: number): number;
}

/**
 * A function that rolls its arguments itself, such as `max` or `repeat`.
 *
 * @category Extending
 */
export interface RollingFunction {
  /** Number of arguments; max null = no limit. Checked when the formula is read, without running the function. */
  args: { min: number; max: number | null };
  /** Rolls the arguments as it needs and gives a number, or a list of results with notes. */
  evaluate(args: FunctionArg[], ctx: FunctionContext): number | FunctionResult;
}

/**
 * An argument that is not rolled yet.
 *
 * @category Extending
 */
export interface FunctionArg {
  /** The text as it was written. */
  text: string;
  /** `2d6[Damage]`. */
  label?: string;
  /** Every call is a new roll. */
  roll(): Rolled;
  /** Rolls and requires a whole number in the range, like the n of repeat(n, x). Its dice are in `outcome.dice`, and in no result of the function. */
  integer(min: number, max: number): number;
  /** Rolls and requires one result that is a number. A list of results or a text fails the formula. Its dice are in `item`, for the result of the function. */
  number(): RolledNumber;
}

/**
 * An argument that was rolled and is one number, from `FunctionArg.number`.
 *
 * @category Extending
 */
export interface RolledNumber {
  /** The number. */
  value: number;
  /** The whole result: its dice, its label and its highlight. A function can give it back as it is. */
  item: RolledItem;
}

/**
 * An argument after it was rolled once. `Rolled*` is the extension side: what a custom function receives and returns. The final result is `Outcome` and its `Result*` types.
 *
 * @category Extending
 */
export interface Rolled {
  /** One or more results. */
  items: RolledItem[];
  /**
   * The argument opened in parts, as in each(); null when it cannot be opened. The first die of a part is never an extra of
   * an explosion, also when the notation sorts the dice.
   */
  parts: RolledItem[] | null;
}

/**
 * One result of a rolled argument (extension side; the final result uses `ResultItem`).
 *
 * @category Extending
 */
export interface RolledItem {
  /** The number, or the symbols of dice of symbols. */
  value: ItemValue;
  /** The dice that make up this result. */
  dice: readonly RolledDie[];
  /** The label written after the argument, such as `Damage` in `2d6[Damage]`. */
  label?: string;
  /** Absent: the automatic rule; null: no highlight. */
  highlight?: Highlight;
}

/**
 * A die of a rolled argument, as a function sees it.
 *
 * @category Extending
 */
export interface RolledDie {
  /** -1 on a Fate die. */
  readonly min: number;
  /** The highest face. */
  readonly max: number;
  /** What counts in the total. */
  readonly value: number;
  /** The face after the rerolls and before the explosions are added. */
  readonly natural: number;
  /** False when a modifier took the die out of the total. */
  readonly kept: boolean;
  /**
   * The die is of a count, and not of a sum: its dice have a target (`4d10>=6`), or their matches are counted, or a
   * modifier of the program gives them points. It is the same for all the dice of the count: a success or not, and also
   * one that is not `kept`. A function that counts by itself, as `hunger` does, does not change it.
   */
  readonly counted: boolean;
}

/**
 * What the engine gives a function when it runs.
 *
 * @category Extending
 */
export interface FunctionContext {
  /** The roll asked for the average. `rollDie` and `throwDice` still roll in one, so give the average of the die, or fail with `noAverage`. */
  readonly average: boolean;
  /** The limits of this roll, so a function can respect them as `each` and `repeat` do. */
  readonly limits: Readonly<Limits>;
  /** The injected random source; counts toward the limit. */
  rollDie(faces: number): number;
  /**
   * Rolls dice together, one for each item of `faces`: how many faces it has, or the number on each one. They are dice
   * like the ones of an argument: a die that is in no result the function gives back is a die that was dropped. With dice
   * from outside, they are asked for together.
   */
  throwDice(faces: readonly (number | readonly number[])[]): RolledDie[];
  /**
   * What `resolve` of the configuration knows about a name: its number, or its saved formula, which is not rolled.
   * Undefined when nobody knows it, and `{ error }` when `resolve` gave one, which the function gives to `fail`. With
   * `rollAsync` the roll waits for the name, so this never gives a `Promise`. To roll the name, use an argument that has it.
   */
  resolve(name: string): Resolved | undefined;
  /** A message the user can read. */
  fail(message: string | DiceMessage): never;
}

/**
 * What a function gives back when a number is not enough.
 *
 * @category Extending
 */
export interface FunctionResult {
  /** The results. */
  items: RolledItem[];
  /** Extra lines for the result. A text is the same as a message of the code `text`; equal notes show once. */
  notes?: (string | DiceMessage)[];
}
