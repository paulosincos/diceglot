/**
 * The checks of a layer of configuration, made when the layer is made (or,
 * for the layer of a call, at the start of the call). A typo in a key is a
 * `TypeError`, so it never passes in silence; a value out of range is a
 * `RangeError`.
 */
import { definedOnly, entriesOf, keysOf } from './keys.ts';
import { createRegistry } from '../functions/registry.ts';
import { DEFAULT_LIMITS, MAX_LIMITS } from '../limits.ts';
import type { Limits } from '../limits.ts';
import { NO_MODIFIERS, extendModifiers } from '../modifiers/registry.ts';
import { checkSource } from '../types.ts';
import type { Notation } from '../notation.ts';
import type { DiceModifier } from '../modifiers/types.ts';

/** A value for a message: numbers and texts as they are, anything else by its type. */
const show = (value: unknown): string => (typeof value === 'string' ? JSON.stringify(value) : typeof value === 'number' || value === null ? String(value) : typeof value);

const KEYS = ['notation', 'average', 'random', 'resolve', 'functions', 'modifiers', 'table', 'symbolName', 'limits', 'detail', 'rollDice'];
const REDISTRIBUTE: readonly unknown[] = ['none', 'samePart', 'removed', 'all'];
const FUNCTION_KEYS = ['builtIns', 'add', 'remove'];
const MODIFIER_KEYS = ['add'];
const SYMBOL_KEYS = ['dice', 'cancels', 'countsAs', 'highlight', 'order', 'names'];

// Safeguard S26 (docs/safeguards.md): a key that is not known throws a TypeError, so a typo never passes in silence.
function known(value: unknown, keys: readonly string[] | null, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(`${where} must be an object.`);
  if (keys === null) return value as Record<string, unknown>;
  for (const key of keysOf(value)) {
    if (!keys.includes(key)) throw new TypeError(`${where} has an unknown key "${key}". The keys are: ${keys.join(', ')}.`);
  }
  return value as Record<string, unknown>;
}

// Safeguard S17 (docs/safeguards.md): a limit is a whole number from 1 up to its ceiling.
// Safeguard S18 (docs/safeguards.md): `depth` and `nameDepth` have their default as the ceiling: they only go down.
function checkLimits(limits: unknown): void {
  const given = known(limits, Object.keys(DEFAULT_LIMITS), 'limits');
  for (const [name, value] of Object.entries(definedOnly(given))) {
    const max = MAX_LIMITS[name as keyof Limits];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
      const only = max === DEFAULT_LIMITS[name as keyof Limits] ? ' This limit can only be lowered.' : '';
      throw new RangeError(`limits.${name} must be a whole number from 1 up to ${max}; it is ${show(value)}.${only}`);
    }
  }
}

/** The notations that were checked, by identity: a call that gives one again pays nothing. */
const checkedNotations = new WeakSet<object>();

/** The dice of symbols of a notation. A key with a typo is an error, and a die has at least one face, which is a list of symbols. */
function checkSymbols(symbols: unknown, where: string): void {
  const { dice, cancels, countsAs, highlight } = known(symbols, SYMBOL_KEYS, where) as unknown as NonNullable<Notation['symbols']>;
  for (const [name, faces] of Object.entries(known(dice, null, `${where} (dice)`))) {
    if (!Array.isArray(faces) || faces.length === 0 || faces.some((face) => !Array.isArray(face))) throw new TypeError(`${where} must have a list of faces for ${show(name)}, and each face is a list of symbols.`);
  }
  const shown = new Set<unknown>();
  for (const faces of Object.values(dice)) for (const face of faces) for (const symbol of face) shown.add(symbol);
  for (const [, symbol] of countsAs ?? []) shown.add(symbol);
  const named = [...(cancels ?? []), ...(countsAs ?? [])].reduce<unknown[]>((all, pair) => all.concat(pair), Object.values(highlight ?? {}).filter((symbol) => symbol !== undefined));
  for (const symbol of named) if (!shown.has(symbol)) throw new TypeError(`${where} have no die that shows ${show(symbol)}.`);
}

type NotationRules = NonNullable<Notation['rules']>;

/** What each rule of a notation takes. */
const RULES: Readonly<Record<keyof NotationRules, readonly unknown[] | null>> = {
  highlight: ['any', 'all'],
  averageOfCount: ['error', 'ignoreCount'],
  countsSavedFormulas: [true, false],
  savedConstantAs: ['text', 'total'],
  remainderSign: ['dividend', 'divisor'],
  commentMark: null,
};

/** Safeguard S26 (docs/safeguards.md): a rule with a typo would be the most common one, in silence. */
function checkRules(rules: unknown, where: string): void {
  for (const [name, value] of Object.entries(definedOnly(known(rules, Object.keys(RULES), where)))) {
    const choices = RULES[name as keyof NotationRules];
    if (choices && !choices.includes(value)) throw new TypeError(`${where} have a wrong ${name}: it must be ${choices.map((choice) => JSON.stringify(choice)).join(' or ')}; it is ${JSON.stringify(value)}.`);
    if (!choices && !(value instanceof RegExp)) throw new TypeError(`${where} have a wrong ${name}: it must be a RegExp; it is ${show(value)}.`);
  }
}

