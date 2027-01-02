/**
 * What the dice engine hands to a program: the shape of a result and of a
 * roll request. A program reads these through `index.ts`, never a parser.
 */

import type { SymbolId } from './ast.ts';
import type { RollFunction } from './functions/types.ts';
import type { DiceMessage } from './messages.ts';
import type { Limits } from './limits.ts';
import type { ModifierRegistry } from './modifiers/types.ts';
import type { Notation } from './notation.ts';

/**
 * Visual emphasis: is-max, is-min or both at once (is-mixed, only in a notation whose highlight is `any`).
 *
 * @category Results
 */
export type Highlight = 'max' | 'min' | 'mixed' | null;

/**
 * The value of a single result. `Result*` and `ItemValue` are the output side: the final result in `Outcome`. A custom function sees `Rolled*` instead.
 *
 * @category Results
 */
export type ItemValue =
  /** A numeric total: "2d6+3" → 10. */
  | { kind: 'number'; value: number }
  /** Ready-made text, from templates or oracles: "Yes, but...". */
  | { kind: 'text'; text: string }
  /** A count of symbols, from dice of symbols: 2 successes, 1 threat. A program shows each `symbol` in its own words (see `DiceConfig.symbolName`). */
  | { kind: 'tally'; items: { symbol: string; count: number }[] };

/**
 * What a roll gives: one result, or a list of independent results.
 *
 * @category Results
 */
export type ResultValue =
  | ItemValue
  /** Several independent results: six attributes, a few attacks. Always two or more. */
  | { kind: 'list'; items: ResultItem[] };

/**
 * One result of a list in the final result (output side; a custom function sees `RolledItem`).
 *
 * @category Results
 */
export interface ResultItem {
  /** The label written after the roll, such as `Damage` in `2d6[Damage]`. */
  label?: string;
  /** No nested lists. */
  value: ItemValue;
  /** The emphasis of this result. */
  highlight: Highlight;
}

/**
 * What a successful roll gives.
 *
 * @category Results
 */
export interface Outcome {
  /** Always true: it tells a result from a `Failure`. */
  ok: true;
  /** The id of this roll: the `rollId` of the call, or one the engine made (`roll-1`, `roll-2`...), which no other roll of this program gets while it runs. */
  rollId: string;
  /** The formula as given. */
  formula: string;
  /** The notation that read it (`'auto'` already decided). */
  notation: string;
  /** The free text after the formula, in a notation that has it, without the marks that start it and trimmed; null when there is none. */
  comment: string | null;
  /** The number, when the result is one number; null for a list, a text or a tally. */
  total: number | null;
  /** The numbers of the result: `[total]` for one number, every number of a list whose items are all numbers, and `[]` otherwise. */
  totals: number[];
  /** A line ready to show people: `2d6+3 = [4, 2]+3 = 9`. Its wording is not a contract. */
  text: string;
  /** The result: a number, a text, symbols or a list. */
  value: ResultValue;
  /** The formula with its rolls, such as "[3, 5d] + 2"; empty when there is nothing to show. */
  breakdown: string;
  /** The emphasis of the whole roll. */
  highlight: Highlight;
  /** Extra lines, such as stunt points. */
  notes: DiceMessage[];
  /** True when the roll shows averages instead of random numbers. */
  average: boolean;
  /** Every numeric die, in the order it was made (the dice of saved formulas, of function arguments and the ones a function rolled too). Empty with `detail: 'none'`. */
  dice: DieTrace[];
  /** How each part of the formula was resolved, as a tree that follows the formula; null unless `detail` is `'full'`. */
  trace: TraceNode | null;
  /** Each text the roll read besides `formula` (saved formulas and table cells), once each, in the order first read. The trace points into it. Empty unless `detail` is `'full'`. */
  texts: string[];
  /** Every random number used, in order. `random.sequence(outcome.draws)` rolls the same again. Always there. */
  draws: number[];
}

/**
 * How much of how a roll went to put in the result: all of it, the dice only, or none of it.
 *
 * @category Results
 */
export type Detail = 'full' | 'dice' | 'none';

