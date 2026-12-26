/** The arithmetic of every notation: the evaluator uses it when it rolls, and a parser when it needs the value of a calculation of numbers. */
import type { Operator } from './ast.ts';
import { DiceError } from './errors.ts';
import { message } from './messages.ts';

type Calculation = (a: number, b: number, remainderSign: 'dividend' | 'divisor') => number;

const CALCULATIONS: Readonly<Record<Operator, Calculation>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b, remainderSign) => (remainderSign === 'divisor' ? a - b * Math.floor(a / b) : a % b),
  '**': (a, b) => Math.pow(a, b),
};

/**
 * What the engine gives for `a op b`: a division by zero, or a result that is not a finite number, is a `DiceError`.
 * `remainderSign` says which number gives the sign of the remainder of `%` (see `NotationRules`).
 *
 * @category Notations
 */
export function calculate(op: Operator, a: number, b: number, remainderSign: 'dividend' | 'divisor' = 'dividend'): number {
  if (b === 0 && (op === '/' || op === '%')) throw new DiceError(message('divZero'));
  const result = CALCULATIONS[op](a, b, remainderSign);
  if (!Number.isFinite(result)) throw new DiceError(message('notFinite'));
  return result;
}
