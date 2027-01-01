/**
 * What reads the formulas a roll finds on its way, for the door: the formula
 * of the roll, a saved formula with the notation it is saved for, and the text
 * of a table cell. It is on the door's side of the boundary because it uses
 * the notations, and the evaluator never does.
 *
 * Safeguard S25 (docs/safeguards.md): inside one call, each text is read once.
 * The memo lives and dies with the call, and it has two `Map`s, because a saved
 * formula and a cell are not read the same way.
 */
import { hasDiceOrCall } from './ast.ts';
import type { Formula, NotationSymbols, Rules, SymbolId, Symbols } from './ast.ts';
import { checkReading } from './check.ts';
import { DiceError, isOfAnotherCopy } from './errors.ts';
import type { ReadCell, ReadFormula } from './evaluator/index.ts';
import { createRegistry } from './functions/registry.ts';
import { message } from './messages.ts';
import type { Notation, NotedReading } from './notation.ts';
import { notationNamed } from './notations.ts';
import { contextOf } from './context.ts';
import type { Settings } from './types.ts';

/**
 * How many times a text was really read, by the part of the roll it came from. Only the tests use it, to see the memo
 * at work: `index.ts` does not export it, and the tests set it to zero before each case.
 * `main` counts each reading of the formula of the roll, with the notation of the roll and with the other one that
 * `failure` tries to suggest.
 */
export const readCounts = { formula: 0, cell: 0, main: 0 };

/** What the engine makes of a notation once: the rules with nothing left out, and the registry of its own functions. */
const known = /* @__PURE__ */ new WeakMap<Notation, Rules>();

/** The symbols of a notation with nothing left out. A symbol that `order` forgets goes to its end, so none is lost in a result. */
function symbolsOf({ dice, cancels = [], countsAs = [], highlight = {}, order = [], names = {} }: NotationSymbols): Symbols {
  const all = new Set<SymbolId>(order);
  for (const faces of Object.values(dice)) for (const face of faces) for (const symbol of face) all.add(symbol);
  for (const [, symbol] of countsAs) all.add(symbol);
  return { dice, cancels, countsAs, highlight, order: [...all], names };
}

/** The rules of the formulas of `definition`. */
export function rulesOf(definition: Notation): Rules {
  let rules = known.get(definition);
  if (!rules) {
    const { name, functions, symbols } = definition;
    rules = { highlight: 'any', averageOfCount: 'error', countsSavedFormulas: true, savedConstantAs: 'text', remainderSign: 'dividend', ...definition.rules, notation: name, ...(functions ? { functions: createRegistry(Object.entries(functions)) } : {}), ...(symbols ? { symbols: symbolsOf(symbols) } : {}) };
    known.set(definition, rules);
  }
  return rules;
}

/** The rules of a notation that takes the functions of the program beside its own, by the registry of the program. */
const joined = /* @__PURE__ */ new WeakMap<Settings['functions'], WeakMap<Rules, Rules>>();

/** The rules of `definition` for these functions of the program. What was put together is kept, so a roll does not do it again. */
function rulesWith(definition: Notation, functions: Settings['functions']): Rules {
  const rules = rulesOf(definition);
  if (!rules.functions || !definition.takesFunctions) return rules;
  let of = joined.get(functions);
  if (!of) joined.set(functions, (of = new WeakMap()));
  let both = of.get(rules);
  if (!both) of.set(rules, (both = { ...rules, functions: new Map([...functions, ...rules.functions]) }));
  return both;
}

/**
 * Runs the parser of a notation. One that uses another copy of the package reads the good formulas, and its errors are not ours:
 * this is a mistake of the program, and it says so.
 */
function parsed(definition: Notation, formula: string, context: Parameters<Notation['read']>[1]): NotedReading {
  try {
    return definition.read(formula, context);
  } catch (e) {
    // The error of the other copy says nothing of this one, and the `cause` of an error is not in the JavaScript that the package is for.
    // eslint-disable-next-line preserve-caught-error
    if (isOfAnotherCopy(e)) throw new TypeError(`The notation "${definition.name}" uses another copy of diceglot, and a program must have only one. \`npm ls diceglot\` shows them.`);
    throw e;
  }
}

/**
 * Reads `formula` with `definition`, within the limits. Throws a `DiceError`.
 * Safeguard S68 (docs/safeguards.md): the tree is checked before anything uses it. Safeguard S21: and the length, before anything is read.
 */
