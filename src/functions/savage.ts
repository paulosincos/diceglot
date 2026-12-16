/** `wild`: the Savage Worlds trait and wild die test. */
import { message } from '../messages.ts';
import type { FunctionArg, FunctionContext, RollFunction, RolledItem } from './types.ts';

/** A natural 1 on the die as written; the first die of a part is never an extra from an explosion. */
const snakeEye = (item: RolledItem): boolean => item.dice.length > 0 && item.dice[0].natural === 1;

const wild: RollFunction = {
  args: { min: 2, max: 2 },
  evaluate([traitArg, wildArg]: FunctionArg[], ctx: FunctionContext) {
    const trait = traitArg.roll().parts;
    const wildParts = wildArg.roll().parts;
    if (trait === null || wildParts === null) ctx.fail(message('notParts', { name: 'wild' }));
    if (wildParts.length > 1) ctx.fail(message('oneWildDie', { name: 'wild' }));
    if (trait.length === 0 || wildParts.length === 0 || [...trait, ...wildParts].some((part) => part.dice.length === 0)) {
      ctx.fail(message('needsDice', { name: 'wild' }));
    }
    const wildDie = wildParts[0];

    // The N largest among the trait dice and the wild die: the smallest goes out, the first on a tie.
    const all = [...trait, wildDie];
    const value = (item: RolledItem): number => (item.value.kind === 'number' ? item.value.value : 0);
    let out = 0;
    for (let i = 1; i < all.length; i++) if (value(all[i]) < value(all[out])) out = i;
    const kept = all.filter((_, i) => i !== out);

    // A critical failure: more than half of the trait dice and the wild die show a natural 1. An average never fails.
    const critical = !ctx.average && trait.filter(snakeEye).length * 2 > trait.length && snakeEye(wildDie);
    const items = kept.map((item): RolledItem => ({ ...item, highlight: critical ? 'min' : null }));
    return critical ? { items, notes: [message('criticalFailure')] } : { items };
  },
};

export const SAVAGE: [string, RollFunction][] = [['wild', wild]];
