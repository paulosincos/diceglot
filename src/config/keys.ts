/**
 * The keys of an object of the config. An object may have the one of a base config as its prototype, and `config.limits` reads
 * it there, so its keys are read there too. What every object has is not a key, even when a library put it in `Object.prototype`.
 */
export function keysOf(object: object): string[] {
  const keys: string[] = [];
  for (const key in object) if (Object.prototype.hasOwnProperty.call(object, key) || !(key in Object.prototype)) keys.push(key);
  return keys;
}

/**
 * The functions of an `add` object. One that is `undefined` is not set, as any other key: `{ add: { bonus: withBonus ? bonus : undefined } }`.
 * Only its own keys count, because a name of it is a word of a formula.
 */
export function entriesOf<T>(add: Readonly<Record<string, T | undefined>>): [string, T][] {
  return Object.entries(add).filter((entry): entry is [string, T] => entry[1] !== undefined);
}

/** The keys that are set, in a new object: an explicit `undefined` means "not set". */
export function definedOnly<T extends object>(object: T): Partial<T> {
  const kept: Partial<T> = {};
  for (const key of keysOf(object) as (keyof T)[]) if (object[key] !== undefined) kept[key] = object[key];
  return kept;
}
