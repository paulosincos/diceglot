/**
 * The tree the parsers build, and the evaluator rolls. Every notation writes
 * this same tree: what differs between them is in the nodes and in `Rules`,
 * never in a question the evaluator asks. Positions are 0-based offsets into
 * the formula as written; `end` is exclusive and never includes spaces. A
 * node does not include the `[label]`s around it: the labels stay in the
 * text, and only a `FormulaArg` remembers the label that names its results.
 */

import type { DiceMessage } from './messages.ts';
import type { RollFunction } from './functions/types.ts';
import type { DiceModifier } from './modifiers/types.ts';

/**
 * A place in the text of the formula.
 *
 * @category Notations
 */
export interface Span {
  /** Where it starts, from 0. */
  start: number;
  /** Just past its last character. */
  end: number;
}

/**
 * How a die is compared with a target. `>` and `<` do not include the target,
 * and a notation that wants them to writes `>=` and `<=`. `never` is never
 * true: the Dice Roller notation has a condition that never matches inside
 * `!` and `r` (`1d6r-=4`), and the target is still rolled.
 *
 * @category Notations
 */
export type Comparison = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'never';

/**
 * A condition such as `>4` or `=(1d6)`, with the place where it was written.
 *
 * @category Notations
 */
export type Target = Span & {
  op: Comparison;
  /** A number, or the expression that gives it. */
  value: FormulaNode;
};

/**
 * The faces of a die.
 *
 * @category Notations
 */
export type Faces =
  /** `d6`, `d%`, `dF` (-1 to 1) and `d[3-5]`. */
  | { type: 'range'; min: number; max: number }
  /** `d(2+4)`: from 1 to the value of the expression, rounded. */
  | { type: 'expr'; expr: FormulaNode }
  /** `d[1,3,5]`: exactly these faces. */
  | { type: 'list'; values: readonly number[] }
  /** `d66%`: one die for each digit, read together as a number. */
  | { type: 'digits'; digits: readonly number[] }
  /** `dS`: three dice, with stunt points on doubles. Only the Dice Roller notation has it. The count of the term is not used. */
  | { type: 'stunt' };

/**
 * Rolls one more die for each one that meets one of the targets. Without targets, for the largest face.
 *
 * @category Notations
 */
export interface Explode {
  /** The new throws are added to the same die, and are not dice of their own. */
  merge: boolean;
  /**
   * Each new throw is worth 1 less than its face, and the face is what the targets look at. With `merge: false`, a die that a
   * reroll throws again is a new throw of the chain too, and so it is worth 1 less.
   */
  penetrate: boolean;
  /** At most this many times for each die. `Infinity`, only in `draw`, leaves it to the limits of the roll. */
  times: number;
  /** Any of them is enough. */
  targets: readonly Target[];
}

/**
 * Throws a die again while it meets one of the targets. Without targets, while it shows the smallest face.
 *
 * @category Notations
 */
export interface Reroll {
  /** At most this many times for each die. `Infinity`, only in `draw`, leaves it to the limits of the roll. */
  times: number;
  /** Any of them is enough. */
  targets: readonly Target[];
}

/**
 * What happens to the dice that are already rolled, one step at a time.
 *
 * @category Notations
 */
