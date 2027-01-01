/**
 * The keys of an object of the config. An object may have the one of a base config as its prototype, and `config.limits` reads
 * it there, so its keys are read there too. What every object has is not a key, even when a library put it in `Object.prototype`.
 */
export function keysOf(object: object): string[] {
  const keys: string[] = [];
  for (const key in object) if (Object.prototype.hasOwnProperty.call(object, key) || !(key in Object.prototype)) keys.push(key);
  return keys;
}

/** The keys that are set, in a new object: an explicit `undefined` means "not set". */
export function definedOnly<T extends object>(object: T): Partial<T> {
  const kept: Partial<T> = {};
  for (const key of keysOf(object) as (keyof T)[]) if (object[key] !== undefined) kept[key] = object[key];
  return kept;
}
