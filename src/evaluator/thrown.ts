/**
 * The numbers of the thrown dice of a roll: 0, 1, 2 and so on, in the order they are thrown, whoever throws them. A die
 * that is thrown again keeps its number, and an explosion is a new die. `DieTrace.thrownIds` has the ones a die of the
 * result is made of (decision D60).
 *
 * This is the only place that gives a number, and it does not know about `rollDice`: `outside.ts` only takes the numbers from here.
 */
import type { Die, Run } from './types.ts';

/** The number of a new thrown die. */
export const newThrown = (run: Run): number => run.nextThrown++;

/** The number of a new thrown die of `sides` faces; null for a die of one face, which has nothing to throw. */
export const nextThrown = (run: Run, sides: number): number | null => (sides < 2 ? null : newThrown(run));

/** Writes down that the thrown die `thrownId` is part of the value of `die`. */
export function addId(die: Die, thrownId: number | null): void {
  if (thrownId !== null) die.thrownIds?.push(thrownId);
}

/** Says that a die of `sides` faces was thrown for `die`: a new one, or, in a reroll, its first one again. */
export function giveThrow(run: Run, die: Die, reroll: boolean, sides: number): void {
  const { thrownIds } = die;
  if (thrownIds === null) return;
  // The same die is thrown again, and the explosions that were added to it do not count any more.
  if (reroll) thrownIds.splice(1);
  else addId(die, nextThrown(run, sides));
}

/** The number of a die: the first one, when explosions were added to it. */
export const firstId = (die: Die): number | null => die.thrownIds?.[0] ?? null;

/** The number of the die of the formula that `die` comes from. */
export const headId = (die: Die): number | null => firstId(die.from ?? die);