/**
 * A numeric die of a roll, copied out of the evaluator: the result does not point to its inside.
 *
 * @category Results
 */
export interface DieTrace {
  /** Its place among the dice of the result, from 0. It is not the number of a thrown die: see `thrownIds`. */
  id: number;
  /** The `id` of the die whose explosion made this one; null for a die written in the formula. */
  from: number | null;
  /** `dice`: a die of a term such as `4d6`. `function`: a die a function rolled with `ctx.rollDie` or `ctx.throwDice`. */
  origin: 'dice' | 'function';
  /** The smallest face. */
  min: number;
  /** The largest face. */
  max: number;
  /** The number on each face, when a function threw the die with a list of them (`ctx.throwDice`); not set for the others. */
  faces?: number[];
  /** What counts in the total. */
  value: number;
  /** The face after the rerolls and before the explosions are added. */
  natural: number;
  /** Every face drawn for this die, in order: a reroll, a `u` and every draw of a `!!` add one. Empty in an average. For a die of digits (`d66%` in the Dice Roller notation), just `[natural]`. */
  rolls: number[];
  /**
   * False when a modifier, or a group around the die, took it out of the total. It is about the place where the die was rolled: a die
   * inside an inline roll or in the argument of a function can be kept there, and not be in the total. The `trace` says the rest.
   */
  kept: boolean;
  /** Mark `r`: it was rolled again. */
  rerolled: boolean;
  /** Mark `!`: it exploded. */
  exploded: boolean;
  /** Mark `u`: it was drawn again to be different. */
  unique: boolean;
  /** Mark `m`: it matched another die. */
  matched: boolean;
  /** Mark `*`: it counted as a success. */
  success: boolean;
  /** Mark `-`: it counted as a failure. */
  failure: boolean;
  /** A critical success, by `cs` or by the largest face. */
  criticalSuccess: boolean;
  /** A critical failure, by `cf` or by the smallest face. */
  criticalFailure: boolean;
  /**
   * The thrown dice that its value is made of, by their numbers (0, 1, 2... in each roll). It is nearly always one. It has
   * more when one die of the result joins many thrown dice: `!!` adds the explosions, and `d66%` reads two dice as one
   * number. It is empty when nothing is thrown: a die of one face, and every die of an average. The numbers are unique in
   * the roll, and their order is not a contract.
   */
  thrownIds: number[];
  /** Only in a roll made from a list of parts (see `edit`): true when every throw in the value of this die was made before, and false when one was made now. */
  reused?: boolean;
}

/**
 * What a list of parts does with the dice when its texts change:
 *
 * - `'none'`: a die that still fits stays where it is, and the others are discarded;
 * - `'samePart'` (the default): a die that lost its place may take a new place of its own part;
 * - `'removed'`: a die that lost its place may take a new place of any part;
 * - `'all'`: every die is given again, in the order it was rolled.
 *
 * A place that no die takes is rolled.
 *
 * @category Editing
 */
export type Redistribute = 'none' | 'samePart' | 'removed' | 'all';

/**
 * A new die that an explosion made, in a `PartDie`.
 *
 * @category Editing
 */
export interface PartExplosion {
  /** Its place in the order of the roll. */
  id: number;
  /** Its faces, in order: more than one when it was rolled again. */
  rolls: number[];
  /** The numbers of its thrown dice, as in `DieTrace.thrownIds`. */
  thrownIds: number[];
}

/**
 * A die that fell for a part, with its explosions. It is what happened: editing the text of the part does not change it.
 *
 * @category Editing
 */
