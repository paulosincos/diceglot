/**
 * The public types of the configuration. A roll takes layers of it: the
 * defaults of the package, the global one, the one of an instance and the
 * one of the call. The types a layer holds live in the shared files, so the
 * parsers and the evaluator never import this folder.
 */
import type { DiceModifier } from '../modifiers/types.ts';
import type { RollFunction } from '../functions/types.ts';
import type { Limits } from '../limits.ts';
import type { NotationChoice } from '../notation.ts';
import type { AbortSignalLike, Detail, RandomInput, Redistribute, Resolve, RollDice, TableLookup } from '../types.ts';

export type { Limits } from '../limits.ts';
export type { NotationChoice } from '../notation.ts';
export type { Detail, Resolve, RollDice, TableLookup } from '../types.ts';

/**
 * The functions a layer adds and takes out.
 *
 * @category Configuration
 */
export interface FunctionsConfig {
  /** Start from the functions of the package (`floor`, `max`, `each`, `wild`...), or from none. When set, the layers below are ignored. */
  builtIns?: boolean;
  /** Functions to add, by name. A name that is already there is replaced. */
  add?: Readonly<Record<string, RollFunction>>;
  /** Names to take out: functions of the package or added by a layer below. */
  remove?: readonly string[];
}

/**
 * The modifiers a layer adds. The modifiers of the notation are always there.
 *
 * @category Configuration
 */
export interface ModifiersConfig {
  /** Modifiers to add to the ones of the notation, by name. */
  add?: Readonly<Record<string, DiceModifier>>;
}

/**
 * One layer of configuration. Every key is optional; an absent key leaves the layer below as it is.
 *
 * @category Configuration
 */
export interface DiceConfig {
  /** The notations that read the formulas; see `NotationChoice`. There is none by default: a roll with no notation is a `TypeError`. */
  notation?: NotationChoice;
  /**
   * Every die is worth the average of its faces, and nothing is rolled. With keep, drop or explosions, the total is not the average
   * of many rolls: `2d20kh1` gives 10.5, as `1d20` does.
   */
  average?: boolean;
  /** Where the random numbers come from. `Math.random` when absent. */
  random?: RandomInput;
  /**
   * What a name in a formula is worth: the variables and the saved formulas of a program, such as the `str` of `1d20+str`. A
   * function that gets the name, and gives undefined when it does not know it. Of the notations of the package, only Dice Roller
   * has names. With `rollAsync` it may give a `Promise`.
   */
  resolve?: Resolve;
  /** The functions a formula can call, such as `repeat(3, 1d6)`, for the notations that take them: a notation of your own, and none of the package. */
  functions?: FunctionsConfig;
  /** Modifiers of your own, for the notations that take them. */
  modifiers?: ModifiersConfig;
  /** The table of a `[[...]]`, for the notations that have tables: of the package, only Dice Roller. Absent: there are no tables. With `rollAsync` it may give a `Promise` of the table. */
  table?: TableLookup;
  /** The name of a symbol in the breakdown; English when absent. */
  symbolName?: (symbol: string) => string;
  /** How much one roll may do. */
  limits?: Partial<Limits>;
  /** How much of how the roll went is in the result: `'full'` (the default), `'dice'` or `'none'`. A roll that does not need the dice is cheaper with `'none'`. */
  detail?: Detail;
  /**
   * Where the faces of the dice come from, when they come from outside: from 3D dice on the screen, or typed by a person. It gets the
   * dice the roll needs, a group at a time, and gives a position from 1 to `sides` for each one, or null to let the engine roll
   * that die with `random`. With `rollAsync` it may give a `Promise` of that. It is never called with `average`.
   */
  rollDice?: RollDice;
}

/**
 * How a layer meets the one below it.
 *
 * @category Configuration
 */
export interface MergeOptions {
  /** `merge` (the default) puts this config over the one below it; `replace` uses it alone, over the defaults of the package. */
  mode?: 'merge' | 'replace';
}

/**
 * What a call takes: a layer of configuration, how it meets the instance, the `rollId`, and what a list of parts does with its dice.
 *
 * @category Configuration
 */
export type RollOptions = DiceConfig &
  MergeOptions & {
    /**
     * An id of your own for this roll, any text that is not empty. The result has it in `outcome.rollId`. The engine
     * does not check that it is unique. When absent, the engine makes one.
     */
    rollId?: string;
    /** With a list of parts (see `edit`), where the dice that have no place any more go. `'samePart'` when absent. With a formula in a text, it is a `TypeError`. */
    redistribute?: Redistribute;
  };

/**
 * What `rollAsync` takes: the options of a roll, and `signal`.
 *
 * @category Configuration
 */
export type AsyncRollOptions = RollOptions & {
  /** Stops the roll: `rollAsync` rejects with `signal.reason`. Use `AbortSignal.timeout(ms)` for a time limit. */
  signal?: AbortSignalLike;
};