export type Step =
  /** A die below `low` is worth `low`, and one above `high` is worth `high`; null is no bound. The steps after it see the new value. */
  | { type: 'clamp'; low: number | null; high: number | null }
  /**
   * `among`: with `'kept'`, only the dice that are kept explode, or are drawn again. With `'all'`, so do the ones that
   * are already out, and the new die of an explosion counts in the total.
   */
  | ({ type: 'explode'; among: 'kept' | 'all' } & Explode)
  | ({ type: 'reroll'; among: 'kept' | 'all' } & Reroll)
  /** A die that repeats a value is drawn again. It goes over all the dice, in rounds. */
  | { type: 'unique' }
  /**
   * Each die in turn is drawn again, up to `times`, while a die before it shows the same value and, with targets, the
   * value meets one of them. `unique` goes over all the dice in rounds, and here each die ends before the next begins.
   */
  | { type: 'uniqueInTurn'; times: number; targets: readonly Target[] }
  /**
   * `ties` says which of the equal dice the step picks, to stay in a `keep` and to go in a `drop`: the first
   * written or the last. The usual one is the first. Dice Roller always keeps the first, so a drop picks the last.
   * `skipLone`: with a single die in the term at that moment (explosions and dice already dropped counted),
   * the step does nothing.
   * `among`: with `'all'`, the dice that are already out are picked too, so `kh3dl1` takes the same die out twice.
   * With `'kept'`, the step only looks at the ones that are kept.
   */
  | { type: 'keep' | 'drop'; which: 'high' | 'low'; count: number; ties: 'first' | 'last'; skipLone: boolean; among: 'kept' | 'all' }
  /** An external modifier, with what was written after its name. The evaluator rolls the target when its turn comes. */
  | { type: 'custom'; name: string; modifier: DiceModifier; number: number | null; target: Target | null }
  /**
   * `onBoth`: what a value that is a success and a failure at once is: the two, which cancel out (`'both'`), only the
   * failure or only the success. `rollTargets`: a target that is rolled is rolled once for all the dice, or again for
   * each one. `counts`: the dice, or, after a group with a single expression, the total of the expression.
   */
  | { type: 'count'; successes: readonly Target[]; failures: readonly Target[]; onBoth: 'both' | 'failure' | 'success'; rollTargets: 'once' | 'perDie'; counts: 'dice' | 'total' }
  /** Marks the values that appear `count` times or more. `gives`: the total is still the sum (`m`), or it is how many values repeat (`mt`). */
  | { type: 'match'; gives: 'sum' | 'matches'; count: number; target: Target | null }
  /** `sorts`: the dice themselves, for the steps after it, or only the text of the breakdown. After a group, it is always the text. */
  | { type: 'sort'; order: 'asc' | 'desc'; sorts: 'dice' | 'breakdown' };

/**
 * What a die that shows no number can show, such as `success`. Each notation has its own.
 *
 * @category Results
 */
export type SymbolId = string;

/**
 * A written die of symbols, such as `2g`: how many, and its name in `NotationSymbols.dice` (`green`).
 *
 * @category Notations
 */
export type SymbolDice = Span & { count: number; name: string };

/**
 * The dice of a notation that show symbols, and how the symbols combine. Only `dice` is needed.
 *
 * @category Notations
 */
export interface NotationSymbols {
  /** The faces of each die, by its name. A face is the symbols it shows; an empty one is a blank face. */
  readonly dice: Readonly<Record<string, readonly (readonly SymbolId[])[]>>;
  /** Each pair cancels out: a success against a failure. */
  readonly cancels?: readonly (readonly [SymbolId, SymbolId])[];
  /** A symbol that also counts as another one: with `['triumph', 'success']`, a triumph counts as a success. */
  readonly countsAs?: readonly (readonly [SymbolId, SymbolId])[];
  /** The symbols that give the highlight: `max` when one of them is rolled, and `min` for the other. Without one, nothing gives it. */
  readonly highlight?: { readonly max?: SymbolId; readonly min?: SymbolId };
  /** The order in which the symbols of a result are listed. The ones it leaves out come after, in the order of the dice. */
  readonly order?: readonly SymbolId[];
  /** The name of each symbol for people, when `symbolName` of the configuration gives none. Without it, the symbol itself. */
  readonly names?: Readonly<Record<SymbolId, string>>;
}

/**
 * A term of dice, such as `4d6kh3`.
 *
 * @category Notations
 */
export type DiceNode = Span & {
  type: 'dice';
  /** Null for a single die; a calculated count, as in `(1d4)d6`, is its expression. */
  count: FormulaNode | null;
  /** What happens to the fraction of a calculated count: it is rounded, or cut. */
  rounding: 'round' | 'truncate';
  /** What a count below zero does: it rolls nothing, or it rolls that many dice and subtracts them. */
  negativeCount: 'none' | 'subtract';
  faces: Faces;
  /** When a die is critical: it changes the highlight, never the total. */
  critical: {
    /** Without targets, the largest face is a success and the smallest a failure. */
    extremes: boolean;
    successes: readonly Target[];
    failures: readonly Target[];
  };
  /** What a target of `draw` is compared with: the value of the die, or with the position of the face (1 to 3 on a Fate die). */
  compares: 'value' | 'position';
  /**
   * What happens while each die is drawn: a die ends, with its explosions and rerolls, before the next one is thrown. In
   * `steps`, the same acts on dice that were all thrown. Rerolls that end share their times: two of them with `times: 1`
   * throw a die again once.
   */
  draw: {
    explode: Explode | null;
    rerolls: readonly Reroll[];
  };
  /** What happens to the dice already rolled, in this order. */
  steps: readonly Step[];
};

