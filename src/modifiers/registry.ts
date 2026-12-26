/**
 * The registry of the modifiers of a program. There is no global state: a
 * registry is built from a list, and the request carries the one to use. The
 * modifiers of a notation are not in it: a notation says their names, and no
 * modifier of a program can be read as one of them.
 */
import type { DiceModifier, ModifierRegistry } from './types.ts';

/** The name of a modifier of a program: only lower case letters, so a symbol can never be one. */
const NAME = /^[a-z]+$/;

const TAKES = ['nothing', 'number', 'target'];

const sequences = /* @__PURE__ */ new WeakMap<readonly string[], RegExp>();

/**
 * Is `name` made only of these modifiers of a notation (`khd`, `sf`, `dd`)? It would change the reading of formulas
 * that work today: `4d6khd1` is `kh` and then `d1`.
 */
function isSequence(name: string, names: readonly string[]): boolean {
  let sequence = sequences.get(names);
  if (!sequence) {
    const words = names.filter((word) => NAME.test(word)).sort((a, b) => b.length - a.length);
    sequences.set(names, (sequence = new RegExp(words.length > 0 ? `^(?:${words.join('|')})+$` : '(?!)')));
  }
  return sequence.test(name);
}

/** What the registry needs to know of a notation: the names of its own modifiers. */
export interface Reserving {
  readonly name: string;
  readonly modifierNames?: readonly string[];
}

/**
 * Puts `added` over `base`. It fails on a name outside `^[a-z]+$` and on one that is not a modifier. With `replace`, a name that is already there is replaced;
 * without it, that is an error.
 */
export function extendModifiers(base: ModifierRegistry, added: Iterable<readonly [string, DiceModifier]>, replace: boolean): ModifierRegistry {
  const registry = new Map<string, DiceModifier>(base);
  for (const [name, modifier] of added) {
    // Safeguard S57 (docs/safeguards.md): the names of a program are lower case letters, so a symbol can never be one.
    if (!NAME.test(name)) throw new Error(`"${name}" is not a valid modifier name: use lower case letters only.`);
    if (!replace && registry.has(name)) throw new Error(`The modifier "${name}" is registered twice.`);
    if (typeof modifier?.apply !== 'function' || !TAKES.includes(modifier.takes)) throw new Error(`The modifier "${name}" is not valid: it needs "takes" and "apply".`);
    registry.set(name, modifier);
  }
  return registry;
}

/** Safeguard S57 (docs/safeguards.md): a modifier of a program never changes how a working formula reads, so its name is never a modifier of one of the `notations`, nor a sequence of them. */
export function checkReserved(registry: ModifierRegistry, notations: readonly Reserving[]): void {
  for (const { name: notation, modifierNames } of notations) {
    if (!modifierNames) continue;
    for (const name of registry.keys()) if (isSequence(name, modifierNames)) throw new Error(`"${name}" cannot be a modifier name: it reads as modifiers of the notation "${notation}".`);
  }
}

/** No modifiers: what a program has until it adds some. */
export const NO_MODIFIERS: ModifierRegistry = /* @__PURE__ */ new Map<string, DiceModifier>();
