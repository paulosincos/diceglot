/**
 * Reads a list of parts: checks what the program gave, joins the texts in one formula, and says what each part has
 * written and where it is in the tree of the formula (decision D61).
 */
import { childrenOf } from '../ast.ts';
import type { Formula, FormulaNode } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { message } from '../messages.ts';
import type { DiceMessage } from '../messages.ts';
import type { Notation } from '../notation.ts';
import { detect, notationNamed } from '../notations.ts';
import { readMain } from '../readers.ts';
import type { PartDie, PartExplosion, PartRolled, RollPart, Settings } from '../types.ts';
import { flat, positionsOf, sumOf, writtenIn } from './terms.ts';
import type { Written, WrittenTerm } from './terms.ts';

/** A part that was checked, with its sign taken out of its text. */
export interface ReadPart {
  readonly op: '+' | '-';
  /** With no sign and no spaces around it; empty when the part is out of the formula. */
  readonly text: string;
  readonly dice: readonly PartDie[];
  readonly rolled: PartRolled | null;
  /** What is written in it, by the nodes of the tree of the whole formula. */
  readonly written: Written;
  /** The tree of the text alone; null for dice of symbols and for a part that is out. */
  readonly alone: { readonly tree: Formula; readonly written: Written } | null;
  /** Its nodes in the sum of the formula: one, or more when its text has a sum. None in a list that is joined. */
  readonly nodes: readonly FormulaNode[];
  /** The terms of dice of the whole formula that are in its text. */
  readonly terms: readonly WrittenTerm[];
}

/** A list of parts, read. */
export interface ReadParts {
  readonly formula: string;
  readonly tree: Formula;
  /** The settings of the roll, with the notation decided. */
  readonly settings: Settings;
  readonly parts: readonly ReadPart[];
  /** Is the list joined? Then a function rolls more than one part in one call, and nobody can tell which part it is rolling. */
  readonly joined: boolean;
}

/** A part that reads in another way in the formula than alone. */
export class MixedParts extends Error {}

const NOTHING: Written = /* @__PURE__ */ Object.freeze({ terms: [], calls: false, names: [], calculated: false });

// What the program gave

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isPlace = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const all = (value: unknown, test: (item: unknown) => boolean): boolean => Array.isArray(value) && value.every(test);
/** The largest number of a thrown die. Above it, two numbers in a row may be the same one in JavaScript, and two new dice would share it. */
const LAST_NUMBER = 2 ** 52;
export const isThrownId = (value: unknown): value is number => isPlace(value) && value < LAST_NUMBER;
const isThrow = (value: unknown): boolean => isObject(value) && typeof value.id === 'number' && value.id >= 0 && all(value.rolls, Number.isInteger) && (value.rolls as unknown[]).length > 0 && all(value.thrownIds, isThrownId);
const isText = (value: unknown): boolean => typeof value === 'string';
/** What was read in a name. Null in the place of the notation is for a name that had no formula. The notation of a formula is not there in the parts of 2.6.0 or before. */
const isNameRead = (value: unknown): boolean => Array.isArray(value) && isText(value[0]) && (value.length === 2 ? isText(value[1]) || typeof value[1] === 'number' : value.length === 3 && isText(value[1]) && (value[2] === null || isText(value[2])));
/** What was read in a table: the cell, and its formula with its notation, or null. The parts of 2.6.0 or before have only the cell. */
const isTableRead = (value: unknown): boolean => Array.isArray(value) && (value.length === 3 ? value[2] === null && value.slice(0, 2).every(isText) : (value.length === 2 || value.length === 4) && value.every(isText));

const isDie = (value: unknown): boolean =>
  isThrow(value) &&
  isObject(value) &&
  typeof value.die === 'string' &&
  all(value.explosions, isThrow) &&
  (value.term === null || isPlace(value.term)) &&
  isPlace(value.turn) &&
  (value.symbols === undefined || all(value.symbols, (symbol) => typeof symbol === 'string')) &&
  (value.out === undefined || typeof value.out === 'boolean');

/** Each thrown die has a number of its own. */
const areDistinct = (ids: readonly number[]): boolean => new Set(ids).size === ids.length;

const isRolled = (value: unknown): boolean =>
  isObject(value) &&
  typeof value.text === 'string' &&
  typeof value.notation === 'string' &&
  value.notation !== '' &&
  value.notation !== 'auto' &&
  typeof value.rollId === 'string' &&
  all(value.terms, (text) => typeof text === 'string') &&
  all(value.draws, (draw) => typeof draw === 'number' && draw >= 0 && draw < 1) &&
  all(value.faces, Number.isInteger) &&
  all(value.thrown, (ids) => all(ids, isThrownId)) &&
  areDistinct(flat(value.thrown as number[][])) &&
  isPlace(value.free) &&
  value.free <= LAST_NUMBER &&
  all(value.names, isNameRead) &&
  all(value.tables, isTableRead) &&
  typeof value.block === 'boolean';

