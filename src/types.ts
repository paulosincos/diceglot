/**
 * What the dice engine hands to a program: the shape of a result and of a
 * roll request. A program reads these through `index.ts`, never a parser.
 */

import type { RollFunction } from './functions/types.ts';
import type { DiceMessage } from './messages.ts';
import type { ModifierRegistry } from './modifiers/types.ts';

/** Visual emphasis: is-max, is-min or both at once (is-mixed, only with the Roll20 notation). */
export type Highlight = 'max' | 'min' | 'mixed' | null;

/** The value of a single result. */
export type ItemValue =
  /** A numeric total: "2d6+3" → 10. */
  | { kind: 'number'; value: number }
  /** Ready-made text, from templates or oracles: "Yes, but...". */
  | { kind: 'text'; text: string }
  /** A count of symbols, from narrative dice: 2 successes, 1 threat. A program shows each `symbol` in its own words (see `RollRequest.symbolName`). */
  | { kind: 'tally'; items: { symbol: string; count: number }[] };

export type ResultValue =
  | ItemValue
  /** Several independent results: six attributes, a few attacks. Always two or more. */
  | { kind: 'list'; items: ResultItem[] };

export interface ResultItem {
  label?: string;
  /** No nested lists. */
  value: ItemValue;
  highlight: Highlight;
}

export interface Outcome {
  value: ResultValue;
  /** The formula with its rolls, such as "[3, 5d] + 2"; empty when there is nothing to show. */
  breakdown: string;
  highlight: Highlight;
  /** Extra lines, such as stunt points. */
  notes: DiceMessage[];
  average: boolean;
}

/** The notations a user can choose between and mark a formula with. */
export type SelectableNotation = 'roll20' | 'diceroller';

/**
 * How a formula is read: the Roll20 notation, the Dice Roller one,
 * or the narrative dice (`2g1y`), which a program picks by the look of the formula
 * (see `isNarrative`) and nobody selects.
 */
export type Notation = SelectableNotation | 'narrative';

/**
 * What a row of a table gives for one cell. The text is the cell as the table has it;
 * `formula` is set when the whole cell is an inline code that rolls (`` `dice: 2d6` ``),
 * with the formula inside it and the notation that reads it.
 */
export interface TableCell {
  text: string;
  formula?: { formula: string; notation: Notation };
}

/** A table the program has already read. */
export interface TableSource {
  /**
   * Picks a row and gives its cell. It uses `random` exactly once, and `column` is the
   * number written in the link (1 or more), or null when there is none.
   */
  pick(random: () => number, column: number | null): TableCell | { error: string };
}

/** What `resolve` knows about a name. */
export type Resolved =
  /** A note field. */
  | number
  /** A saved formula, with its notation already decided. */
  | { formula: string; notation: Notation }
  /** A saved formula that cannot be used (invalid flags); the text is the reason. */
  | { error: string };

/**
 * What a die of the Dice Roller notation has when it omits its count (`d6`, `F`) or its faces (`3d`, `>1d`).
 * Each one is a whole number from 1 up, and anything else is the usual: 1 die and 100 faces. A `%` is always 100.
 */
export interface Defaults {
  count?: number;
  faces?: number;
}

export interface RollRequest {
  /** Which notation reads the formula; the program that calls decides it. */
  notation: Notation;
  /** Every die shows its average instead of being rolled (`|avg`). */
  average?: boolean;
  /** The count and the faces a die of the Dice Roller notation has when it omits them, also in a saved formula. The other notations never read it. */
  defaults?: Defaults;
  /** A name in the formula, or undefined when unknown. */
  resolve?: (name: string) => Resolved | undefined;
  /** Returns a number in [0, 1), like `Math.random`; for tests. */
  random?: () => number;
  /** The functions the Roll20 notation knows; the built-in ones when absent. */
  functions?: ReadonlyMap<string, RollFunction>;
  /** The modifiers the Roll20 notation knows; the built-in ones when absent. Build it with `createModifiers`. */
  modifiers?: ModifierRegistry;
  /**
   * The table of a `[[...]]` in the formula, by what is written before the `|`. `undefined`: the
   * table is not read yet, and the roll fails with `tableNotLoaded`, so the program can read it
   * and roll again with the same random numbers. An error is shown as it is. Absent: there are no
   * tables here, and a formula that uses one fails with `noTables`.
   */
  table?: (target: string) => TableSource | { error: string } | undefined;
  /** The name of a narrative symbol (`success`, `threat`...) in the breakdown; English when absent. */
  symbolName?: (symbol: string) => string;
}
