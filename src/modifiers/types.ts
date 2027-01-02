/**
 * The contract of the modifiers of a program, such as `top` in `5d6top3`. They act
 * on the dice after they are rolled, and they only see the types below, never
 * the tree. The modifiers of a notation are its own matter.
 */
import type { DiceMessage } from '../messages.ts';

/** The modifiers a formula can use besides the ones of its notation, each one under the name it is written with. */
export type ModifierRegistry = ReadonlyMap<string, DiceModifier>;

/**
 * A modifier of a program. It acts on the dice that are already rolled, and its name has only lower case letters.
 *
 * @category Extending
 */
export interface DiceModifier {
  /** What is read after the name: a whole number (`top3`), a condition (`top>4`, or `top4`), or nothing. */
  takes: 'nothing' | 'number' | 'target';
  /** A missing number or condition is an error. */
  required: boolean;
  /** It is also valid after a group. */
  groups: boolean;
  /** It also acts in an average. Without this, it is skipped in an average. */
  average: boolean;
  /**
   * Changes the dice through `dice`. A mistake in the formula is `dice.fail`,
   * and any other exception is reported as a failure of the modifier. What it
   * returns is ignored, and a promise is refused.
   */
  apply(dice: ModifierDice, arg: ModifierArg): void;
}

/**
 * What was written after the name. Null when it was not written.
 *
 * @category Extending
 */
export interface ModifierArg {
  /** The whole number written after the name. */
  number: number | null;
  /** The condition, with its target already rolled. */
  test: ((value: number) => boolean) | null;
}

/**
 * A die, or a piece of a group. The value follows the changes that the modifiers make.
 *
 * @category Extending
 */
export interface Piece {
  /** The current value of the die, or of the group. */
  readonly value: number;
  /** The faces of the die; null for a piece that is a result and not a die, such as a whole group. */
  /** The lowest face; null for a piece that is a result. */
  readonly min: number | null;
  /** The highest face; null for a piece that is a result. */
  readonly max: number | null;
}

/**
 * The dice of a roll, as an external modifier sees and changes them.
 *
 * @category Extending
 */
export interface ModifierDice {
  /** The dice (or pieces of a group) still kept, in the order they were rolled. It is a new list each time. */
  readonly kept: readonly Piece[];
  /**
   * Is the roll an average? Only a modifier with `average: true` runs in one. The value of each die is then the average of its
   * faces, so a modifier that counts dice fails with `dice.fail(message('noAverage'))`.
   */
  readonly average: boolean;
  /** Takes the piece out of the total. Doing it again for the same piece changes nothing. */
  discard(piece: Piece): void;
  /** Draws the die again, from its own faces, and takes the whole value in place. It counts toward the limit of dice. Only for a die that is still kept. */
  reroll(piece: Piece): void;
  /** The total becomes the sum of `points` for each die kept, in place of its value. The last call wins. */
  score(points: (value: number) => number): void;
  /**
   * Marks a die that is still kept as a success (`*`) or as a failure (`-`), as a count does, in the breakdown and in `Outcome.dice`. It
   * changes no total: that is for `score`. Nothing is marked in an average.
   */
  mark(piece: Piece, as: 'success' | 'failure'): void;
  /** A message the user can read. */
  fail(message: string | DiceMessage): never;
}