/**
 * An argument of a group or a function. `label` is the `[name]` that ends it.
 *
 * @category Notations
 */
export type FormulaArg = Span & {
  expr: FormulaNode;
  label?: string;
};

/**
 * The operators of a calculation. `**` is a power.
 *
 * @category Notations
 */
export type Operator = '+' | '-' | '*' | '/' | '%' | '**';

/**
 * A node of the tree of a formula, made with `Build`.
 *
 * @category Notations
 */
export type FormulaNode =
  | (Span &
      (
        | { type: 'number'; value: number }
        | { type: 'paren'; expr: FormulaNode }
        /** A sign before an expression; `+` leaves the value as it is. */
        | { type: 'sign'; sign: '+' | '-'; expr: FormulaNode }
        | { type: 'binary'; op: Operator; left: FormulaNode; right: FormulaNode }
        /** A saved formula or a number, by its name. */
        | { type: 'name'; name: string }
        /** `stepsStart` is where the text of the steps starts (`kh1`): the breakdown drops it from there on. */
        | { type: 'group'; args: readonly FormulaArg[]; steps: readonly Step[]; stepsStart: number | null }
        | { type: 'call'; name: string; args: readonly FormulaArg[] }
        /**
         * A table, such as `[[Weapons]]` or `[[Weapons|2]]`. `name` is what the program is asked for
         * (`Weapons`), and `column` is the number of the column, from 1, or null.
         */
        | { type: 'table'; name: string; column: number | null }
        /**
         * An inline roll, such as `[[2d6]]`. `expr` is rolled on its own and is worth a finished
         * number, as a value, a count, faces or a target. Its dice are not pieces of what is around it.
         */
        | { type: 'inline'; expr: FormulaNode }
        /** Dice of symbols, such as `2g1y`. What each one shows is in `Notation.symbols`. */
        | { type: 'symbols'; dice: readonly SymbolDice[] }
      ))
  | DiceNode;

/**
 * The nodes of one type.
 *
 * @category Notations
 */
export type FormulaNodeOf<T extends FormulaNode['type']> = Extract<FormulaNode, { type: T }>;

/**
 * What holds for every formula of a notation. What is left out has the most common value.
 *
 * @category Notations
 */
export interface NotationRules {
  /** `any`, when absent: one critical die is enough. `all`: every die kept shows the largest face, or the smallest. */
  highlight?: 'any' | 'all';
  /** What an average does with a count of successes: it is an error, when absent, or the count is ignored and the dice are added. */
  averageOfCount?: 'error' | 'ignoreCount';
  /** A saved formula, and a die of an average, count toward the limit of dice. True when absent. */
  countsSavedFormulas?: boolean;
  /** What the breakdown shows for a saved formula with nothing rolled in it: its text, when absent, or its total. */
  savedConstantAs?: 'text' | 'total';
  /** Which number gives the sign of the remainder of `%`: with `'dividend'`, when absent, `-7%3` is -1, and with `'divisor'` it is 2. */
  remainderSign?: 'dividend' | 'divisor';
  /** The mark that starts the comment, in the text after the formula. Without it, that text is not a comment. */
  commentMark?: RegExp;
}

/** The symbols of a notation, with nothing left out: `order` has every one of them. */
export interface Symbols extends Required<Omit<NotationSymbols, 'highlight'>> {
  readonly highlight: { readonly max?: SymbolId; readonly min?: SymbolId };
}