function checkOneNotation(notation: unknown, where: string): asserts notation is Notation {
  if (typeof notation !== 'object' || notation === null) throw new TypeError(`${where} must be a notation; it is ${show(notation)}.`);
  if (checkedNotations.has(notation)) return;
  const { name, read, rules, functions, modifierNames, symbols } = notation as Partial<Record<keyof Notation, unknown>>;
  if (typeof name !== 'string' || name === '' || name === 'auto') throw new TypeError(`${where} must be a notation with a name of its own; its name is ${show(name)}.`);
  if (typeof read !== 'function') throw new TypeError(`The notation "${name}" must have a function "read".`);
  if (rules !== undefined) checkRules(rules, `The rules of the notation "${name}"`);
  if (functions !== undefined) createRegistry(Object.entries(known(functions, null, `The functions of the notation "${name}"`)) as Parameters<typeof createRegistry>[0]);
  if (modifierNames !== undefined && (!Array.isArray(modifierNames) || modifierNames.some((one) => typeof one !== 'string'))) throw new TypeError(`The modifierNames of the notation "${name}" must be a list of names.`);
  if (symbols !== undefined) checkSymbols(symbols, `The symbols of the notation "${name}"`);
  checkedNotations.add(notation);
}

/** A notation, a list of them, or a name. The names are looked for later: they are of the layer below. */
function checkNotation(given: unknown): void {
  if (typeof given === 'string') return;
  if (!Array.isArray(given)) return checkOneNotation(given, 'notation');
  const list = (given[0] === 'auto' ? given.slice(1) : given) as unknown[];
  if (list.length === 0) throw new TypeError('notation is a list with no notation in it.');
  const names = new Set<string>();
  for (const one of list) {
    if (typeof one === 'string') throw new TypeError(`A list of notations takes the notations, and not their names; it has ${show(one)}.${one === 'auto' ? ' "auto" can only be the first one.' : ''}`);
    checkOneNotation(one, 'Each item of the list of notations');
    if (names.has(one.name)) throw new TypeError(`There are two notations with the name "${one.name}".`);
    names.add(one.name);
  }
}

function checkFunctions(functions: unknown): void {
  const given = known(functions, FUNCTION_KEYS, 'functions');
  if (given.builtIns !== undefined && typeof given.builtIns !== 'boolean') throw new TypeError('functions.builtIns must be true or false.');
  if (given.add !== undefined) {
    const add = known(given.add, null, 'functions.add');
    // Safeguard S57 (docs/safeguards.md): the names of the functions are checked as `createRegistry` checks them.
    createRegistry(entriesOf(add) as Parameters<typeof createRegistry>[0]);
  }
  if (given.remove !== undefined && (!Array.isArray(given.remove) || given.remove.some((name) => typeof name !== 'string'))) {
    throw new TypeError('functions.remove must be a list of names.');
  }
}

function checkModifiers(modifiers: unknown): void {
  const given = known(modifiers, MODIFIER_KEYS, 'modifiers');
  if (given.add !== undefined) {
    const add = known(given.add, null, 'modifiers.add');
    // Safeguard S57 (docs/safeguards.md): the names of the modifiers are checked as the registry checks them.
    extendModifiers(NO_MODIFIERS, Object.entries(add) as [string, DiceModifier][], true);
  }
}

/** The keys that take a function. `null` is none, as it always was. */
const CALLBACKS = ['resolve', 'table', 'symbolName'] as const;

/** What to write for who gave an object of names, or of tables, in the place of a function. */
const HINTS: Partial<Record<(typeof CALLBACKS)[number], string>> = {
  resolve: ' For an object of names, give (name) => names.get(name), with a Map.',
  table: ' For an object of tables, give (name) => tables.get(name), with a Map.',
};

/**
 * Checks one layer. `ofCall` lets the keys that only a call has pass: `mode`, `rollId`, which names one roll, and
 * `redistribute`, which is for one list of parts: they are in no layer below. Throws a `TypeError` for an unknown key and a `RangeError` for a value out of range.
 */
export function validateConfig(config: unknown, ofCall = false): void {
  const given = known(config, ofCall ? [...KEYS, 'mode', 'rollId', 'redistribute'] : KEYS, 'The configuration');
  if (given.mode !== undefined && given.mode !== 'merge' && given.mode !== 'replace') {
    throw new RangeError(`mode must be "merge" or "replace"; it is ${JSON.stringify(given.mode)}.`);
  }
  if (given.redistribute !== undefined && !REDISTRIBUTE.includes(given.redistribute)) {
    throw new RangeError(`redistribute must be "none", "samePart", "removed" or "all"; it is ${JSON.stringify(given.redistribute)}.`);
  }
  if (given.notation !== undefined) checkNotation(given.notation);
  if (given.detail !== undefined && given.detail !== 'full' && given.detail !== 'dice' && given.detail !== 'none') {
    throw new RangeError(`detail must be "full", "dice" or "none"; it is ${JSON.stringify(given.detail)}.`);
  }
  if (given.average !== undefined && given.average !== null && typeof given.average !== 'boolean') throw new TypeError(`average must be true or false; it is ${show(given.average)}.`);
  for (const key of CALLBACKS) {
    const value = given[key];
    if (value !== undefined && value !== null && typeof value !== 'function') throw new TypeError(`${key} must be a function; it is ${show(value)}.${typeof value === 'object' ? (HINTS[key] ?? '') : ''}`);
  }
  // Safeguard S16 (docs/safeguards.md): a source that is not one is refused here, and not at the first roll.
  checkSource(given.random, 'random');
  if (given.rollDice !== undefined && typeof given.rollDice !== 'function') throw new TypeError(`rollDice must be a function; it is ${show(given.rollDice)}.`);
  if (given.rollId !== undefined && (typeof given.rollId !== 'string' || given.rollId === '')) throw new TypeError(`rollId must be a text that is not empty; it is ${show(given.rollId)}.`);
  if (given.limits !== undefined) checkLimits(given.limits);
  if (given.functions !== undefined) checkFunctions(given.functions);
  if (given.modifiers !== undefined) checkModifiers(given.modifiers);
}
