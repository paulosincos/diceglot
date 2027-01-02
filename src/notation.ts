/**
 * What a notation is (decisions D66 and D67): an object with a name, a function that reads a formula, and what is special
 * in it. The engine asks the object, and never decides by the name of a notation.
 */
import type { FormulaNode, NotationRules, NotationSymbols } from './ast.ts';
import type { Build } from './build.ts';
import type { RollFunction } from './functions/types.ts';
import type { Limits } from './limits.ts';
import type { DiceMessage } from './messages.ts';
import type { DiceModifier } from './modifiers/types.ts';

/**
 * What a notation reads with.
 *
 * @category Notations
 */
export interface ReadContext {
  /** Makes the nodes of the tree. */
  readonly build: Build;
  /** The limits of the roll. The engine checks all of them; a notation may look at `depth` while it reads, to stop earlier with the error `tooDeep`. */
  readonly limits: Readonly<Limits>;
  /** The functions a formula can call: the ones of the notation, when it has its own, or else the ones of the configuration. */
  readonly functions: ReadonlyMap<string, RollFunction>;
  /** The modifiers that the program added. A notation that takes them makes a step of the type `custom`. */
  readonly modifiers: ReadonlyMap<string, DiceModifier>;
}

/**
 * What a notation gives for a text.
 *
 * @category Notations
 */
export interface Reading {
  /** The tree of the formula, made with `Build`. */
  tree: FormulaNode;
  /** Where the formula ends, when there is a free text after it. The end of the text when absent. */
  end?: number;
}

/**
 * A `Reading` with something to say of the formula. It is a type of its own, and not a field of `Reading`, because the packages
 * that are out have a `Required<Reading>` (compromise C11, docs/compromises.md).
 *
 * @category Notations
 */
export interface NotedReading extends Reading {
  /**
   * What the person should know of the reading, when the formula still rolls. They are in `Outcome.notes`, before the ones of the
   * roll. `notesOfComment` gives the ones of a free text that has a piece of a roll in it.
   */
  notes?: readonly DiceMessage[];
  /**
   * Does the formula take nothing beside it without parentheses? A comparison of a whole formula, such as `1d20 > 3`, is one: with
   * `+1d4` after it, the 1d4 goes in the target. In a list of parts (`edit`), the engine puts a part like this in parentheses.
   */
  closed?: boolean;
}

/**
 * A way of writing dice: what `DiceConfig.notation` takes. The package has some (`rpgdiceroller`, `obsidiandiceroller`, `basic`), another
 * package may have more, and a program can write its own; see the guide "Write a notation".
 *
 * @category Notations
 */
export interface Notation {
  /** A name of its own. A result says it in `Outcome.notation`, and a saved formula says with it which notation reads it. It cannot be `'auto'`. */
  readonly name: string;
  /** Reads a whole text. Throws a `DiceError` for a formula that is wrong. */
  read(text: string, context: ReadContext): NotedReading;
  /** What holds for every formula of the notation. */
  readonly rules?: NotationRules;
  /** The functions its formulas can call, when they are always the same. Without it, they are the ones of the configuration. */
  readonly functions?: Readonly<Record<string, RollFunction>>;
  /**
   * With `functions`, can its formulas call the ones of the configuration too? False when absent. A function of the notation wins over
   * one of the program with the same name, so its formulas always read the same.
   */
  readonly takesFunctions?: boolean;
  /** The names of its own modifiers. A modifier of the program cannot have one of these names, nor be a sequence of them (Safeguard S57, docs/safeguards.md). */
  readonly modifierNames?: readonly string[];
  /** Does this text look like a formula of this notation? With `'auto'`, the first notation that says yes reads it. */
  detects?(text: string): boolean;
  /** When this notation cannot read a formula, the error may suggest another one that can. */
  readonly suggestsOthers?: boolean;
  /** The error of another notation may suggest this one. */
  readonly canBeSuggested?: boolean;
  /** Is a formula a sum of terms? True when absent. When it is not, the parts of a roll (decision D61) are put side by side, with a space between them and no sign. */
  readonly hasSum?: boolean;
  /** Its dice that show symbols, and how the symbols combine. `build.symbols` names these dice. */
  readonly symbols?: NotationSymbols;
}

/**
 * What `DiceConfig.notation` takes:
 *
 * - a notation, or a list of them: the first one reads, and the others are there for the calls and the saved formulas that
 *   ask for them. They go before the ones of the layer below, and take the place of the ones with the same name;
 * - the name of a notation that is already there: that one reads;
 * - `'auto'`, alone or as the first of a list: the look of each formula says which one reads it, and the first one reads what
 *   no other knows.
 *
 * @category Configuration
 */
export type NotationChoice = Notation | readonly (Notation | 'auto')[] | (string & {});