/** What holds for a whole formula, not for a die: the rules of its notation, with nothing left out. */
export interface Rules extends Required<Omit<NotationRules, 'commentMark'>>, Pick<NotationRules, 'commentMark'> {
  /** The notation the formula is written in. The cell of a table is read with the notation of the formula that asked for the table. */
  notation: string;
  /** The functions a formula of this notation can call, when they are always the same. Without it, they are the ones of the settings. */
  functions?: ReadonlyMap<string, RollFunction>;
  /** The symbols of its dice. The engine takes a node of symbols only from a notation that has them (`check.ts`). */
  symbols?: Symbols;
}

/**
 * Does the tree have a die, of numbers or of symbols, a table, an inline roll or a function call anywhere?
 * Safeguard S22 (docs/safeguards.md): a loop and a list of what is left, not a call for each level, so a
 * chain of thousands of operators cannot overflow the stack.
 *
 * @category Notations
 */
export function hasDiceOrCall(node: FormulaNode): boolean {
  const todo: FormulaNode[] = [node];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    switch (next.type) {
      case 'dice':
      case 'call':
      case 'table':
      case 'inline':
      case 'symbols':
        return true;
      case 'binary':
        todo.push(next.right, next.left);
        break;
      case 'sign':
      case 'paren':
        todo.push(next.expr);
        break;
      case 'group':
        for (let i = next.args.length - 1; i >= 0; i--) todo.push(next.args[i].expr);
        break;
      default:
        break;
    }
  }
  return false;
}

/** The nodes a step reads besides the dice: its targets. */
function stepNodes(step: Step): FormulaNode[] {
  switch (step.type) {
    case 'explode':
    case 'reroll':
    case 'uniqueInTurn':
      return step.targets.map((target) => target.value);
    case 'count':
      return [...step.successes, ...step.failures].map((target) => target.value);
    case 'match':
    case 'custom':
      return step.target ? [step.target.value] : [];
    default:
      return [];
  }
}

/** How many dice a term rolls when its count is worth `asked`, 0 or less for none, and whether they are subtracted. */
export function diceIn({ rounding, negativeCount }: DiceNode, asked: number): { quantity: number; negative: boolean } {
  const count = rounding === 'round' ? Math.round(asked) : Math.trunc(asked);
  const negative = negativeCount === 'subtract' && count < 0;
  return { quantity: negative ? -count : count, negative };
}

/** The nodes inside a node, in the order the evaluator and the readers visit them: counts, faces and targets included. */
export function childrenOf(node: FormulaNode): FormulaNode[] {
  switch (node.type) {
    case 'paren':
    case 'sign':
    case 'inline':
      return [node.expr];
    case 'binary':
      return [node.left, node.right];
    case 'call':
      return node.args.map((arg) => arg.expr);
    case 'group': {
      const found = node.args.map((arg) => arg.expr);
      for (const step of node.steps) found.push(...stepNodes(step));
      return found;
    }
    case 'dice': {
      const found: FormulaNode[] = [];
      if (node.count) found.push(node.count);
      if (node.faces.type === 'expr') found.push(node.faces.expr);
      const { explode, rerolls } = node.draw;
      for (const target of explode?.targets ?? []) found.push(target.value);
      for (const { targets } of rerolls) for (const target of targets) found.push(target.value);
      for (const target of node.critical.successes) found.push(target.value);
      for (const target of node.critical.failures) found.push(target.value);
      for (const step of node.steps) found.push(...stepNodes(step));
      return found;
    }
    default:
      return [];
  }
}

/**
 * How many nodes the tree has, targets, counts and faces included: the work of reading it, for the limit of steps.
 * Safeguard S22 (docs/safeguards.md): a list of what is left, so a long chain cannot overflow the stack.
 */
export function countNodes(node: FormulaNode): number {
  let count = 0;
  const todo: FormulaNode[] = [node];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    count++;
    for (const child of childrenOf(next)) todo.push(child);
  }
  return count;
}

export interface Formula {
  node: FormulaNode;
  /** Where the formula stops and the free text begins. */
  end: number;
  rules: Rules;
  /** How many nodes the tree has, when it was counted. */
  size?: number;
  /** What the notation says of the reading. */
  notes?: readonly DiceMessage[];
  /** It takes nothing beside it without parentheses. */
  closed?: boolean;
}
