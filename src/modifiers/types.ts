/**
 * The contract of the dice modifiers, such as `kh`, `r` or `s`. There are two
 * forms. The ones of the notation fill in the parts of the tree while the
 * formula is read, and only this package creates them. The external ones act
 * on the dice after they are rolled, and they only see the types below, never
 * the tree. Both are read in the same way and live in the same registry.
 */
import type { DiceNode, Step, Target } from '../ast.ts';
import type { DiceMessage } from '../messages.ts';

export type Modifier = BuiltInModifier | DiceModifier;

/** The registry that a request carries: each modifier under the name it is written with. */
export type ModifierRegistry = ReadonlyMap<string, Modifier>;

/** A comparison as it is written: `>=`, `<=`, `>`, `<` and `=`. */
export type Comparison = '>=' | '<=' | '>' | '<' | '=';

/** Only one modifier of each class can be on a die: explosion, success, sort, and `m`/`mt`. */
export type ModifierClass = 'explode' | 'success' | 'sort' | 'match';

/** What a built-in modifier reads after its name. */
export interface BuiltInArg {
  number: number | null;
  target: Target | null;
}

/** The modifiers of the notation. They fill in the parts of a die or of a group. */
export interface BuiltInModifier {
  takes: 'nothing' | 'number' | 'target' | 'numberAndTarget';
  /** A missing number or target is an error. */
  required: boolean;
  /** The target may come without a comparison: `r1`, `cs20`, `f1`. Without it, the comparison is needed: in `m3>4`, the 3 is the number. */
  bare: boolean;
  /** It is also valid after a group. */
  groups: boolean;
  /** The name is itself a comparison, such as `>`: a symbol that reads a target. */
  comparison?: Comparison;
  once?: ModifierClass;
  /** It is only valid after a success (`f`). */
  after?: 'success';
  /** Two modifiers can fill in the same part: `>4` and `f1` make one count. */
  build(parts: DiceParts, arg: BuiltInArg): void;
}

/** What the modifiers of a die or a group add up. The parser puts them in order at the end. */
export interface DiceParts {
  draw: DiceNode['draw'];
  critical: { success: Target[]; failure: Target[] };
  keep: Step[];
  drop: Step[];
  custom: Step[];
  hits: Target[];
  misses: Target[];
  match: Step | null;
  sort: Step | null;
}

/** The external ones. They act on the dice that are already rolled, and the name has only letters. */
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

/** What was written after the name. Null when it was not written. */
export interface ModifierArg {
  number: number | null;
  /** The condition, with its target already rolled. */
  test: ((value: number) => boolean) | null;
}

/** A die, or a piece of a group. The value follows the changes that the modifiers make. */
export interface Piece {
  readonly value: number;
  /** The faces of the die; null for a piece that is a result and not a die, such as a whole group. */
  readonly min: number | null;
  readonly max: number | null;
}

export interface ModifierDice {
  /** The dice (or pieces of a group) still kept, in the order they were rolled. It is a new list each time. */
  readonly kept: readonly Piece[];
  /** Takes the piece out of the total. Doing it again for the same piece changes nothing. */
  discard(piece: Piece): void;
  /** Draws the die again, from its own faces, and takes the whole value in place. It counts toward the limit of dice. Only for a die that is still kept. */
  reroll(piece: Piece): void;
  /** The total becomes the sum of `points` for each die kept, in place of its value. The last call wins. */
  score(points: (value: number) => number): void;
  /** A message the user can read. */
  fail(message: string | DiceMessage): never;
}
