// What the screen holds, the link (the hash of the URL), the history of rolls and the pause before `check`.
// None of this needs the package at run time, so Node can test it without `dist/`.
//
// Safeguard S37 (docs/safeguards.md): a link with limits above the default, with names or with tables only fills
// the screen (`holdsRoll`); the person has to press Roll.
// Safeguard S53 (docs/safeguards.md): a hash longer than 64 kB is ignored, with a warning.
// Safeguard S54 (docs/safeguards.md): the history keeps 10 rolls in memory, and `check` runs only after 150 ms
// without typing.
import type { Limits, SeededAlgorithm } from 'diceglot';
import { NAMES } from './notations.ts';
import type { NotationName } from './notations.ts';

/** What the field Notation has. */
export type NotationChoice = NotationName | 'auto';

/** What the screen holds. The text fields stay as they were typed. */
export interface State {
  formula: string;
  notation: NotationChoice;
  /** The "fixed seed" field. Empty means that each roll draws a new seed. */
  fixedSeed: string;
  /** The raw text of the Names area, one `name = value` for each line. */
  names: string;
  /** The raw text of the Tables area, blocks separated by an empty line. */
  tables: string;
  average: boolean;
  algorithm: SeededAlgorithm;
  /** Only the values that were set. */
  dicerollerDefaults: { count?: number; faces?: number };
  /** Only the limits that differ from the default. */
  limits: Partial<Limits>;
}

/** The largest count and the largest faces that a die of Dice Roller takes when it has none (S63). */
const MAX_DEFAULT = 1_000_000_000;

export const DEFAULT_STATE: Readonly<State> = {
  formula: '4d6kh3',
  notation: 'roll20',
  fixedSeed: '',
  names: '',
  tables: '',
  average: false,
  algorithm: 'xoshiro128**',
  dicerollerDefaults: {},
  limits: {},
};

export const NOTATIONS: readonly NotationChoice[] = ['auto', ...NAMES];
export const ALGORITHMS: readonly SeededAlgorithm[] = ['xoshiro128**', 'sfc32', 'mulberry32'];

/**
 * What makes the dice of a roll: a seed, or the random numbers that it used (`outcome.draws`). A roll that was edited has
 * dice of more than one roll, so no seed repeats it, and its numbers do.
 */
export type Source = number | string | readonly number[];

/** Is it a list of numbers, and not a seed? */
export function isDraws(source: Source): source is readonly number[] {
  return typeof source === 'object';
}

/** A seed of digits is a whole number, anything else is a text. `random.seeded` takes both. */
export function parseSeed(text: string): number | string {
  // Half of a character of two halves has no UTF-8, so the link could not be written: it becomes the mark of an unknown character.
  const trimmed = new TextDecoder().decode(new TextEncoder().encode(text.trim()));
  const number = Number(trimmed);
  return /^-?\d+$/.test(trimmed) && Number.isSafeInteger(number) ? number : trimmed;
}

/** The seed of the next roll: the fixed one when the field has text, else a new one from `draw`. */
export function seedFor(state: State, draw: () => number): number | string {
  return state.fixedSeed.trim() === '' ? draw() : parseSeed(state.fixedSeed);
}

/** What is wrong in the options of the screen, in words, or an empty text. A roll with a wrong option would only say it in the words of a program. */
export function optionsProblem(state: State, max: Limits): string {
  const isWrong = (value: number | undefined, most: number): boolean => value !== undefined && !(Number.isInteger(value) && value >= 1 && value <= most);
  for (const key of Object.keys(max) as (keyof Limits)[]) {
    if (isWrong(state.limits[key], max[key])) return `The limit ${key} must be a whole number from 1 to ${max[key]}.`;
  }
  if (state.notation !== 'obsidiandiceroller') return '';
  for (const [key, name] of [['count', 'Count'], ['faces', 'Faces']] as const) {
    if (isWrong(state.dicerollerDefaults[key], MAX_DEFAULT)) return `${name}, in the Dice Roller defaults, must be a whole number from 1 to ${MAX_DEFAULT}.`;
  }
  return '';
}

/**
 * What an example writes in the Names or the Tables area. `mine` is the text that the last example wrote there: anything else is of the
 * person, and it stays when the example has none of its own. `lost` is the text of the person that the one of the example takes the place of.
 */
