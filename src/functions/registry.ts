/**
 * The registry of functions a formula can call. There is no global state: a
 * registry is built from a list, and the request carries the one to use.
 */
import { LISTS } from './lists.ts';
import { MATH } from './math.ts';
import { PERCENTILE } from './percentile.ts';
import { SAVAGE } from './savage.ts';
import type { RollFunction } from './types.ts';
import { VAMPIRE } from './vampire.ts';

/** `function` in the grammar: names joined by dots, such as `user.attack`. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
/** Names that either notation reads as a die: `d`, `dF`, `d20`, `d6fire`. */
const DIE_LIKE = /^d(f|\d\w*)?$/i;

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** Does it have the shape of a `RollFunction`? */
function isFunction(fn: unknown): boolean {
  if (typeof fn !== 'object' || fn === null) return false;
  const { args, map, evaluate } = fn as { args?: { min?: unknown; max?: unknown } | null; map?: unknown; evaluate?: unknown };
  if (!args || !isCount(args.min) || !(args.max === null || (typeof args.max === 'number' && args.max >= args.min))) return false;
  return 'map' in fn ? typeof map === 'function' : typeof evaluate === 'function';
}

/**
 * Builds a registry. It fails on a repeated name, on a name outside the
 * grammar and on a name that reads as a die, so a function never replaces
 * another one, or a die, without a warning.
 */
export function createRegistry(entries: Iterable<readonly [string, RollFunction]>): ReadonlyMap<string, RollFunction> {
  const registry = new Map<string, RollFunction>();
  for (const [name, fn] of entries) {
    // Safeguard S57 (docs/safeguards.md): a function name that reads as a die is refused, so the formula keeps its meaning.
    if (!NAME.test(name)) throw new Error(`"${name}" is not a valid function name.`);
    if (DIE_LIKE.test(name)) throw new Error(`"${name}" cannot be a function name: it reads as a die.`);
    if (registry.has(name)) throw new Error(`The function "${name}" is registered twice.`);
    if (!isFunction(fn)) throw new TypeError(`The function "${name}" is not valid: it needs "args", with "min" and "max", and "map" or "evaluate".`);
    registry.set(name, fn);
  }
  return registry;
}

/** The functions that come with the package. */
export const BUILT_IN: ReadonlyMap<string, RollFunction> = /* @__PURE__ */ createRegistry(/* @__PURE__ */ MATH.concat(LISTS, SAVAGE, PERCENTILE, VAMPIRE));
