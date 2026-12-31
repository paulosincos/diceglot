/**
 * The package with five notations in it, for the tests that are not about choosing one: `plain` first and `signs`, which
 * are of the tests, and the three of the package. `createEngine` and the loose functions start from there.
 * `tests/config.test.ts` looks at the package as it is.
 */
import * as api from '../src/index.ts';
import type { DiceConfig, DiceEngine } from '../src/index.ts';
import { plain } from './plain.ts';
import { signs } from './signs.ts';

export * from '../src/index.ts';
export { plain, signs };

export const ALL = [plain, api.obsidiandiceroller, api.rpgdiceroller, signs, api.basic] as const;

api.configure({ notation: ALL });
const base = api.createEngine({ notation: ALL });

export const createEngine = (config: DiceConfig = {}): DiceEngine => base.with(config);

/** The notation of a call by its name, where Dice Roller has these defaults, for its saved formulas too. */
export function withDefaults(name: string, defaults: api.DicerollerDefaults | undefined): api.NotationChoice {
  if (!defaults) return name;
  const own = api.obsidiandiceroller.with(defaults);
  const chosen = ALL.find((one) => one.name === name);
  return !chosen || chosen.name === own.name ? own : [chosen, own];
}