/** How many things there are in the lists of a part, for the size of the list: the work of reading it. */
function sizeOf({ dice, rolled }: Record<string, unknown>): number {
  const length = (list: unknown): number => (Array.isArray(list) ? list.length : 0);
  const listOf = (list: unknown): readonly unknown[] => (Array.isArray(list) ? (list as unknown[]) : []);
  // A real die has a number for each face it threw, and a real part as many faces as dice and throws. Only what is beyond
  // that is counted for these lists, so the parts of a roll cost what its dice do.
  const beyond = (list: unknown, real: number): number => Math.max(0, length(list) - real);
  const thrown = (die: Record<string, unknown>): number => length(die.rolls) + beyond(die.thrownIds, length(die.rolls));
  let size = 0;
  for (const die of listOf(dice)) {
    size++;
    if (!isObject(die)) continue;
    size += thrown(die) + length(die.symbols);
    for (const made of listOf(die.explosions)) size += 1 + (isObject(made) ? thrown(made) : 0);
  }
  if (!isObject(rolled)) return size;
  let ids = 0;
  for (const list of listOf(rolled.thrown)) ids += length(list);
  return size + length(rolled.draws) + length(rolled.thrown) + Math.max(0, ids - length(rolled.draws)) + beyond(rolled.faces, size) + length(rolled.terms) + length(rolled.names) + length(rolled.tables);
}

/** Safeguard S66 (docs/safeguards.md): a face that the die does not have is refused, wherever the die goes. */
function checkFaces(where: string, die: PartDie, notations: readonly Notation[]): void {
  if (die.term === null) return;
  for (const { rolls } of [die, ...die.explosions] as (PartDie | PartExplosion)[]) {
    for (const face of rolls) if (positionsOf(die.die, face, notations) === null) throw new TypeError(`${where} has a ${JSON.stringify(die.die)} that shows ${face}: it is not a die with that face.`);
  }
}

