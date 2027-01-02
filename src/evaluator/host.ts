/**
 * The calls to the callbacks of the program (`resolve`, `table`, `pick`,
 * `symbolName`) and to the random source. Whatever one of them throws, and
 * whatever it returns in the wrong shape, reaches the caller of `roll` as it
 * is: it is kept in `run.hostError`, and a function or a modifier that
 * catches it cannot turn it into `functionFailed` or into a result.
 */
import { DiceError } from '../errors.ts';
import { message, textMessage } from '../messages.ts';
import { findNotation, missingNotation } from '../notations.ts';
import { isThenable, NOT_LOADED } from '../types.ts';
import type { LoadContext, Resolved, TableCell, TableSource } from '../types.ts';
import type { Run } from './types.ts';

/** What a loader gets in a roll that is not asynchronous: nothing, but the shape of the type stays the same. */
export const NO_CONTEXT: LoadContext = /* @__PURE__ */ Object.freeze({});

/** The `DiceError`s that came from the program, and not from a formula. */
const ofProgram = new WeakSet<DiceError>();

/**
 * Says that `error` was thrown by the program: a callback, the random source, `rollDice`, a loader or an abort. So `tryRoll`
 * throws it, and does not give it as a failure of the formula, when it is a `DiceError` too (Safeguard S14, docs/safeguards.md).
 */
export function fromProgram(error: unknown): unknown {
  if (error instanceof DiceError) ofProgram.add(error);
  return error;
}

/** Was `error` thrown by the program? */
export const isFromProgram = (error: DiceError): boolean => ofProgram.has(error);

/** Keeps the first exception of the host, or the end of the steps of an attempt (`outOfSteps`), for the end of the roll (Safeguard S14, docs/safeguards.md). */
export function keepHostError(run: Run, error: unknown): void {
  run.hostError ??= { error };
}

/**
 * Stops the roll because a name or a table is not loaded yet (`rollAsync` is waiting for it). The roll goes the way of
 * a table that is not loaded (Safeguard S49 and Safeguard S35, docs/safeguards.md): the error is kept, and a function
 * or a modifier that catches it cannot make the roll go on.
 */
export function stopForLoad(run: Run, what: string): DiceError {
  // `rollAsync` waits for what is missing and rolls again, so nobody reads this text (Safeguard S70, docs/safeguards.md).
  // eslint-disable-next-line no-restricted-syntax
  run.notLoaded ??= new DiceError(textMessage(`${what} is not loaded yet.`));
  return run.notLoaded;
}

/**
 * The failure of a roll that went over its limit of steps. An attempt that has only what the ones before it left
 * (`run.cut`) cannot go on: a roll with all its steps may fit, so a function or a modifier that catches this error would
 * give another result. The error is kept, and the attempt fails with it (Safeguard S34, docs/safeguards.md).
 */
export function outOfSteps(run: Run): DiceError {
  const error = new DiceError(message('tooManySteps', { max: run.limits.steps }));
  if (run.cut) keepHostError(run, error);
  return error;
}

