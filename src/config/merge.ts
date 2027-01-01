/**
 * How a layer of configuration goes over the one below it. The result is a
 * `DiceConfig` again, so an instance can keep its config and hand it back.
 * It does not use the registries: `resolve.ts` builds those from the result.
 */
import { BUILT_IN } from '../functions/registry.ts';
import type { RollFunction } from '../functions/types.ts';
import type { DiceModifier } from '../modifiers/types.ts';
import { asChoice, chooseNotation } from '../notations.ts';
import type { Notations } from '../notations.ts';
import { isThenable } from '../types.ts';
import type { RandomInput, Resolve } from '../types.ts';
import type { DiceConfig, FunctionsConfig } from './types.ts';

/**
 * Two `resolve` in one: `upper` first, and `lower` for a name it does not know. When `upper` gives a Promise, the
 * answer of `lower` waits for it (a Promise that gives `undefined` is not an answer either). The two get the same context.
 */
export function chainResolve(upper: Resolve, lower: Resolve): Resolve {
  return (name, context) => {
    const found = upper(name, context);
    if (isThenable(found)) return Promise.resolve(found).then((answer) => answer ?? lower(name, context));
    return found ?? lower(name, context);
  };
}

/** What there is before any layer. */
const NO_NOTATIONS: Notations = { notations: [], notation: '' };

/** Takes a key out of the way when its value is `undefined`, so an explicit `undefined` means "not set". */
function defined<T extends object>(object: T): T {
  for (const key of Object.keys(object) as (keyof T)[]) if (object[key] === undefined) delete object[key];
  return object;
}

/**
 * One layer of functions over a registry: starts again from the functions of the package when the layer says
 * `builtIns`, takes the `remove` names out, then puts the `add` ones in. A name to remove that is not there
 * is a typo, so it throws.
 */
export function applyFunctions(below: ReadonlyMap<string, RollFunction>, layer: FunctionsConfig): Map<string, RollFunction> {
  const { builtIns, add = {}, remove = [] } = layer;
  const registry = new Map(builtIns === undefined ? below : builtIns ? BUILT_IN : []);
  for (const name of remove) {
    if (!registry.has(name) && !Object.prototype.hasOwnProperty.call(add, name)) throw new Error(`The function "${name}" cannot be removed: there is no function with that name.`);
    registry.delete(name);
  }
  for (const [name, fn] of Object.entries(add)) registry.set(name, fn);
  return registry;
}

/** The registry a stored `FunctionsConfig` stands for. */
export function functionsOf(config: FunctionsConfig | undefined): ReadonlyMap<string, RollFunction> {
  return config ? applyFunctions(BUILT_IN, config) : BUILT_IN;
}

/** Two `FunctionsConfig` in one that gives the same registry as the two applied one after the other. */
function mergeFunctions(a: FunctionsConfig | undefined, b: FunctionsConfig): FunctionsConfig {
  // Throws for a name that cannot be removed, the same as applying the layers one by one.
  applyFunctions(functionsOf(a), b);
  const builtIns = b.builtIns !== undefined ? b.builtIns : a?.builtIns;
  const fresh = b.builtIns !== undefined;
  const taken = new Set(b.remove ?? []);
  const kept = { ...(fresh ? {} : a?.add) };
  for (const name of taken) delete kept[name];
  // No key is set one by one: `__proto__` is a name as any other, and `add[name] = fn` would lose it.
  const add: Record<string, RollFunction> = { ...kept, ...b.add };
  const remove = new Set(fresh ? [] : (a?.remove ?? []));
  // Only a function of the package goes to `remove`: a name that was only in `add` of the layer below just leaves it.
  if (builtIns !== false) for (const name of taken) if (BUILT_IN.has(name)) remove.add(name);
  for (const name of Object.keys(b.add ?? {})) remove.delete(name);
  const merged: FunctionsConfig = { add: Object.freeze(add), remove: Object.freeze([...remove]) };
  if (builtIns !== undefined) merged.builtIns = builtIns;
  return Object.freeze(merged);
}

/** `b` over `a` for a plain object of options: key by key, and a key that is `undefined` leaves the one below. */
function shallow<T extends object>(a: T | undefined, b: T): T {
  return Object.freeze(defined({ ...a, ...b }));
}

// Safeguard S26 (docs/safeguards.md): the config is frozen one level deep, and only the plain objects in it: never `random`, a function or what `table` gives.
/** Puts `top` over `below`, in the `merge` mode. Neither is changed; the result is frozen (shallow). */
export function mergeConfig(below: DiceConfig, top: DiceConfig): Readonly<DiceConfig> {
  const merged: DiceConfig = {};
  if (top.notation === undefined) {
    if (below.notation !== undefined) merged.notation = below.notation;
  } else {
    const from = below.notation === undefined ? NO_NOTATIONS : chooseNotation(NO_NOTATIONS, below.notation);
    merged.notation = asChoice(chooseNotation(from, top.notation));
  }
  const pick = <K extends 'average' | 'table' | 'symbolName' | 'detail' | 'rollDice'>(key: K): void => {
    const value = top[key] !== undefined ? top[key] : below[key];
    if (value !== undefined) (merged as Record<K, unknown>)[key] = value;
  };
  pick('average');
  pick('table');
  pick('symbolName');
  pick('detail');
  pick('rollDice');
  // `null` is no source either, as in a roll.
  const random: RandomInput | undefined = top.random !== undefined && top.random !== null ? top.random : below.random;
  if (random !== undefined && random !== null) merged.random = random;
  if (top.resolve && below.resolve) {
    merged.resolve = chainResolve(top.resolve, below.resolve);
  } else if (top.resolve || below.resolve) {
    merged.resolve = top.resolve ?? below.resolve;
  }
  if (top.limits || below.limits) merged.limits = shallow(below.limits, top.limits ?? {});
  if (top.functions) merged.functions = mergeFunctions(below.functions, top.functions);
  else if (below.functions) merged.functions = below.functions;
  if (top.modifiers || below.modifiers) {
    const add: Record<string, DiceModifier> = { ...below.modifiers?.add, ...top.modifiers?.add };
    merged.modifiers = Object.freeze({ add: Object.freeze(add) });
  }
  return Object.freeze(merged);
}
