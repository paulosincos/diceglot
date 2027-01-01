/** The arithmetic of every notation: the evaluator uses it when it rolls, and a parser when it needs the value of a calculation of numbers. */
import type { Operator } from './ast.ts';
import { DiceError } from './errors.ts';
import { message } from './messages.ts';

type Calculation = (a: number, b: number, remainderSign: 'dividend' | 'divisor') => number;

/**
 * The remainder with the sign of `b`. It is worked out as RPG Dice Roller does (compromise C13, docs/compromises.md), and the
 * rounding of a fraction may leave it a little past 0, on the side of the other sign: then it is 0.
 */
function floored(a: number, b: number): number {
  const rest = a - b * Math.floor(a / b);
  return rest < 0 === b < 0 ? rest : 0;
}

const CALCULATIONS: Readonly<Record<Operator, Calculation>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b, remainderSign) => (remainderSign === 'divisor' ? floored(a, b) : a % b),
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