export interface PartDie {
  /** Its place in the order of the roll. */
  id: number;
  /** The type of the die: `d6`, `dF`, `d[1,3,5]`, or the kind of a die of symbols, such as `green`. A face only serves a die of the same type. */
  die: string;
  /** Its faces, in order: more than one when it was rolled again. For a die of symbols, the position of the face, from 1. */
  rolls: number[];
  /** What the face of a die of symbols shows; not set for the others. */
  symbols?: SymbolId[];
  /** The new dice that its explosions made. */
  explosions: PartExplosion[];
  /** The numbers of its thrown dice, as in `DieTrace.thrownIds`. Empty for a die that has none. */
  thrownIds: number[];
  /**
   * Which term of dice of the part it is in, from 0. Null for a die that only exists while the text of the part does not
   * change: one of a saved formula, a table, a calculated count or a function, or one with a single face.
   */
  term: number | null;
  /** Which roll of the term it is in, from 0: a function such as `repeat` rolls a term many times. */
  turn: number;
  /** Set it to true to take this die, with its explosions, out of the roll: it is not used anywhere. */
  out?: boolean;
}

/**
 * How a part was when it was rolled. The engine writes it and reads it: a part whose text and dice did not change gives
 * exactly the same again. It is plain JSON, and its fields are not for a program to change.
 *
 * @category Editing
 */
export interface PartRolled {
  /** The text of the part. */
  text: string;
  /** The notation that read it. */
  notation: string;
  /** The `rollId` of the result it comes from. */
  rollId: string;
  /** The text of each term of dice. */
  terms: string[];
  /** The random numbers it used. */
  draws: number[];
  /** Every face of `dice`, to see that no one changed them. */
  faces: number[];
  /** The numbers of the thrown dice of each die of the result. */
  thrown: number[][];
  /** The first number that no thrown die of the whole result has: a new die gets a number from here on. */
  free: number;
  /**
   * The names it read, each with its number, or with the text of its formula and the notation of it. The notation is null when a
   * function asked for a name that had no formula, and `value` then says why. A formula with no notation is from 2.6.0 or before.
   */
  names: [name: string, value: number | string, notation?: string | null][];
  /**
   * The tables it used, each with the text of its cell, and the formula that the cell was rolled as: its text and its notation, or
   * null when it was none. A cell with only its text is from 2.6.0 or before.
   */
  tables: [target: string, cell: string, formula?: string | null, notation?: string][];
  /** Does it have dice, or a table, that only exist while its text does not change? */
  block: boolean;
}

/**
 * One term of the sum of a formula: `2d6+5` has two. A part of your own only needs `text`.
 *
 * @category Editing
 */
export interface RollPart {
  /** The sign before the part; `'+'` when absent. A sign at the start of `text` wins over it. */
  op?: '+' | '-';
  /** What is rolled, as written in a formula: `3d6!`, `5` or `(2d6+1)*2`. An empty text takes the part out of the formula, and keeps its dice. */
  text: string;
  /** The dice that fell for it; `edit` gives them. */
  dice?: readonly PartDie[];
  /** How the part was when it was rolled; `edit` gives it. */
  rolled?: PartRolled;
}

/**
 * Where a die goes, in a `PartPreview`.
 *
 * @category Editing
 */
export interface PreviewDie {
  /** `kept`: it stays in its place. `moved`: it goes to another place. `new`: it will be rolled. `discarded`: it does not count any more. */
  state: 'kept' | 'moved' | 'new' | 'discarded';
  /** The type of the die, as in `PartDie`. */
  die: string;
  /** Its faces; empty for a new die. */
  rolls: number[];
  /** What the face of a die of symbols shows; not set for the others. */
  symbols?: SymbolId[];
  /** The explosions that go with it. */
  explosions: PartExplosion[];
  /** The numbers of its thrown dice; empty for a new die. */
  thrownIds: number[];
  /** The place in the list of the part where it fell; null for a new die. */
  from: number | null;
}

/**
 * What a part will do with its dice; `preview` gives one for each part of the list.
 *
 * @category Editing
 */
export interface PartPreview {
  /** The sign of the part. */
  op: '+' | '-';
  /** Its text, with no sign and no spaces around it. */
  text: string;
  /** The dice of the part, in the order they are rolled, and after them the ones that fell for it and are discarded. */
  dice: PreviewDie[];
  /** Does it have something new that is only known when it is rolled, such as a saved formula, a table, a calculated count, or how many times a function rolls? It is also true when one call of a function rolls this part with others. Then `dice` may not have every die, or may have more. */
  unknown: boolean;
}

