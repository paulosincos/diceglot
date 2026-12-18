/**
 * The tree the parsers build, and the evaluator rolls. Every notation writes
 * this same tree: what differs between them is in the nodes and in `Rules`,
 * never in a question the evaluator asks. Positions are 0-based offsets into
 * the formula as written; `end` is exclusive and never includes spaces. A
 * node does not include the `[label]`s around it: the labels stay in the
 * text, and only an `Arg` remembers the label that names its results.
 */

import type { DiceModifier } from './modifiers/types.ts';

export interface Span {
  start: number;
  end: number;
}

/**
 * How a die is compared with a target. `>` and `<` do not include the target,
 * and a notation that wants them to writes `>=` and `<=`. `never` is never
 * true: the Dice Roller notation has a condition that never matches inside
 * `!` and `r` (`1d6r-=4`), and the target is still rolled.
 */
export type Op = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'never';

/** A condition such as `>4` or `=(1d6)`, with the place where it was written. */
export type Target = Span & {
  op: Op;
  /** A number, or the expression that gives it. */
  value: Node;
};

export type Faces =
  /** `d6`, `d%`, `dF` (-1 to 1) and `d[3-5]`. */
  | { kind: 'range'; min: number; max: number }
  /** `d(2+4)`: from 1 to the value of the expression, rounded. */
  | { kind: 'expr'; expr: Node }
  /** `d[1,3,5]`: exactly these faces. */
  | { kind: 'list'; values: number[] }
  /** `d66%`: one die for each digit, read together as a number. */
  | { kind: 'digits'; digits: number[] }
  /** `dS`: three dice, with stunt points on doubles. */
  | { kind: 'stunt' };

/** What happens to the dice that are already rolled, one step at a time. */
export type Step =
  /** Rolls again on every die that matches. Without targets, the largest face. */
  | { type: 'explode'; merge: boolean; times: number; targets: Target[] }
  /** Without targets, the smallest face. */
  | { type: 'reroll'; times: number; targets: Target[] }
  | { type: 'unique' }
  /**
   * `ties` says which of the equal dice the step picks, to stay in a `keep` and to go in a `drop`: the first
   * written or the last. Roll20 picks the first. Dice Roller always keeps the first, so a drop picks the last.
   * `skipLone`: with a single die in the term at that moment (explosions and dice already dropped counted),
   * the step does nothing.
   */
  | { type: 'keep' | 'drop'; which: 'high' | 'low'; count: number; ties: 'first' | 'last'; skipLone: boolean }
  /** An external modifier, with what was written after its name. The evaluator rolls the target when its turn comes. */
  | { type: 'custom'; name: string; modifier: DiceModifier; number: number | null; target: Target | null }
  /**
   * `exclusive`: a failure wins over a success on the same value. `fresh`: a rolled
   * target is rolled again for each die that is checked, and not once for all of them.
   */
  | { type: 'count'; hits: Target[]; misses: Target[]; exclusive: boolean; fresh: boolean }
  /** `m` marks the repeated values and `mt` (`distinct`) counts the values that repeat. */
  | { type: 'match'; distinct: boolean; count: number; target: Target | null }
  /** `shownOnly`: only the order of the breakdown changes. */
  | { type: 'sort'; order: 'asc' | 'desc'; shownOnly: boolean };

/** What a narrative die can show. */
export type SymbolId = 'success' | 'failure' | 'advantage' | 'threat' | 'triumph' | 'despair' | 'light' | 'dark';

/** A written narrative die, such as `2g`: how many, and the faces of each one. A face is the symbols it shows; none is a blank face. */
export type SymbolDice = Span & { count: number; faces: readonly (readonly SymbolId[])[] };

