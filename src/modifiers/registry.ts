/**
 * The registry of the modifiers a formula can use. There is no global state:
 * a registry is built from a list, and the request carries the one to use.
 * The modifiers of the notation are always in it, and the external ones are
 * added to them.
 */
import { ROLL20_MODIFIERS } from './roll20.ts';
import type { BuiltInModifier, DiceModifier, Modifier, ModifierRegistry } from './types.ts';

/** The name of an external modifier: only lower case letters, so a symbol can never be one. */
const NAME = /^[a-z]+$/;

/**
 * A name made only of modifiers of the notation (`khd`, `sf`, `dd`) would
 * change the reading of formulas that work today: `4d6khd1` is `kh` and then `d1`.
 */
const SEQUENCE = new RegExp(
  `^(?:${ROLL20_MODIFIERS.map(([name]) => name)
    .filter((name) => NAME.test(name))
    .sort((a, b) => b.length - a.length)
    .join('|')})+$`,
);

const TAKES = ['nothing', 'number', 'target'];

export const isExternal = (modifier: Modifier): modifier is DiceModifier => 'apply' in modifier;

/**
 * Builds a registry with the modifiers of the notation and `externals`. It
 * fails on a name outside `^[a-z]+$`, on a repeated name, and on a name that
 * is a sequence of modifiers of the notation, so an external modifier never
 * changes the meaning of a formula that already works.
 */
export function createModifiers(externals: Iterable<readonly [string, DiceModifier]> = []): ModifierRegistry {
  const registry = new Map<string, Modifier>(ROLL20_MODIFIERS);
  for (const [name, modifier] of externals) {
    if (!NAME.test(name)) throw new Error(`"${name}" is not a valid modifier name: use lower case letters only.`);
    if (SEQUENCE.test(name)) throw new Error(`"${name}" cannot be a modifier name: it reads as modifiers of the notation.`);
    if (registry.has(name)) throw new Error(`The modifier "${name}" is registered twice.`);
    if (typeof modifier?.apply !== 'function' || !TAKES.includes(modifier.takes)) throw new Error(`The modifier "${name}" is not valid: it needs "takes" and "apply".`);
    registry.set(name, modifier);
  }
  return registry;
}

/** The modifiers that come with the notation. */
export const BUILT_IN_MODIFIERS: ModifierRegistry = createModifiers();

/** The registry of a request: the one it carries, or the one of the notation. */
export const modifiersOf = (request: { modifiers?: ModifierRegistry }): ModifierRegistry => request.modifiers ?? BUILT_IN_MODIFIERS;

/** What the parser needs from a registry, put in order once. */
export interface Lookup {
  /** The ones of the notation that a die can have, and the ones that a group can have, longest name first. */
  die: [string, BuiltInModifier][];
  group: [string, BuiltInModifier][];
  /** The external ones, longest name first. */
  external: [string, DiceModifier][];
}

const lookups = new WeakMap<ModifierRegistry, Lookup>();

const longestFirst = <T>(a: [string, T], b: [string, T]): number => b[0].length - a[0].length;

export function lookupOf(registry: ModifierRegistry): Lookup {
  let lookup = lookups.get(registry);
  if (!lookup) {
    const builtIn: [string, BuiltInModifier][] = [];
    const external: [string, DiceModifier][] = [];
    registry.forEach((modifier, name) => (isExternal(modifier) ? external.push([name, modifier]) : builtIn.push([name, modifier])));
    builtIn.sort(longestFirst);
    external.sort(longestFirst);
    lookup = { die: builtIn, group: builtIn.filter(([, modifier]) => modifier.groups), external };
    lookups.set(registry, lookup);
  }
  return lookup;
}
