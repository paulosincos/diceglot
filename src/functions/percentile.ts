/** `bonus` and `penalty`: a d100 with more than one die for the tens, as in Call of Cthulhu. */
import type { FunctionArg, FunctionContext, RolledDie, RollingFunction } from './types.ts';

/** What the two dice of a d100 have on their faces. */
const TENS: readonly number[] = /* @__PURE__ */ Object.freeze([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
const UNITS: readonly number[] = /* @__PURE__ */ Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

/** More dice than any table uses, and few enough to read. */
const MOST = 10;

/** 00 and 0 together are 100. */
const joined = (tens: RolledDie, units: RolledDie): number => tens.value + units.value || 100;

/**
 * The average of the lowest, or of the highest, of the `dice` totals that share the die of the units. Whatever this die
 * shows, the ten totals are equally likely and 10 apart.
 */
function averageOf(dice: number, lowest: boolean): number {
  let steps = 0;
  for (let i = 1; i <= 9; i++) steps += (i / 10) ** dice;
  return 5.5 + 10 * (lowest ? steps : 9 - steps);
}

/** One die for the units and `1 + n` for the tens: the lowest of the totals they make, or the highest. */
const percentile = (lowest: boolean): RollingFunction => ({
  args: { min: 1, max: 1 },
  evaluate([count]: FunctionArg[], ctx: FunctionContext) {
    const more = count.integer(1, MOST);
    if (ctx.average) return averageOf(more + 1, lowest);
    const dice = ctx.throwDice([...Array.from({ length: more + 1 }, () => TENS), UNITS]);
    const units = dice[dice.length - 1];
    let tens = dice[0];
    for (const die of dice.slice(1, -1)) {
      // On a tie, the first one stays.
      if (lowest ? joined(die, units) < joined(tens, units) : joined(die, units) > joined(tens, units)) tens = die;
    }
    const value = joined(tens, units);
    // The highlight of a 1d100: the dice alone would have one for each 0 and each 9.
    return { items: [{ value: { kind: 'number', value }, dice: [tens, units], highlight: value === 100 ? 'max' : value === 1 ? 'min' : null }] };
  },
});

export const PERCENTILE: [string, RollingFunction][] = [
  ['bonus', percentile(true)],
  ['penalty', percentile(false)],
];
