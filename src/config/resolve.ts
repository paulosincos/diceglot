/**
 * From layers of configuration to the `Settings` the parsers and the evaluator
 * read: the registries are built here, once, so a roll never builds them.
 */
import { BUILT_IN } from '../functions/registry.ts';
import type { RollFunction } from '../functions/types.ts';
import { DEFAULT_LIMITS } from '../limits.ts';
import { NO_MODIFIERS, checkReserved, extendModifiers } from '../modifiers/registry.ts';
import type { DiceModifier, ModifierRegistry } from '../modifiers/types.ts';
import type { Notation } from '../notation.ts';
import { chooseNotation } from '../notations.ts';
import type { Settings } from '../types.ts';
import { applyFunctions, chainResolve } from './merge.ts';
import type { DiceConfig } from './types.ts';

/** What a roll uses when no layer says otherwise: the defaults of the package. */
export const DEFAULT_SETTINGS: Readonly<Settings> = /* @__PURE__ */ Object.freeze({
  notations: /* @__PURE__ */ Object.freeze([]),
  notation: '',
  average: false,
  random: undefined,
  resolve: undefined,
  functions: BUILT_IN,
  modifiers: NO_MODIFIERS,
  table: undefined,
  symbolName: undefined,
  limits: DEFAULT_LIMITS,
  detail: 'full',
  rollDice: undefined,
});

/** The registries a layer built, kept for the next call that passes the same `add` object. */
interface Built<T> {
  below: unknown;
  extra: readonly unknown[];
  registry: T;
}
// Safeguard S27 (docs/safeguards.md): the registry of an `add` object is built once, and read again by identity.
const builtFunctions = new WeakMap<object, Built<ReadonlyMap<string, RollFunction>>>();
const builtModifiers = new WeakMap<object, Built<ModifierRegistry>>();

/** Counts of registries built, for the tests of the registries kept. Not exported by `index.ts`. */
export const buildCounts = { functions: 0, modifiers: 0 };

function functionsOver(below: ReadonlyMap<string, RollFunction>, layer: NonNullable<DiceConfig['functions']>): ReadonlyMap<string, RollFunction> {
  // The registry is built once for an `add` (or `remove`) object, and read again by identity.
  const key = layer.add ?? layer.remove;
  const extra = [layer.builtIns, layer.remove];
  const kept = key ? builtFunctions.get(key) : undefined;
  if (kept && kept.below === below && kept.extra[0] === extra[0] && kept.extra[1] === extra[1]) return kept.registry;
  buildCounts.functions++;
  const registry = applyFunctions(below, layer);
  if (key) builtFunctions.set(key, { below, extra, registry });
  return registry;
}

function modifiersOver(below: ModifierRegistry, add: Readonly<Record<string, DiceModifier>>): ModifierRegistry {
  const kept = builtModifiers.get(add);
  if (kept && kept.below === below) return kept.registry;
  buildCounts.modifiers++;
  const registry = extendModifiers(below, Object.entries(add), true);
  builtModifiers.set(add, { below, extra: [], registry });
  return registry;
}

/** The notations each registry of modifiers was checked with. */
const checked = new WeakMap<ModifierRegistry, readonly Notation[]>();

/** Safeguard S57 (docs/safeguards.md): no modifier of the program has a name that a notation of the engine reads as its own. It is checked once for each registry and its notations. */
function checkNames(modifiers: ModifierRegistry, notations: readonly Notation[]): void {
  if (modifiers.size === 0) return;
  const before = checked.get(modifiers);
  if (before && notations.every((one) => before.includes(one))) return;
  checkReserved(modifiers, notations);
  checked.set(modifiers, notations);
}

/** One layer over `Settings`. The layer is already checked. */
export function overlay(below: Settings, layer: DiceConfig): Settings {
  const settings: Settings = { ...below };
  if (layer.notation !== undefined) Object.assign(settings, chooseNotation(below, layer.notation));
  if (layer.average !== undefined) settings.average = layer.average;
  if (layer.detail !== undefined) settings.detail = layer.detail;
  if (layer.random !== undefined && layer.random !== null) settings.random = layer.random;
  if (layer.table !== undefined) settings.table = layer.table;
  if (layer.symbolName !== undefined) settings.symbolName = layer.symbolName;
  if (layer.rollDice !== undefined) settings.rollDice = layer.rollDice;
  if (layer.resolve) settings.resolve = below.resolve ? chainResolve(layer.resolve, below.resolve) : layer.resolve;
  if (layer.limits) settings.limits = Object.freeze({ ...below.limits, ...definedOnly(layer.limits) });
  if (layer.functions) settings.functions = functionsOver(below.functions, layer.functions);
  if (layer.modifiers?.add) settings.modifiers = modifiersOver(below.modifiers, layer.modifiers.add);
  if (settings.modifiers !== below.modifiers || settings.notations !== below.notations) checkNames(settings.modifiers, settings.notations);
  return settings;
}

function definedOnly<T extends object>(object: T): T {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(object)) if (value !== undefined) kept[key] = value;
  return kept as T;
}

/** The settings of a stored config: the layers it was made of, over the defaults of the package. */
export function settingsOf(config: DiceConfig): Settings {
  return overlay(DEFAULT_SETTINGS, config);
}
