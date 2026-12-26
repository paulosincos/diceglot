/** `floor`, `ceil`, `round` and `abs`, and `max` and `min`. */
import { message } from '../messages.ts';
import type { FunctionArg, FunctionContext, RollFunction, RolledItem, RollingFunction, ValueFunction } from './types.ts';

export const mapping = (map: (value: number) => number): ValueFunction => ({ args: { min: 1, max: 1 }, map });

/** The result with the largest (or smallest) number among every result of every argument; a tie goes to the first. */
export function extreme(name: string, better: (a: number, b: number) => boolean): RollingFunction {
  return {
    args: { min: 1, max: null },
    evaluate(args: FunctionArg[], ctx: FunctionContext) {
      let best: RolledItem | null = null;
      let bestValue = 0;
      for (const arg of args) {
        for (const item of arg.roll().items) {
          if (item.value.kind !== 'number') ctx.fail(message('notNumber'));
          const value = item.value.kind === 'number' ? item.value.value : 0;
          if (best === null || better(value, bestValue)) {
            best = item;
            bestValue = value;
          }
        }
      }
      if (best === null) ctx.fail(message('functionArgs', { name }));
      return { items: [best] };
    },
  };
}

export const MATH: [string, RollFunction][] = [
  ['floor', mapping(Math.floor)],
  ['ceil', mapping(Math.ceil)],
  // Math.round rounds halves up, so round(2.5) is 3 and round(-2.5) is -2.
  ['round', mapping(Math.round)],
  ['abs', mapping(Math.abs)],
  ['max', extreme('max', (a, b) => a > b)],
  ['min', extreme('min', (a, b) => a < b)],
];
