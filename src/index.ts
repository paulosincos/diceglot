/**
 * The only door into the dice engines. A program checks and rolls formulas
 * here and reads the result types from here; nothing outside `src/` imports
 * an engine directly (`tests/boundary.test.ts` enforces it).
 *
 * The caller decides which engine reads a formula (`RollRequest.engine`).
 * This file reads the formula with the parser of that engine, and the
 * evaluator rolls the tree; a saved formula is read with the parser of its own
 * engine, so one engine can use the saved formulas of the other.
 *
 * Nothing here is translated: a failure is a `DiceMessage`, with a code, its
 * values and the English text.
 */
import type { Formula, Node } from './ast.ts';
import { DiceError } from './errors.ts';
import { evaluateFormula, functionsOf } from './evaluator/index.ts';
import type { ReadCell, ReadFormula } from './evaluator/index.ts';
import type { RollFunction } from './functions/types.ts';
import type { DiceMessage } from './messages.ts';
import { modifiersOf } from './modifiers/registry.ts';
import type { ModifierRegistry } from './modifiers/types.ts';
import { parseFormula } from './diceroller/parser.ts';
import { parseNarrative } from './narrative/parser.ts';
import { parse } from './roll20/parser.ts';
import type { Engine, Outcome, RollRequest, SelectableEngine } from './types.ts';

export { DiceError } from './errors.ts';
export { formatNumber } from './format.ts';
export { isNarrative } from './narrative/parser.ts';
export { createRegistry } from './functions/registry.ts';
export { isMessage, message, textMessage } from './messages.ts';
export type { DiceMessage, MessageCode, MessageVars } from './messages.ts';
export { isName } from './names.ts';
export { reviewFormula } from './review.ts';
export type { Review } from './review.ts';
export { createModifiers } from './modifiers/registry.ts';
export type { DiceModifier, ModifierArg, ModifierDice, ModifierRegistry, Piece } from './modifiers/types.ts';
export type {
  FunctionArg,
  FunctionContext,
  FunctionResult,
  RollFunction,
  RolledDie,
  RolledItem,
  Rolled,
  RollingFunction,
  ValueFunction,
} from './functions/types.ts';
export type { SymbolId } from './ast.ts';
export type { Engine, Highlight, ItemValue, Outcome, ResultItem, ResultValue, Resolved, RollRequest, SelectableEngine, TableCell, TableSource } from './types.ts';

/**
 * Why a formula could not be checked or rolled. `otherEngine` is set when the
 * engine of the request did not read the formula and the other one does, and
 * the formula has dice or a function: a program may suggest it. Narrative dice
 * have no other engine to suggest.
 */
export type Failure = { error: DiceMessage; otherEngine?: SelectableEngine };

/** What `check` gives: where the formula ends, or why it cannot be read. */
export type CheckResult = { ok: true; end: number } | Failure;

/** What `roll` gives: the outcome, or why the formula cannot be rolled. */
export type RollResult = { outcome: Outcome } | Failure;

/** Reads `formula` with the parser of `engine`. Throws a `DiceError`. */
export function readFormula(formula: string, engine: Engine, functions: ReadonlyMap<string, RollFunction>, modifiers: ModifierRegistry): Formula {
  if (engine === 'narrative') return parseNarrative(formula);
  return engine === 'diceroller' ? parseFormula(formula) : parse(formula, functions, modifiers);
}

/** Does the tree have a die, a table or a function call anywhere? */
function hasDiceOrCall(node: Node): boolean {
  switch (node.type) {
    case 'dice':
    case 'call':
    case 'table':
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

/** The failure of `formula` with the engine of the request, and the other engine if it reads the formula and the formula has dice or a function. */
function failure(error: DiceError, formula: string, request: RollRequest): Failure {
  if (request.engine === 'narrative') return { error: error.detail };
  const other: SelectableEngine = request.engine === 'diceroller' ? 'roll20' : 'diceroller';
  try {
    const read = readFormula(formula, other, functionsOf(request), modifiersOf(request));
    if (hasDiceOrCall(read.node)) return { error: error.detail, otherEngine: other };
  } catch (e) {
    if (!(e instanceof DiceError)) throw e;
  }
  return { error: error.detail };
}

/**
 * What reads the formulas a roll finds on its way: a saved formula with the engine it is saved for, and the
 * text of a table cell. A cell is a formula of the Roll20 notation read to the end, with a die, a table or a
 * function in it; anything else is text.
 */
function readersOf(request: RollRequest): { read: ReadFormula; readCell: ReadCell } {
  const functions = functionsOf(request);
  const modifiers = modifiersOf(request);
  const read: ReadFormula = (text, engine) => readFormula(text, engine, functions, modifiers);
  const readCell: ReadCell = (text) => {
    try {
      const cell = readFormula(text, 'roll20', functions, modifiers);
      return cell.end === text.length && hasDiceOrCall(cell.node) ? cell : null;
    } catch (e) {
      if (e instanceof DiceError) return null;
      throw e;
    }
  };
  return { read, readCell };
}

/**
 * Validates `formula` without rolling it. `end` is where the formula ends and
 * free text begins; the Dice Roller engine has no free text, so it is the length
 * of the formula.
 */
export function check(formula: string, request: RollRequest): CheckResult {
  try {
    return { ok: true, end: readFormula(formula, request.engine, functionsOf(request), modifiersOf(request)).end };
  } catch (e) {
    if (e instanceof DiceError) return failure(e, formula, request);
    throw e;
  }
}

/**
 * Rolls `formula` and throws a `DiceError` when it cannot. Without the
 * suggestion of the other engine that `roll` gives: it is the plain failure.
 */
export function rollFormula(formula: string, request: RollRequest): Outcome {
  const { read, readCell } = readersOf(request);
  return evaluateFormula(read(formula, request.engine), formula, request, read, readCell);
}

/** Rolls `formula`. */
export function roll(formula: string, request: RollRequest): RollResult {
  const { read, readCell } = readersOf(request);
  let tree: Formula;
  try {
    tree = read(formula, request.engine);
  } catch (e) {
    // Only the formula of the roll gets the suggestion, never a saved formula used by name.
    if (e instanceof DiceError) return failure(e, formula, request);
    throw e;
  }
  try {
    return { outcome: evaluateFormula(tree, formula, request, read, readCell) };
  } catch (e) {
    if (e instanceof DiceError) return { error: e.detail };
    throw e;
  }
}