/**
 * A die of a node of the trace: its `id` in `outcome.dice`, and whether it is kept at that point of the formula.
 *
 * @category Results
 */
export interface DieRef {
  /** The `id` of the die in `outcome.dice`. */
  id: number;
  /** Whether the die counts at that point of the formula. */
  kept: boolean;
}

/**
 * What every node of the trace has. `start` and `end` are offsets in the text the node belongs to: the formula that was
 * rolled, or `outcome.texts[f.text]` for the nearest `TraceFormula` `f` above it.
 *
 * @category Results
 */
export interface TraceNodeBase {
  /** Where the node starts in its text. */
  start: number;
  /** Where the node ends in its text (not included). */
  end: number;
  /** What the node gave: one value, or a list. */
  value: ResultValue;
}

/**
 * A saved formula or a table cell that was read as a formula, and rolled.
 *
 * @category Results
 */
export interface TraceFormula {
  /** Where its text is: `outcome.texts[text]`. */
  text: number;
  /** The notation that read it. */
  notation: string;
  /** How it was resolved. */
  root: TraceNode;
}

/**
 * How a part of the formula was resolved. The tree follows the formula, and each node says where it is in the text
 * (`nodeText`) and what it gave. It is plain JSON.
 *
 * @category Results
 */
export type TraceNode =
  /** A number written in the formula. */
  | (TraceNodeBase & { kind: 'number' })
  /** An expression in parentheses. */
  | (TraceNodeBase & { kind: 'paren'; expr: TraceNode })
  /** A sign before an expression. */
  | (TraceNodeBase & { kind: 'unary'; sign: '+' | '-'; expr: TraceNode })
  /** A calculation with two sides. */
  | (TraceNodeBase & { kind: 'binary'; op: '+' | '-' | '*' | '/' | '%' | '**'; left: TraceNode; right: TraceNode })
  /** A term of dice, such as `4d6kh3`. */
  | (TraceNodeBase & {
      kind: 'dice';
      /** The expression of a calculated count (`(1d4)d6`), or null. */
      count: TraceNode | null;
      /** The expression of calculated faces (`d(2+4)`), or null. */
      faces: TraceNode | null;
      /** The rolled targets (`>1d4`, `r(1d2)`), in the order they were rolled. */
      targets: TraceNode[];
      /** The dice of the term, as they are at the end of this term. */
      dice: DieRef[];
      /** The text the faces give for themselves (`d66%`, `dS` in the Dice Roller notation), or null. */
      shown: string | null;
    })
  /** A group, such as `{4d6}kh3`. */
  | (TraceNodeBase & {
      kind: 'group';
      /** The expressions of the group. */
      args: TraceNode[];
      /** The rolled targets of its modifiers, in the order they were rolled. */
      targets: TraceNode[];
      /** What the group kept and dropped: a die, or a whole argument. `dice` are ids in `outcome.dice`. */
      units: { value: number; kept: boolean; dice: number[] }[];
    })
  /** A call of a function. */
  | (TraceNodeBase & {
      kind: 'call';
      name: string;
      /** Each argument, with every time the function worked it out (at most `limits.results`). */
      args: { start: number; end: number; label?: string; evaluations: TraceNode[]; omitted: number }[];
      /** The dice the function rolled by itself. */
      dice: DieRef[];
      /** The names that the function asked for with `ctx.resolve`, each one once. Absent when there are none. */
      names?: {
        name: string;
        /** The number; null when the name is not one. */
        value: number | null;
        /** The saved formula, which the engine did not roll: its text is `outcome.texts[formula.text]`. Null when the name has none. */
        formula: Pick<TraceFormula, 'text' | 'notation'> | null;
        /** The text of the `{ error }` that `resolve` gave. Null when there was none. */
        error: string | null;
      }[];
    })
  /** A name: a number, or a saved formula. */
  | (TraceNodeBase & {
      kind: 'name';
      name: string;
      /** The saved formula, rolled; null when the name is a number. */
      formula: TraceFormula | null;
    })
  /** A table, such as `[[Weapons]]`. */
  | (TraceNodeBase & {
      kind: 'table';
      target: string;
      column: number | null;
      /** The cell that was picked: its text is `outcome.texts[cell]`. */
      cell: number;
      /** The cell read as a formula, rolled; null for a number or a text. */
      formula: TraceFormula | null;
    })
  /** An inline roll, such as `[[2d6]]`. */
  | (TraceNodeBase & { kind: 'inline'; expr: TraceNode })
  /** Dice of symbols, such as `2g1y`. */
  | (TraceNodeBase & {
      kind: 'symbols';
      /** Each written die, with the face each one showed. A face is the symbols it shows; none is a blank face. */
      dice: { start: number; end: number; faces: SymbolId[][] }[];
      /** Every symbol shown, before anything counted as another or cancelled out. */
      rolled: { symbol: SymbolId; count: number }[];
    })
  /** What was left out of the tree because it is too big. */
  | {
      kind: 'omitted';
      /** How many nodes were left out here, past `limits.traceNodes` or the depth of the tree. */
      count: number;
    };

