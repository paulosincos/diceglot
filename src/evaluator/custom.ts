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
}

/** An error of the modifier: ours and the ones of `fail` are readable already, anything else is a defect of the modifier. */
export function asDiceError(name: string, e: unknown): DiceError {
  if (e instanceof DiceError) return e;
  return new DiceError(message('functionFailed', { name, message: e instanceof Error ? e.message : String(e) }));
}

/** The points of a die, checked: a function that throws or gives something that is not a number is a defect of the modifier. */
function checkedPoints(name: string, points: (value: number) => number): (value: number) => number {
  return (value) => {
    let given: unknown;
    try {
      given = points(value);
    } catch (e) {
      throw asDiceError(name, e);
    }
    if (typeof given !== 'number' || !Number.isFinite(given)) throw new DiceError(message('functionResult', { name }));
    return given;
  };
}

/** Runs `step.modifier` with `arg`. Throws a `DiceError`. */
export function runCustom<U>(step: CustomStep, arg: ModifierArg, host: Host<U>): void {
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
    discard: (piece) => host.discard(unitOf(piece)),
    reroll: (piece) => {
      const unit = unitOf(piece);
      if (!host.isKept(unit)) throw new Error('A piece that is discarded cannot be rolled again.');
      host.reroll(unit);
    },
    score: (points) => host.score(checkedPoints(name, points)),
    fail: (given) => {
      throw new DiceError(given);
    },
  };
  let result: unknown;
  try {
    result = modifier.apply(dice, arg);
  } catch (e) {
    throw asDiceError(name, e);
  }
  // An async modifier gives a Promise: it is refused, and its failure must not go unhandled.
  if (typeof (result as { then?: unknown } | null)?.then === 'function') {
    (result as Promise<unknown>).then(undefined, () => undefined);
    throw new DiceError(message('functionResult', { name }));
  }
}