export function areaOf(now: string, mine: string, wanted = ''): { text: string; lost: string | null } {
  const ofPerson = now.trim() !== '' && now !== mine;
  if (wanted === '') return { text: ofPerson ? now : '', lost: null };
  return { text: wanted, lost: ofPerson && now !== wanted ? now : null };
}

/** The limits of `limits` that differ from `defaults`. */
export function limitsAbove(limits: Partial<Limits>, defaults: Limits): Partial<Limits> {
  const different: Partial<Limits> = {};
  for (const key of Object.keys(defaults) as (keyof Limits)[]) {
    const value = limits[key];
    if (typeof value === 'number' && value !== defaults[key]) different[key] = value;
  }
  return different;
}

/**
 * Whether a link must wait for the Roll button (S37): it has names or tables, or a limit above the default.
 * Something that only lowers the work is safe to roll at once.
 */
export function holdsRoll(state: State, defaults: Limits): boolean {
  if (state.names.trim() !== '' || state.tables.trim() !== '') return true;
  return (Object.keys(defaults) as (keyof Limits)[]).some((key) => (state.limits[key] ?? defaults[key]) > defaults[key]);
}

// ---------------------------------------------------------------------------------------------------------
// The link

/** The version of the format of the hash. */
export const HASH_VERSION = 1;
/** The longest hash that is read, in characters (S53). */
export const MAX_HASH_CHARS = 64 * 1024;

/** The text in UTF-8, as base64url (no `+`, `/` or `=`). */
export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The text of a base64url string. It throws when the string is not base64url of valid UTF-8. */
export function fromBase64Url(text: string): string {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new Error('not base64url');
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** The hash (without the `#`) that repeats a roll. Only what differs from the default is written. */
export function encodeHash(state: State, source: Source, version: string, defaults: Limits): string {
  const parts = [`v=${HASH_VERSION}`, `ver=${encodeURIComponent(version)}`, `f=${toBase64Url(state.formula)}`];
  if (state.notation !== DEFAULT_STATE.notation) parts.push(`n=${state.notation}`);
  parts.push(isDraws(source) ? `d=${source.join(',')}` : `s=${encodeURIComponent(String(source))}`);
  if (state.fixedSeed.trim() !== '') parts.push('pin=1');
  if (state.algorithm !== DEFAULT_STATE.algorithm) parts.push(`a=${encodeURIComponent(state.algorithm)}`);
  if (state.average) parts.push('avg=1');
  if (Object.keys(state.dicerollerDefaults).length > 0) parts.push(`dd=${toBase64Url(JSON.stringify(state.dicerollerDefaults))}`);
  const limits = limitsAbove(state.limits, defaults);
  if (Object.keys(limits).length > 0) parts.push(`lim=${toBase64Url(JSON.stringify(limits))}`);
  if (state.names !== '') parts.push(`names=${toBase64Url(state.names)}`);
  if (state.tables !== '') parts.push(`tables=${toBase64Url(state.tables)}`);
  return parts.join('&');
}

/** Can this page open the hash, with its `#`? (S53) */
export function isOpenable(hash: string): boolean {
  return hash.length - 1 <= MAX_HASH_CHARS;
}

/** What a hash says. */
export interface Decoded {
  state: State;
  /** The seed of the link, or the random numbers of a roll that was edited. `null` when it has none (the page draws a seed). */
  source: Source | null;
  /** True when a link was read. */
  link: boolean;
  /** What went wrong, or differs, in words for the reader. */
  warnings: string[];
  /** True when the page must wait for the Roll button (S37). */
  holdRoll: boolean;
}

/** What `decodeHash` needs to know about the page that reads the link. */
export interface PageInfo {
  /** The version of the page, such as `1.2.0-beta.1+a1b2c3d`. */
  version: string;
  defaults: Limits;
}

const NO_LINK = (warnings: string[] = []): Decoded => ({ state: { ...DEFAULT_STATE, dicerollerDefaults: {}, limits: {} }, source: null, link: false, warnings, holdRoll: false });

function readObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(fromBase64Url(text));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object');
  return value as Record<string, unknown>;
}

/** The random numbers of a link, or null when one of them is not a number that a source of dice gives. */
function readDraws(text: string): number[] | null {
  const draws = text === '' ? [] : text.split(',').map((part) => (part === '' ? NaN : Number(part)));
  return draws.every((value) => value >= 0 && value < 1) ? draws : null;
}

