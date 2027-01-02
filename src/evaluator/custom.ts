/**
 * Runs an external modifier on the pieces of a die or of a group. The modifier
 * only sees `ModifierDice`, and this file is what stands between it and the
 * evaluator: it gives it pieces that cannot change the dice by themselves,
 * refuses a piece that was not given to it, and treats a failure of the
 * modifier the way a failure of an external function is treated.
 */
import { message } from '../messages.ts';
import type { Step } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { ModifierArg, ModifierDice, Piece } from '../modifiers/types.ts';
import { isThenable } from '../types.ts';
import type { Run } from './types.ts';

type CustomStep = Extract<Step, { type: 'custom' }>;

/** What a die, or a group, lets a modifier do. `U` is what the evaluator keeps for a piece: a die, or a unit of a group. */
export interface Host<U> {
  /** The pieces still kept, in the order they were rolled. */
  alive(): U[];
  isKept(unit: U): boolean;
  /** The piece for a unit; it shows the value the unit has at the moment. */
  piece(unit: U): Piece;
  discard(unit: U): void;
  reroll(unit: U): void;
  score(points: (value: number) => number): void;
  mark(unit: U, as: 'success' | 'failure'): void;
}

/** What was thrown, as the text of a message. Anything can be thrown, and also what cannot be turned into text. */
function reasonOf(e: unknown): string {
  try {
    return String(e instanceof Error ? e.message : e);
  } catch {
    return Object.prototype.toString.call(e);
  }
}

/**
 * An error of a function or a modifier: ours and the ones of `fail` are readable already, anything else is a defect of it.
 * An error of the host (the source or a callback) is none of those: it goes on as it is.
 * Safeguard S14 (docs/safeguards.md): the error of the host reaches the caller as it is, even through a function or a modifier.
 * Safeguard S49 (docs/safeguards.md): a table that is not loaded stops the roll, even if its error was turned into another one.
 * Safeguard S12 (docs/safeguards.md): a bad random number is one of them, so a modifier without a `try` gives the `RangeError`.
 */
export function asDiceError(run: Run, name: string, e: unknown): unknown {
  if (run.hostError) return run.hostError.error;
  if (run.notLoaded) return run.notLoaded;
  if (e instanceof DiceError) return e;
  return new DiceError(message('functionFailed', { name, message: reasonOf(e) }));
}

/**
 * Refuses what an asynchronous function or modifier gives: a Promise, whose failure must not go unhandled.
 * Safeguard S9 (docs/safeguards.md): it is refused, and its rejection is handled.
 */
export function refusePromise(name: string, result: unknown): void {
  if (!isThenable(result)) return;
  result.then(undefined, () => undefined);
  throw new DiceError(message('functionResult', { name }));
}

/** The points of a die, checked: a function that throws or gives something that is not a number is a defect of the modifier. */
function checkedPoints(run: Run, name: string, points: (value: number) => number): (value: number) => number {
  return (value) => {
    let given: unknown;
    try {
      given = points(value);
    } catch (e) {
      throw asDiceError(run, name, e);
    }
    if (typeof given !== 'number' || !Number.isFinite(given)) throw new DiceError(message('functionResult', { name }));
    return given;
  };
}

/** Runs `step.modifier` with `arg`. Throws a `DiceError`. */
export function runCustom<U>(run: Run, step: CustomStep, arg: ModifierArg, host: Host<U>): void {
  const { name, modifier } = step;
  // One piece for each unit, so a modifier can compare them, and no piece but these is accepted.
  const pieces = new Map<U, Piece>();
  const owners = new Map<Piece, U>();
  const pieceOf = (unit: U): Piece => {
    let piece = pieces.get(unit);
    if (!piece) {
      piece = host.piece(unit);
      pieces.set(unit, piece);
      owners.set(piece, unit);
    }
    return piece;
  };
  const unitOf = (piece: Piece): U => {
    const unit = owners.get(piece);
    if (unit === undefined) throw new Error('That piece was not given by the dice of this modifier.');
    return unit;
  };
  const dice: ModifierDice = {
    get kept() {
      return host.alive().map(pieceOf);
    },
    average: run.average,
    discard: (piece) => host.discard(unitOf(piece)),
    reroll: (piece) => {
      const unit = unitOf(piece);
      if (!host.isKept(unit)) throw new Error('A piece that is discarded cannot be rolled again.');
      host.reroll(unit);
    },
    score: (points) => host.score(checkedPoints(run, name, points)),
    mark: (piece, as) => {
      const unit = unitOf(piece);
      if (!host.isKept(unit)) throw new Error('A piece that is discarded cannot be marked.');
      if (as !== 'success' && as !== 'failure') throw new Error('A piece is marked as a success or as a failure.');
      host.mark(unit, as);
    },
    fail: (given) => {
      throw new DiceError(given);
    },
  };
  try {
    // Safeguard S59 (docs/safeguards.md): an external modifier gives nothing back, and a promise is an invalid result.
    refusePromise(name, modifier.apply(dice, arg));
  } catch (e) {
    throw asDiceError(run, name, e);
  }
}