/** Checks the list. Safeguard S5 and Safeguard S19 (docs/safeguards.md): its size is checked before anything is read. */
function checkParts(parts: readonly unknown[], { limits, notations }: Settings): asserts parts is readonly RollPart[] {
  if (parts.length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
  let length = 0;
  let size = 0;
  parts.forEach((part, i) => {
    const where = `The part at ${i}`;
    if (!isObject(part) || typeof part.text !== 'string') throw new TypeError(`${where} must be an object with a text.`);
    if (part.op !== undefined && part.op !== '+' && part.op !== '-') throw new TypeError(`${where} has the op ${JSON.stringify(part.op)}; it must be "+" or "-".`);
    length += part.text.length;
    if (length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
    size += sizeOf(part);
    if (size > limits.steps) throw new DiceError(message('tooManySteps', { max: limits.steps }));
    if (part.dice !== undefined && !all(part.dice, isDie)) throw new TypeError(`${where} has dice that are not the ones edit gives.`);
    if (part.rolled !== undefined && !isRolled(part.rolled)) throw new TypeError(`${where} has a rolled that is not the one edit gives.`);
    for (const die of (part.dice ?? []) as PartDie[]) checkFaces(where, die, notations);
  });
}

// The formula

/** The sign and the text of a part. A sign written in the text wins over `op`. */
export function signed({ op, text }: Pick<RollPart, 'op' | 'text'>): { op: '+' | '-'; text: string } {
  const [, sign, rest] = /^\s*([+-]?)([^]*)$/.exec(text) as unknown as [string, string, string];
  return { op: (sign || op || '+') as '+' | '-', text: rest.trim() };
}

/** The settings with the notation of the parts: the one of the call, or the one that read the result they come from. */
function notationOf(parts: readonly RollPart[], texts: readonly string[], settings: Settings, given: boolean): Settings {
  const from = given ? undefined : parts.find((part) => part.rolled)?.rolled?.notation;
  let notation = from ?? settings.notation;
  if (notation === 'auto') notation = detect(texts.join(''), settings.notations);
  return notation === settings.notation ? settings : { ...settings, notation };
}

/** Reads the text of one part, which has to be a whole formula. An error says which part it is in. */
function readAlone(text: string, index: number, settings: Settings): { tree: Formula; written: Written } {
  try {
    const tree = readMain(text, settings.notation, settings);
    // The text has no spaces at its end.
    const rest = text.slice(tree.end).trim();
    if (rest !== '') throw new DiceError(message('unexpected', { char: rest[0], pos: text.length - rest.length + 1 }));
    return { tree, written: writtenIn(tree.node, text) };
  } catch (e) {
    throw e instanceof DiceError ? new DiceError(message('part', { index: index + 1, message: e.detail })) : e;
  }
}

/**
 * The parts that are a copy of one before them: the same numbers of the same roll. Safeguard S66 (docs/safeguards.md): a die
 * that fell is used once, so the first one has the dice, and the others are as a part that is new. A program may give one
 * `rollId` to many rolls, so the random numbers and the faces are compared too.
 */
function copiesIn(parts: readonly RollPart[]): boolean[] {
  const seen = new Set<string>();
  return parts.map(({ rolled }) => {
    if (!rolled || rolled.draws.length === 0) return false;
    const key = JSON.stringify([rolled.rollId, rolled.draws, rolled.thrown, rolled.faces]);
    const again = seen.has(key);
    seen.add(key);
    return again;
  });
}

/** Where the text of a part is in the formula. */
interface Place {
  readonly start: number;
  readonly end: number;
}

/** Is there something of two parts in the node? `places` are in order, with no empty one. */
function coversTwo({ start, end }: FormulaNode, places: readonly Place[]): boolean {
  // The first part that ends after the start of the node.
  let first = 0;
  for (let last = places.length; first < last; ) {
    const middle = (first + last) >> 1;
    if (places[middle].end > start) last = middle;
    else first = middle + 1;
  }
  return first + 1 < places.length && places[first + 1].start < end;
}

/** Is there a call with more than one part in it? Safeguard S22 (docs/safeguards.md): a list of what is left, not recursion. */
function isJoined(nodes: readonly FormulaNode[], places: readonly Place[]): boolean {
  const todo = [...nodes];
  for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
    if (!coversTwo(node, places)) continue;
    if (node.type === 'call') return true;
    for (const child of childrenOf(node)) todo.push(child);
  }
  return false;
}

/** Where a part is in the formula, with the parentheses that the engine put around it. */
interface PartPlace extends Place {
  readonly wrapped: boolean;
}

/** The parts in one formula, and where each one is. */
interface JoinedParts {
  readonly formula: string;
  readonly places: readonly PartPlace[];
}

interface ReadJoined extends JoinedParts {
  readonly tree: Formula;
}

type Piece = ReturnType<typeof signed>;

/** Puts the parts after each other. `before` is what comes before the text of one, and `wraps` says which ones need parentheses. */
function joinTexts(pieces: readonly Piece[], before: (piece: Piece, isFirst: boolean) => string, wraps: readonly boolean[] = []): JoinedParts {
  let formula = '';
  const places = pieces.map((piece, i): PartPlace => {
    const wrapped = wraps[i] ?? false;
    if (piece.text !== '') formula += before(piece, formula === '');
    const start = formula.length;
    formula += wrapped ? `(${piece.text})` : piece.text;
    return { start, end: formula.length, wrapped };
  });
  return { formula, places };
}

/** Does the text read beside a sign? Some notations have a text that is a whole formula, and that takes no sign. */
function readsInSum(text: string, settings: Settings): boolean {
  try {
    const sum = `${text}+1`;
    return readMain(sum, settings.notation, settings, false).end === sum.length;
  } catch (e) {
    if (e instanceof DiceError) return false;
    throw e;
  }
}

/** The error of the whole formula as the one of the part where its position is. An error with no position stays as it is. */
function inPart(e: unknown, places: readonly PartPlace[]): unknown {
  const { pos } = e instanceof DiceError ? (e.detail.vars as { pos?: unknown }) : {};
  const at = typeof pos === 'number' ? places.findIndex(({ start, end }) => pos > start && pos <= end) : -1;
  if (at < 0) return e;
  const { code, vars } = (e as DiceError).detail;
  // The text of a code of another package is not here (D86), so its error keeps its place in the whole formula.
  if (code.includes('/')) return e;
  // The person did not write the parentheses of the engine, so they do not count.
  const { start, wrapped } = places[at];
  const own = Math.max(1, (pos as number) - start - (wrapped ? 1 : 0));
  const of = (message as (code: string, vars: object) => DiceMessage)(code, { ...vars, pos: own });
  return new DiceError(message('part', { index: at + 1, message: of }));
}

/**
 * Reads the parts of a sum. When they do not read together, the ones that take no sign beside them are read in parentheses:
 * a person who types `7d10>>8+1` may mean two things, and here the list says where each part ends. The ones of `closed` are always
 * in parentheses: what comes after them would read as more of them, with no error (decision D106).
 */
function readSum(pieces: readonly Piece[], closed: readonly boolean[], settings: Settings): ReadJoined {
  const sign = ({ op }: Piece, isFirst: boolean): string => (isFirst && op === '+' ? '' : op);
  const isBeside = pieces.filter(({ text }) => text !== '').length > 1;
  const shut = pieces.map(({ op }, i) => closed[i] && (isBeside || op === '-'));
  const plain = joinTexts(pieces, sign, shut);
  try {
    return { ...plain, tree: readMain(plain.formula, settings.notation, settings) };
  } catch (e) {
    const wraps = e instanceof DiceError && e.code !== 'tooLong' ? pieces.map(({ text }, i) => shut[i] || (text !== '' && !readsInSum(text, settings))) : [];
    // Each part reads alone, so what is wrong is a sign beside one, such as the two of a first `--1d6`.
    if (!wraps.some((wrapped, i) => wrapped && !shut[i])) throw inPart(e, plain.places);
    const joined = joinTexts(pieces, sign, wraps);
    try {
      return { ...joined, tree: readMain(joined.formula, settings.notation, settings) };
    } catch (second) {
      throw second instanceof DiceError ? inPart(e, plain.places) : second;
    }
  }
}

/**
 * Reads the parts of dice of symbols, which are only put side by side, with a space: without it, `1s` and `b` would be one
 * die of another kind. A minus stays, and the parser says that it cannot be there. A part may not be a formula alone, so the
 * place of an error says which part it is in.
 */
function readSideBySide(pieces: readonly Piece[], settings: Settings): ReadJoined {
  const joined = joinTexts(pieces, ({ op }, isFirst) => (isFirst ? '' : ' ') + (op === '-' ? op : ''));
  try {
    return { ...joined, tree: readMain(joined.formula, settings.notation, settings) };
  } catch (e) {
    throw inPart(e, joined.places);
  }
}

/**
 * Reads a list of parts as one formula. `given` says that the call chose the notation. Throws a `TypeError` for a list
 * that is not one, and a `DiceError` for a text that cannot be read.
 */
export function readParts(given: readonly unknown[], base: Settings, chosen: boolean): ReadParts {
  checkParts(given, base);
  const apart = given.map(signed);
  const settings = notationOf(given, apart.map((piece) => piece.text), base, chosen);
  const { hasSum = true } = notationNamed(settings.notation, settings.notations);
  const read = ({ text }: Piece, i: number): ReturnType<typeof readAlone> | null => (text === '' || !hasSum ? null : readAlone(text, i, settings));
  const first = apart.map(read);
  // In `-2+1d6 > 3`, which is closed (decision D106), the sign is of the 2 and not of the part: `-(2+1d6 > 3)` is another formula.
  const keeps = given.map(({ text }, i) => first[i]?.tree.closed === true && text.trim()[0] === '-');
  const pieces = apart.map((piece, i): Piece => (keeps[i] ? { op: given[i].op ?? '+', text: given[i].text.trim() } : piece));
  const alone = pieces.map((piece, i) => (keeps[i] ? read(piece, i) : first[i]));
  const { formula, places, tree } = hasSum ? readSum(pieces, alone.map((one) => one?.tree.closed === true), settings) : readSideBySide(pieces, settings);
  const { terms, ...rest } = writtenIn(tree.node, formula);
  const nodes = sumOf(tree.node);
  const joined = isJoined(nodes, places.filter(({ start, end }) => end > start));
  const copies = copiesIn(given);
  let term = 0;
  let node = 0;
  const parts = pieces.map((piece, i): ReadPart => {
    const { dice = [], rolled = null } = copies[i] ? {} : given[i];
    const one = alone[i];
    const { end, wrapped } = places[i];
    const first = term;
    while (term < terms.length && terms[term].node.end <= end) term++;
    const from = node;
    while (node < nodes.length && nodes[node].end <= end) node++;
    const own = terms.slice(first, term);
    // The terms of the formula may be another way to read the same text, so a part has the ones of its own reading.
    if (joined) return { ...piece, dice, rolled, written: piece.text === '' ? NOTHING : (one?.written ?? { ...rest, terms: own }), alone: one, nodes: [], terms: own };
    // Each part is a whole formula, and a sign comes before the next one: together they read as they do alone.
    if (one && (own.length !== one.written.terms.length || node - from !== (wrapped ? 1 : sumOf(one.tree.node).length))) throw new MixedParts('A part reads in another way in the formula than alone. This is a defect of diceglot.');
    return { ...piece, dice, rolled, written: piece.text === '' ? NOTHING : { ...(one?.written ?? rest), terms: own }, alone: one, nodes: nodes.slice(from, node), terms: own };
  });
  return { formula, tree, settings, parts, joined };
}
