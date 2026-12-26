/** Reads a formula with one notation as the engine does, for the tests that look at the tree. */
import type { Formula } from '../src/ast.ts';
import { obsidiandiceroller } from '../src/diceroller/parser.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import type { RollFunction } from '../src/functions/types.ts';
import { DEFAULT_LIMITS } from '../src/limits.ts';
import type { Limits } from '../src/limits.ts';
import { NO_MODIFIERS, checkReserved, extendModifiers } from '../src/modifiers/registry.ts';
import type { DiceModifier, ModifierRegistry } from '../src/modifiers/types.ts';
import { signs } from './signs.ts';
import type { Notation } from '../src/notation.ts';
import { readWith } from '../src/readers.ts';
import { plain } from './plain.ts';
import type { DicerollerDefaults } from '../src/diceroller/parser.ts';

/** Only what the parsers read of a function. */
type Functions = ReadonlyMap<string, Pick<RollFunction, 'args'>>;

export function read(definition: Notation, formula: string, functions: Functions = BUILT_IN, modifiers: ModifierRegistry = NO_MODIFIERS, limits: Limits = DEFAULT_LIMITS): Formula {
  const { node, end, rules } = readWith(definition, formula, { functions: functions as ReadonlyMap<string, RollFunction>, modifiers, limits });
  return { node, end, rules };
}

/** The plain notation. */
export const parse = (formula: string, functions?: Functions, modifiers?: ModifierRegistry, limits?: Limits): Formula => read(plain, formula, functions, modifiers, limits);

/** The notation of Dice Roller. */
export const parseFormula = (formula: string, defaults: DicerollerDefaults = {}): Formula => read(obsidiandiceroller.with(defaults), formula);

/** The signs dice. */
export const parseSigns = (formula: string): Formula => read(signs, formula);

/** A registry with these modifiers of a program, and nothing else. A repeated name is an error. */
export function createModifiers(entries: Iterable<readonly [string, DiceModifier]>): ModifierRegistry {
  const registry = extendModifiers(NO_MODIFIERS, entries, false);
  checkReserved(registry, [plain]);
  return registry;
}