export type DiceNode = Span & {
  type: 'dice';
  /** Null for a single die; a calculated count, as in `(1d4)d6`, is its expression. */
  count: Node | null;
  /** `round`: rounds, and 0 or less rolls nothing. `truncate`: cuts the fraction, and a negative count subtracts. */
  quantity: 'round' | 'truncate';
  faces: Faces;
  /** When a die is critical: it changes the highlight, never the total. */
  critical: {
    /** Without targets, the largest face is a success and the smallest a failure. */
    faces: boolean;
    success: Target[];
    failure: Target[];
  };
  /** A target of `draw` is compared with the value of the die, or with the position of the face (1 to 3 on a Fate die). */
  targets: 'value' | 'index';
  /** What happens while each die is drawn. */
  draw: {
    explode: { mode: 'add' | 'merge' | 'penetrate'; target: Target | null } | null;
    rerolls: { once: boolean; target: Target | null }[];
  };
  /** What happens to the dice already rolled, in this order. */
  steps: Step[];
};

/** An argument of a group or a function. `label` is the `[name]` that ends it. */
export type Arg = Span & {
  expr: Node;
  label?: string;
};

export type BinaryOp = '+' | '-' | '*' | '/' | '%' | '**';

export type Node =
  | (Span &
      (
        | { type: 'number'; value: number }
        | { type: 'paren'; expr: Node }
        /** A sign before an expression; `+` leaves the value as it is. */
        | { type: 'negate'; sign: '+' | '-'; expr: Node }
        | { type: 'binary'; op: BinaryOp; left: Node; right: Node }
        /** A saved formula or a number, by its name. */
        | { type: 'name'; name: string }
        /** `modifiersAt` is where the first modifier starts: the breakdown drops the text from there on. */
        | { type: 'group'; args: Arg[]; steps: Step[]; modifiersAt: number | null }
        | { type: 'call'; name: string; args: Arg[] }
        /**
         * A table, `[[Note#Heading]]` or `[[Note#Heading|2]]`. `target` is what is
         * written before the `|`, without the spaces around it, and `column` is the number
         * after it (1 or more), or null. The evaluator asks the request for the table.
         */
        | { type: 'table'; target: string; column: number | null }
        /**
         * An inline roll of the Roll20 notation, `[[2d6]]`. `expr` is rolled on its own and is worth a finished
         * number, as a value, a count, faces or a target. Its dice are not pieces of what is around it.
         */
        | { type: 'inline'; expr: Node }
        /**
         * Narrative dice, such as `2g1y1p`. The parser says which symbols each die can
         * show and how they combine, so the evaluator knows nothing of any game.
         */
        | {
            type: 'symbols';
            dice: SymbolDice[];
            /** Each pair cancels out: a success against a failure. */
            cancels: readonly (readonly [SymbolId, SymbolId])[];
            /** A symbol that also counts as another one: a triumph counts as a success. */
            counts: readonly (readonly [SymbolId, SymbolId])[];
            /** The symbols that give the highlight: `max` when one of them is rolled, and `min` for the other. */
            highlight: { max: SymbolId; min: SymbolId };
            /** The order in which the symbols that are left are listed. */
            order: readonly SymbolId[];
          }
      ))
  | DiceNode;

/** What holds for a whole formula, not for a die. */
export interface Rules {
  /** `any`: one critical die is enough. `all`: every die kept shows the largest face, or the smallest. */
  highlight: 'any' | 'all';
  /** An average of a count of successes ignores the count, instead of failing. */
  averageCounts: boolean;
  /** A saved formula, and a die of an average, count toward the limit of dice. */
  countsNames: boolean;
  /** A saved formula with nothing rolled in it shows as its total, and not as its text. */
  constantNames: boolean;
}

/** Does the tree have a die, a table, an inline roll or a function call anywhere? */
export function hasDiceOrCall(node: Node): boolean {
  switch (node.type) {
    case 'dice':
    case 'call':
    case 'table':
    case 'inline':
      return true;
    case 'binary':
      return hasDiceOrCall(node.left) || hasDiceOrCall(node.right);
    case 'negate':
    case 'paren':
      return hasDiceOrCall(node.expr);
    case 'group':
      return node.args.some((arg) => hasDiceOrCall(arg.expr));
    default:
      return false;
  }
}

export interface Formula {
  node: Node;
  /** Where the formula stops and the free text begins. */
  end: number;
  rules: Rules;
}