/**
 * What a row of a table gives for one cell. The text is the cell as the table has it;
 * `formula` is set when the program reads the whole cell as a roll of its own, with the
 * notation that reads it.
 *
 * @category Rolling
 */
export interface TableCell {
  /** The cell as the table has it. */
  text: string;
  /** The cell as a roll of its own, when the program reads it that way. */
  formula?: { formula: string; notation: string };
}

/**
 * A table the program has already read.
 *
 * @category Rolling
 */
export interface TableSource {
  /**
   * Picks a row and gives its cell. It uses `random` exactly once, and `column` is the
   * number written in the link (1 or more), or null when there is none.
   */
  pick(random: () => number, column: number | null): TableCell | { error: string };
}

/**
 * What `resolve` knows about a name.
 *
 * @category Rolling
 */
export type Resolved =
  /** A number. */
  | number
  /** A saved formula, with its notation already decided. */
  | { formula: string; notation: string }
  /** A saved formula that cannot be used; the text is the reason. */
  | { error: string };

/**
 * Gives numbers from 0 up to, but not including, 1.
 *
 * @category Random
 */
export interface RandomSource {
  /** The next number. */
  next(): number;
}

/**
 * What `DiceConfig.random` takes: a source, or a function like `Math.random`.
 *
 * @category Random
 */
export type RandomInput = RandomSource | (() => number);

/**
 * The part of `AbortSignal` the package reads (the project has no DOM types), so any `AbortSignal` fits.
 *
 * @category Rolling
 */
export interface AbortSignalLike {
  /** True once the signal was aborted. */
  readonly aborted: boolean;
  /** Why it was aborted. `rollAsync` rejects with it. */
  readonly reason?: unknown;
  /** Calls `listener` when the signal aborts. */
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  /** Takes the listener away. */
  removeEventListener(type: 'abort', listener: () => void): void;
}

/**
 * What a loader (`resolve` and `table`) gets besides what it is asked for. It is always there, and empty in a roll that is not asynchronous.
 *
 * @category Rolling
 */
export interface LoadContext {
  /** Set by `rollAsync`: stop the work when it aborts. */
  signal?: AbortSignalLike;
}

/**
 * Gives what is known about a name, or undefined. With `rollAsync` it may give a `Promise` of that; `roll` throws
 * a `TypeError` for a `Promise`, because it cannot wait.
 *
 * @category Rolling
 */
export type Resolve = (name: string, context: LoadContext) => Resolved | undefined | Promise<Resolved | undefined>;

/**
 * Gives the table of a `[[...]]` target; see `DiceConfig.table`. With `rollAsync` it may give a `Promise` of that;
 * `roll` throws a `TypeError` for a `Promise`, because it cannot wait.
 *
 * @category Rolling
 */
export type TableLookup = (
  target: string,
  context: LoadContext,
) => TableSource | { error: string } | undefined | Promise<TableSource | { error: string } | undefined>;

