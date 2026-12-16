/**
 * What the dice engines hand to a program: the shape of a result and of a
 * roll request. A program reads these through `index.ts`, never an engine.
 */

import type { RollFunction } from './functions/types.ts';
import type { DiceMessage } from './messages.ts';
import type { ModifierRegistry } from './modifiers/types.ts';

/** Visual emphasis: is-max, is-min or both at once (is-mixed, only from the Roll20 engine on). */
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

/** The engines a user can choose between and mark a formula with. */
export type SelectableEngine = 'roll20' | 'diceroller';

/**
 * Which engine reads a formula: the Roll20 notation, the frozen Dice Roller one,
 * or the narrative dice (`2g1y`), which a program picks by the look of the formula
 * (see `isNarrative`) and nobody selects.
 */
export type Engine = SelectableEngine | 'narrative';

/** What `resolve` knows about a name. */
export type Resolved =
  /** A note field. */
  | number
  /** A saved formula, with the engine that rolls it already decided. */
  | { formula: string; engine: Engine }
  /** A saved formula that cannot be used (invalid flags); the text is the reason. */
  | { error: string };

export interface RollRequest {
  /** Which engine reads the formula; the program that calls decides it. */
  engine: Engine;
  /** Every die shows its average instead of being rolled (`|avg`). */
  average?: boolean;
  /** A name in the formula, or undefined when unknown. */
  resolve?: (name: string) => Resolved | undefined;
  /** Returns a number in [0, 1), like `Math.random`; for tests. */
  random?: () => number;
  /** The functions the Roll20 engine knows; the built-in ones when absent. */
  functions?: ReadonlyMap<string, RollFunction>;
  /** The modifiers the Roll20 engine knows; the ones of the notation when absent. Build it with `createModifiers`. */
  modifiers?: ModifierRegistry;
  /** The name of a narrative symbol (`success`, `threat`...) in the breakdown; English when absent. */
  symbolName?: (symbol: string) => string;
}
