import { rollFormula as rollThrough } from '../src/index.ts';
import type { Notation, Outcome, Resolved, RollRequest } from '../src/index.ts';
import { message } from '../src/messages.ts';
import type { DiceMessage } from '../src/messages.ts';

/** The English text the engine gives for a message: `english('error.divZero')`, `english('error.tooManyDice', { max: 10000 })`. */
export function english(key: string, vars?: Record<string, unknown>): string {
  return (message as (code: string, vars?: Record<string, unknown>) => DiceMessage)(key.replace(/^(error|result)\./, ''), vars).text;
}

/**
 * Scripted dice. `faces(6, 3, 5)` is the random sequence that makes two d6
 * show 3 and 5; join several with `script(...)` for formulas with mixed dice.
 */
export function faces(sides: number, ...values: number[]): number[] {
  return values.map((v) => (v - 0.5) / sides);
}

/** For dice whose faces run from `min` to `max` (custom ranges, Fudge from -1 to 1). */
export function ranged(min: number, max: number, ...values: number[]): number[] {
  return values.map((v) => (v - min + 0.5) / (max - min + 1));
}

/** A random source that returns `values` in order and fails if it runs out. */
export function script(...parts: number[][]): () => number {
  const values = parts.flat();
  let i = 0;
  return () => {
    if (i >= values.length) throw new Error(`The scripted dice ran out after ${values.length} rolls.`);
    return values[i++];
  };
}

/**
 * Rolls `formula` with a notation (Roll20 unless told otherwise) and throws the `DiceError`
 * the engine gives, without the hint of the facade: the plain failure of the engine.
 */
export function rollFormula(formula: string, request: Omit<RollRequest, 'notation'> = {}, notation: Notation = 'roll20'): Outcome {
  return rollThrough(formula, { notation, ...request });
}

/** A `resolve` for the Roll20 notation: numbers are note fields, and text is a saved formula of that notation. */
export function resolver(names: Record<string, number | string>): (name: string) => Resolved | undefined {
  return (name) => {
    const found = Object.prototype.hasOwnProperty.call(names, name) ? names[name] : undefined;
    return typeof found === 'string' ? { formula: found, notation: 'roll20' } : found;
  };
}