/**
 * A die the engine needs from outside; see `DiceConfig.rollDice`.
 *
 * @category Rolling
 */
export interface DieRequest {
  /**
   * The number of the thrown die, in this roll: 0, 1, 2... An explosion is a new die, with a number of its own. A reroll
   * throws the same die again, so the number is the one it had. `DieTrace.thrownIds` says which dice of the result it is in.
   */
  thrownId: number;
  /** The `thrownId` of the die of the formula whose explosions made this one, or null for a die written in the formula. */
  from: number | null;
  /** `throw`: the first throw of a die of the formula. `explosion`: a new die, because one exploded. `reroll`: the die is thrown again (`r`, `ro`, `u`, or a modifier of your own). */
  reason: 'throw' | 'explosion' | 'reroll';
  /** How many faces, always 2 or more. The answer is a whole number from 1 to it. */
  sides: number;
  /** The smallest face: 1 on a d6, -1 on a Fate die. */
  min: number;
  /** The largest face. */
  max: number;
  /** The faces in the order of their positions, for a die that lists them: the numbers of `d[1,3,5]`, or the symbols of each face of a die of symbols (an empty list is a blank face). Null for any other die. */
  faces: readonly number[] | readonly (readonly string[])[] | null;
}

/**
 * The answers of `rollDice`: one for each die asked for, in the same order. Each one is the position of the face, from 1 to `sides`
 * (the number itself on a d6 or a d20; 1, 2 and 3 are -1, 0 and +1 on a Fate die), or null to let the engine roll that die with `random`.
 *
 * @category Rolling
 */
export type DieAnswers = readonly (number | null)[];

/**
 * What `rollDice` gets besides the dice: which roll they are for, and the `signal` of the call.
 *
 * @category Rolling
 */
export interface RollDiceContext extends LoadContext {
  /** The roll the dice are for: the same in every call of `rollDice` for one roll, and in `Outcome.rollId`. It is the `rollId` of the call, or one that the engine made. */
  rollId: string;
}

/**
 * Gives the faces of the dice the engine asks for; see `DiceConfig.rollDice`. With `rollAsync` it may give a `Promise` of
 * them; `roll` throws a `TypeError` for a `Promise`, because it cannot wait.
 *
 * @category Rolling
 */
export type RollDice = (dice: readonly DieRequest[], context: RollDiceContext) => DieAnswers | Promise<DieAnswers>;

/**
 * What a loader gives back to the evaluator while `rollAsync` is waiting: the name or the table is not here yet. It
 * never leaves the package (`index.ts` does not export it) and no message says it. Safeguard S35 (docs/safeguards.md):
 * it stops the roll the same way as a table that is not loaded, even inside a function that catches the error.
 */
export const NOT_LOADED: unique symbol = Symbol('not loaded');

/** Is `value` a Promise, or anything with a `then` function? */
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

/**
 * The configuration of a roll once every layer is put together and the registries are built.
 * The parsers and the evaluator get this and nothing else; it stays inside the package.
 */
export interface Settings {
  /** The notations of the engine, the default first. */
  notations: readonly Notation[];
  /** The name of the one that reads, or `'auto'`. Empty when there is none. */
  notation: string;
  average: boolean;
  random: RandomInput | undefined;
  resolve: Resolve | undefined;
  functions: ReadonlyMap<string, RollFunction>;
  modifiers: ModifierRegistry;
  table: TableLookup | undefined;
  symbolName: ((symbol: string) => string) | undefined;
  limits: Limits;
  detail: Detail;
  rollDice: RollDice | undefined;
}

/**
 * Refuses what is not a function or a source. `undefined` and `null` are none, so `Math.random` is used.
 * Safeguard S16 (docs/safeguards.md): it is a TypeError before the roll, even for `1+2`.
 */
export function checkSource(input: unknown, where: string): void {
  if (input === undefined || input === null || typeof input === 'function') return;
  if (typeof input === 'object' && typeof (input as { next?: unknown }).next === 'function') return;
  throw new TypeError(`${where} must be a function that returns a number from 0 up to 1, or a source with a next() method (see the random namespace).`);
}