/** Reads `location.hash`. A hash that cannot be read gives the default state and a warning. */
export function decodeHash(hash: string, page: PageInfo): Decoded {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === '') return NO_LINK();
  // Safeguard S53: a hash this long is not a link that a person made by hand, and decoding it costs memory.
  if (raw.length > MAX_HASH_CHARS) return NO_LINK(['The link is longer than 64 kB, so it was ignored.']);
  try {
    const params = new URLSearchParams(raw);
    if (params.get('v') !== String(HASH_VERSION)) return NO_LINK(['The link has a format that this page does not know, so it was ignored.']);
    const warnings: string[] = [];
    const state: State = { ...DEFAULT_STATE, dicerollerDefaults: {}, limits: {} };
    const made = params.get('ver');
    if (made !== null && made !== page.version) warnings.push(`Made with ${made}; this page is ${page.version}. Results may differ.`);
    const f = params.get('f');
    if (f !== null) state.formula = fromBase64Url(f);
    else warnings.push('The link has no formula.');
    const written = params.get('n');
    // The links that people shared before D65 have the old name.
    const n = written === 'diceroller' ? 'obsidiandiceroller' : written;
    if (n !== null) {
      if ((NOTATIONS as readonly string[]).includes(n)) state.notation = n as NotationChoice;
      else warnings.push(`The notation "${n}" is not known, so ${DEFAULT_STATE.notation} is used.`);
    }
    const a = params.get('a');
    if (a !== null) {
      if ((ALGORITHMS as readonly string[]).includes(a)) state.algorithm = a as SeededAlgorithm;
      else warnings.push(`The algorithm "${a}" is not known, so ${DEFAULT_STATE.algorithm} is used.`);
    }
    state.average = params.get('avg') === '1';
    const s = params.get('s');
    let source: Source | null = s === null || s === '' ? null : parseSeed(s);
    const d = params.get('d');
    if (d !== null) {
      source = readDraws(d);
      if (source === null) warnings.push('The dice of the link could not be read, so new ones were rolled.');
    }
    if (params.get('pin') === '1' && s !== null) state.fixedSeed = s;
    const dd = params.get('dd');
    if (dd !== null) {
      const object = readObject(dd);
      for (const key of ['count', 'faces'] as const) if (typeof object[key] === 'number') state.dicerollerDefaults[key] = object[key];
    }
    const lim = params.get('lim');
    if (lim !== null) {
      const object = readObject(lim);
      for (const key of Object.keys(page.defaults) as (keyof Limits)[]) if (typeof object[key] === 'number') state.limits[key] = object[key];
    }
    const names = params.get('names');
    if (names !== null) state.names = fromBase64Url(names);
    const tables = params.get('tables');
    if (tables !== null) state.tables = fromBase64Url(tables);
    return { state, source, link: true, warnings, holdRoll: holdsRoll(state, page.defaults) };
  } catch {
    return NO_LINK(['The link could not be read (it is not valid base64 or JSON), so the page opened in its usual state.']);
  }
}

// ---------------------------------------------------------------------------------------------------------
// The history

/** The most rolls the history keeps (S54). */
export const HISTORY_MAX = 10;

export interface HistoryEntry {
  text: string;
  /** The hash of the link that repeats the roll, with its `#`. Null when it is too long to be opened (S53). */
  hash: string | null;
}

/** The history with a new roll in front. The oldest leave when there are more than `HISTORY_MAX`. */
export function addToHistory(history: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return [entry, ...history].slice(0, HISTORY_MAX);
}

// ---------------------------------------------------------------------------------------------------------
// The pause before `check`

/** How long the typing must stop before `check` runs, in milliseconds (S54). */
export const CHECK_PAUSE_MS = 150;

/** The timers that `pause` uses, so a test can give it a made-up clock. */
export interface Clock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

const REAL_CLOCK: Clock = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>),
};

/** A function that runs `run` after `ms` without a new call. Each call starts the wait again. */
export function pause(run: () => void, ms: number = CHECK_PAUSE_MS, clock: Clock = REAL_CLOCK): () => void {
  let timer: unknown = null;
  return () => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = clock.setTimeout(() => {
      timer = null;
      run();
    }, ms);
  };
}