/** The value as short text for a message. */
export function show(value: unknown): string {
  try {
    const text = typeof value === 'string' || (typeof value === 'object' && value !== null) ? JSON.stringify(value) : String(value);
    return text === undefined ? String(value) : text.length > 60 ? `${text.slice(0, 57)}...` : text;
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/**
 * Calls a callback of the host. If it throws, the exception is kept in `run.hostError` and thrown again as it is
 * (Safeguard S14, docs/safeguards.md). What it returns is checked with `valid`; a wrong shape is a `TypeError` that
 * names the callback (Safeguard S15, docs/safeguards.md), kept the same way.
 */
function callHost<T>(run: Run, name: string, about: string | null, call: () => unknown, valid: (value: unknown) => boolean, shape: string): T {
  try {
    const value = call();
    if (isThenable(value)) {
      // Safeguard S32 (docs/safeguards.md): the roll cannot wait, so a Promise is refused, and its rejection is handled so it is not left alone.
      value.then(undefined, () => undefined);
      if (name === 'resolve' || name === 'table') {
        throw new TypeError(`${name} returned a Promise; use rollAsync to load ${name === 'resolve' ? 'names' : 'tables'} that are not ready.`);
      }
    }
    if (!valid(value)) {
      throw new TypeError(`${name} returned ${show(value)}${about === null ? '' : ` for "${about}"`}; it must return ${shape}.`);
    }
    return value as T;
  } catch (e) {
    keepHostError(run, fromProgram(e));
    throw e;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The shape of a saved formula; its notation is looked for after, so the error can say which one is missing. */
const isSaved = (value: Record<string, unknown>): value is { formula: string; notation: string } => typeof value.formula === 'string' && typeof value.notation === 'string';

const isResolved = (value: unknown): boolean =>
  value === undefined ||
  value === NOT_LOADED ||
  typeof value === 'number' ||
  (isObject(value) && ('error' in value || isSaved(value)));

/** What a function may get for a name. An `error` is a text there, as the types say: it goes to the trace, and an edit reads it. */
const isAsked = (value: unknown): boolean => isResolved(value) && !(isObject(value) && 'error' in value && typeof value.error !== 'string');

const isTableResult = (value: unknown): value is TableSource | { error: string } | undefined =>
  value === undefined ||
  value === NOT_LOADED || (isObject(value) && ('error' in value || typeof value.pick === 'function'));

/** The formula of a cell, when it has one. */
const isCellFormula = (value: unknown): boolean => !value || (isObject(value) && isSaved(value));

const isCell = (value: unknown): value is TableCell | { error: string } => isObject(value) && ('error' in value || (typeof value.text === 'string' && isCellFormula(value.formula)));

const isSymbolName = (value: unknown): value is string | undefined => value === undefined || typeof value === 'string';

/** Refuses a formula of the program with a notation that the engine does not have. It is a mistake of the program (Safeguard S15, docs/safeguards.md), so it is kept. */
function checkSaved(run: Run, where: string, notation: string): void {
  const { notations } = run.settings;
  if (findNotation(notation, notations)) return;
  const error = new TypeError(`${where}: ${missingNotation(notation, notations)}`);
  keepHostError(run, error);
  throw error;
}

/**
 * What `settings.resolve` knows about a name; `undefined` when it does not know it or there is no `resolve`. `asked`: does a
 * function ask for it? A name of the formula takes an `error` that is not a text, as it always did (D85).
 */
export function resolveName(run: Run, name: string, asked = false): Resolved | undefined {
  const { resolve } = run.settings;
  if (!resolve) return undefined;
  const found = callHost<Resolved | undefined | typeof NOT_LOADED>(run, 'resolve', name, () => resolve(name, NO_CONTEXT), asked ? isAsked : isResolved, `a number, { formula, notation }, { error }${asked ? ' with a text' : ''} or undefined`);
  if (found === NOT_LOADED) throw stopForLoad(run, `The name "${name}"`);
  if (typeof found === 'object' && 'formula' in found) checkSaved(run, `resolve, for "${name}"`, found.notation);
  return found;
}

/** The table of `settings.table` for a target; the caller has checked that `settings.table` exists. */
export function lookupTable(run: Run, lookup: NonNullable<Run['settings']['table']>, target: string): TableSource | { error: string } | undefined {
  const found = callHost<TableSource | { error: string } | undefined | typeof NOT_LOADED>(run, 'table', target, () => lookup(target, NO_CONTEXT), isTableResult, 'a table with a pick function, { error } or undefined');
  if (found === NOT_LOADED) throw stopForLoad(run, `The table "${target}"`);
  return found;
}

/** The cell a table picks. `random` is the random function of the roll. */
export function pickCell(run: Run, source: TableSource, target: string, column: number | null, random: () => number): TableCell | { error: string } {
  const cell = callHost<TableCell | { error: string }>(run, 'pick', target, () => source.pick(random, column), isCell, 'a cell with a text, or { error }');
  if ('formula' in cell && cell.formula) checkSaved(run, `pick, for "${target}"`, cell.formula.notation);
  return cell;
}

/** The name of a symbol from `settings.symbolName`; `undefined` when it gives none. */
export function symbolText(run: Run, given: (symbol: string) => string, symbol: string): string | undefined {
  return callHost(run, 'symbolName', symbol, () => given(symbol), isSymbolName, 'a text or undefined');
}
