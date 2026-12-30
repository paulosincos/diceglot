/** `hunger`: a test with Hunger dice, as in the fifth edition of Vampire. */
import { message } from '../messages.ts';
import type { DiceMessage } from '../messages.ts';
import type { FunctionArg, FunctionContext, RollFunction, RolledDie } from './types.ts';
import type { Highlight } from '../types.ts';

const NAME = 'hunger';
/** A die of this face or more is a success, when the argument has no target. */
const SUCCESS = 6;
/** More than any test asks for. */
const HARDEST = 100;

/** How many dice have this natural face. */
const showing = (dice: readonly RolledDie[], face: number): number => dice.filter((die) => die.natural === face).length;

interface HungerPool {
  /** The ones that were kept. */
  dice: RolledDie[];
  successes: number;
}

/** The d10 of an argument, and its successes. No dice are fine when the argument is worth nothing, as `0d10`. */
function poolOf(arg: FunctionArg, ctx: FunctionContext): HungerPool {
  const { parts } = arg.roll();
  if (parts === null) ctx.fail(message('notParts', { name: NAME }));
  const pool: HungerPool = { dice: [], successes: 0 };
  for (const part of parts) {
    const value = part.value.kind === 'number' ? part.value.value : NaN;
    if (part.dice.length === 0 && value !== 0) ctx.fail(message('needsDice', { name: NAME }));
    if (part.dice.some((die) => die.min !== 1 || die.max !== 10)) ctx.fail(message('onlyD10', { name: NAME }));
    const dice = part.dice.filter((die) => die.kept);
    for (const die of dice) pool.dice.push(die);
    // With a target in the argument, its value is already the successes. Without one, dice that are subtracted take theirs away, as with it.
    const successes = dice.filter((die) => die.value >= SUCCESS).length;
    pool.successes += part.dice.some((die) => die.counted) ? value : value < 0 ? -successes : successes;
  }
  return pool;
}

const hunger: RollFunction = {
  args: { min: 2, max: 3 },
  evaluate([normalArg, hungerArg, difficultyArg]: FunctionArg[], ctx: FunctionContext) {
    // As for any count of successes.
    if (ctx.average) ctx.fail(message('noAverage'));
    // With no difficulty, only a test with no success is sure to fail. It is read first, so a wrong one is found before the dice are thrown.
    const difficulty = (difficultyArg as FunctionArg | undefined)?.integer(1, HARDEST) ?? 1;
    const normal = poolOf(normalArg, ctx);
    const hungry = poolOf(hungerArg, ctx);
    const dice = [...normal.dice, ...hungry.dice];
    if (dice.length === 0) ctx.fail(message('needsDice', { name: NAME }));

    // Each pair of 10 is worth four successes, and not two.
    const pairs = Math.floor(showing(dice, 10) / 2);
    const value = normal.successes + hungry.successes + 2 * pairs;
    const result = (highlight: Highlight, note?: DiceMessage) => ({
      items: [{ value: { kind: 'number' as const, value }, dice, highlight }],
      notes: note ? [note] : [],
    });

    if (value < difficulty) return showing(hungry.dice, 1) > 0 ? result('min', message('bestialFailure')) : result(null);
    if (pairs === 0) return result(null);
    return showing(hungry.dice, 10) > 0 ? result('mixed', message('messyCritical')) : result('max', message('criticalSuccess'));
  },
};

export const VAMPIRE: [string, RollFunction][] = [[NAME, hunger]];