export function readWith(definition: Notation, formula: string, settings: Pick<Settings, 'limits' | 'functions' | 'modifiers'>): Formula {
  const { limits, functions, modifiers } = settings;
  if (formula.length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
  const rules = rulesWith(definition, functions);
  const context = contextOf({ limits, functions: rules.functions ?? functions, modifiers });
  const reading = parsed(definition, formula, context);
  const size = checkReading(reading, context.build, formula.length, rules, limits.depth);
  const { tree: node, end = formula.length, notes, closed } = reading;
  return { node, end, rules, size, ...(notes && { notes }), ...(closed && { closed }) };
}

/** Reads `formula` with the parser of `notation`, within the limits. Throws a `DiceError`. */
export function readFormula(formula: string, notation: string, settings: Settings): Formula {
  return readWith(notationNamed(notation, settings.notations), formula, settings);
}

/** What people write for a character that the notations do not know. A capital letter is tried as a small one. A comma in a number is left out (compromise C17, docs/compromises.md). */
const INSTEAD: Readonly<Record<string, string>> = { '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u00d7': '*', '\u00f7': '/', x: '*', '=': '==', w: 'd' };

/** A formula with more of these than this has no hint, so what a wrong formula costs has an end (Safeguard S71, docs/safeguards.md). */
const HINTS = 8;

/** The character of an error that says "this does not fit", and its place from 0. */
function misfit(e: unknown): { char: string; at: number } | null {
  return e instanceof DiceError && e.detail.code === 'unexpected' ? { char: e.detail.vars.char, at: e.detail.vars.pos - 1 } : null;
}

/**
 * The error of a formula, with what to write in the place of the character that does not fit. The hint is only given when the notation
 * reads the formula with it (D104), so it is never a guess.
 */
function withHint(error: unknown, formula: string, read: (text: string) => Formula): unknown {
  const first = misfit(error);
  if (!first) return error;
  let text = formula;
  let wrong = first;
  let hint = '';
  for (let tries = 0; tries < HINTS; tries++) {
    const { char, at } = wrong;
    const small = char.toLowerCase();
    const instead = Object.prototype.hasOwnProperty.call(INSTEAD, char) ? INSTEAD[char] : small !== char ? small : null;
    if (instead === null || !text.startsWith(char, at)) return error;
    text = text.slice(0, at) + instead + text.slice(at + char.length);
    hint = hint || instead;
    try {
      // What was written in its place has to be in the formula, and not in a comment after it.
      return read(text).end > at ? new DiceError(message('useInstead', { char: first.char, pos: first.at + 1, instead: hint })) : error;
    } catch (e) {
      const next = misfit(e);
      // It has to go forward: the same place is wrong with the other character too.
      if (!next || next.at <= at) return error;
      wrong = next;
    }
  }
  return error;
}

/**
 * Reads the formula of the roll. It is not memoized: it is read once for the roll, and once more with the other notation when that is asked.
 * `hints` is false for who only asks if the notation reads it.
 */
export function readMain(formula: string, notation: string, settings: Settings, hints = true): Formula {
  readCounts.main++;
  try {
    return readFormula(formula, notation, settings);
  } catch (e) {
    throw hints ? withHint(e, formula, (text) => readFormula(text, notation, settings)) : e;
  }
}

/** What was read with `notation`, by text. */
function memoOf<T>(memo: Map<string, Map<string, T>>, notation: string): Map<string, T> {
  let known = memo.get(notation);
  if (!known) memo.set(notation, (known = new Map<string, T>()));
  return known;
}

/**
 * What reads the saved formulas and the cells of one call: a saved formula with the notation it is saved for, and the text of a table
 * cell with the notation of the formula that asked for the table. A cell is a formula read to the end, with a die, a table or a function in
 * it; anything else is text.
 */
export function readersOf(settings: Settings): { read: ReadFormula; readCell: ReadCell } {
  // A saved formula, by notation and text. A failure is not kept: a function that catches the error and tries again gets the same error again.
  const formulas = new Map<string, Map<string, Formula>>();
  // A cell, by notation and text. `null` (a cell that is only text) is kept: it never changes within a call.
  const cells = new Map<string, Map<string, Formula | null>>();
  const read: ReadFormula = (text, notation) => {
    const known = memoOf(formulas, notation);
    const found = known.get(text);
    if (found) return found;
    readCounts.formula++;
    let formula: Formula;
    try {
      formula = readFormula(text, notation, settings);
    } catch (e) {
      throw withHint(e, text, (other) => readFormula(other, notation, settings));
    }
    known.set(text, formula);
    return formula;
  };
  const readCell: ReadCell = (text, notation) => {
    const known = memoOf(cells, notation);
    const found = known.get(text);
    if (found !== undefined) return found;
    readCounts.cell++;
    let cell: Formula | null;
    try {
      const formula = readFormula(text, notation, settings);
      cell = formula.end === text.length && hasDiceOrCall(formula.node) ? formula : null;
    } catch (e) {
      if (!(e instanceof DiceError)) throw e;
      cell = null;
    }
    known.set(text, cell);
    return cell;
  };
  return { read, readCell };
}
