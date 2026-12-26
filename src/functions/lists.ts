/** `each` opens a result in several; `repeat` rolls an argument again. */
import { message } from '../messages.ts';
import type { FunctionArg, FunctionContext, RollFunction, RolledItem } from './types.ts';

const each: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate([arg]: FunctionArg[], ctx: FunctionContext) {
    const { parts } = arg.roll();
    if (parts === null) ctx.fail(message('notParts', { name: 'each' }));
    // Nothing to open, as in each(0d6).
    if (parts.length === 0) ctx.fail(message('needsDice', { name: 'each' }));
    // Safeguard S2 (docs/safeguards.md): at most `limits.results` results in a list (the same number as the evaluator).
    if (parts.length > ctx.limits.results) ctx.fail(message('tooManyResults', { max: ctx.limits.results }));
    return { items: parts };
  },
};

const repeat: RollFunction = {
  args: { min: 2, max: 2 },
  evaluate([count, arg]: FunctionArg[], ctx: FunctionContext) {
    const times = count.integer(1, ctx.limits.results);
    const items: RolledItem[] = [];
    for (let i = 0; i < times; i++) {
      // A list is never nested: the results of each roll join the same list.
      for (const item of arg.roll().items) items.push(item);
      if (items.length > ctx.limits.results) ctx.fail(message('tooManyResults', { max: ctx.limits.results }));
    }
    return { items };
  },
};

export const LISTS: [string, RollFunction][] = [
  ['each', each],
  ['repeat', repeat],
];
