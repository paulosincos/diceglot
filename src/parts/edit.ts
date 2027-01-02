/**
 * `edit`: a result as a list of parts, one for each term of its sum, each one with its sign, its text and the dice that
 * fell for it (decision D61). A result says everything this needs: the tree (`trace`) says which dice each term rolled,
 * and the faces say how many random numbers each part took, so each part gets its own piece of `draws`.
 */
import type { Formula, FormulaNode, Rules, Symbols } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { ReadFormula } from '../evaluator/index.ts';
import { nothingRead } from '../evaluator/trace.ts';
import type { Notation } from '../notation.ts';
import { nodeText, traceChildren } from '../trace.ts';
import type { DieTrace, Outcome, PartDie, PartRolled, RollPart, TraceNode } from '../types.ts';
import { isOutcome } from './outcome.ts';
import { MixedParts, signed } from './read.ts';
import { flat, listType, positionsOf, rangeType, sumOf, typesIn, writtenIn } from './terms.ts';
import type { WrittenTerm } from './terms.ts';

type Op = '+' | '-';

/** What a part has of the formula. */
interface Piece {
  readonly op: Op;
  readonly text: string;
}

/** A die that was thrown first, and not made by an explosion, with the ones its explosions made. */
interface Head {
  readonly term: number | null;
  readonly turn: number;
  readonly type: string;
  readonly die: DieTrace;
  readonly explosions: readonly DieTrace[];
}

/** The types of the dice of a formula, by where each term starts. */
type Types = ReadonlyMap<number, string>;

/** What fell under a node of the trace. */
interface Fallen {
  /** In the order they were rolled. */
  readonly heads: readonly Head[];
  /** Every die, explosions too, in the order they were rolled. */
  readonly dice: readonly DieTrace[];
  /** How many random numbers it took. */
  readonly draws: number;
  readonly names: PartRolled['names'];
  readonly tables: PartRolled['tables'];
  /** Does it have dice, or a table, that no written term can take? */
  readonly block: boolean;
}

/** Why a result cannot be edited: a mistake of the program, not of the formula. */
const refuse = (why: string): TypeError => new TypeError(`This result cannot be edited: ${why}`);

/** What is not a result, or has another shape. */
const notOne = (): TypeError => new TypeError('edit takes the result of a roll.');

/** A position in the order the dice were rolled. */
const byId = (a: DieTrace, b: DieTrace): number => a.id - b.id;

/** The digits of a `d66%`, by its type, or null. */
const digitsOf = (type: string): string | null => /^d(\d+)%$/.exec(type)?.[1] ?? null;

/** The same by the text of a term, when nobody can tell its type. */
const digitsIn = (text: string): string | null => /^[^%]*d(\d+)%/i.exec(text.replace(/\s/g, ''))?.[1] ?? null;

/**
 * The dice that fell under `root`, a node of the trace of `outcome`. `terms` are the terms written there. Safeguard S22
 * (docs/safeguards.md): a list of what is left, not recursion. `types` are the types of the dice of the formula, and
 * `typesOf` gives the ones of a saved formula or a cell. Without them, a die outside `terms` has the type of its ends,
 * and a `d[1,3,5]` looks like a `d5`.
 */
export function fallenIn(outcome: Outcome, root: TraceNode, terms: readonly WrittenTerm[], types?: Types, typesOf?: (text: string, notation: string) => Types): Fallen {
  const places = new Map(terms.map(({ node }, i) => [node.start, i]));
  const turns = new Map<number, number>();
  const heads: Head[] = [];
  const dice: DieTrace[] = [];
  const names: Fallen['names'] = [];
  const tables: Fallen['tables'] = [];
  let draws = 0;
  let block = false;
  // `text`: the text of the node, when it is the one of a saved formula or of a cell and not the formula.
  const todo: { node: TraceNode; text: string | null; types: Types | undefined }[] = [{ node: root, text: null, types }];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    const { node, text } = next;
    let inside = text;
    let typesInside = next.types;
    if (node.kind === 'omitted') throw refuse('its trace left nodes out, because the roll was too big (see limits.traceNodes and limits.output).');
    if (node.kind === 'dice') {
      const term = text === null ? (places.get(node.start) ?? null) : null;
      const turn = term === null ? 0 : (turns.get(term) ?? 0);
      if (term !== null) turns.set(term, turn + 1);
      const here = node.dice.map(({ id }) => outcome.dice[id]).sort(byId);
      const type = term !== null ? terms[term].type : next.types?.get(node.start);
      const digits = type === undefined ? digitsIn(nodeText(node, text ?? outcome.formula)) : digitsOf(type);
      const explosions = new Map<number, DieTrace[]>();
      for (const die of here) {
        dice.push(die);
        // A die of digits took a number for each digit, and shows one face.
        draws += digits === null ? die.rolls.length : [...digits].filter((digit) => digit !== '0').length;
        if (term === null && die.thrownIds.length > 0) block = true;
        if (die.from !== null) {
          explosions.get(die.from)?.push(die);
          continue;
        }
        const own: DieTrace[] = [];
        explosions.set(die.id, own);
        heads.push({ term, turn, type: type ?? (digits === null ? rangeType(die.min, die.max) : `d${digits}%`), die, explosions: own });
      }
    } else if (node.kind === 'call') {
      for (const { name, value, formula, error } of node.names ?? []) names.push(value !== null ? [name, value] : formula ? [name, outcome.texts[formula.text], formula.notation] : nothingRead(name, error));
      for (const { id } of node.dice) {
        const die = outcome.dice[id];
        dice.push(die);
        draws++;
        block = true;
        heads.push({ term: null, turn: 0, type: die.faces ? listType(die.faces) : rangeType(die.min, die.max), die, explosions: [] });
      }
    } else if (node.kind === 'symbols') {
      for (const { faces } of node.dice) draws += faces.length;
      block = true;
    } else if (node.kind === 'name') {
      if (node.formula) inside = outcome.texts[node.formula.text];
      names.push(node.formula ? [node.name, outcome.texts[node.formula.text], node.formula.notation] : [node.name, (node.value as { value: number }).value]);
    } else if (node.kind === 'table') {
      tables.push(node.formula ? [node.target, outcome.texts[node.cell], outcome.texts[node.formula.text], node.formula.notation] : [node.target, outcome.texts[node.cell], null]);
      // Picking the row takes one number.
      draws++;
      block = true;
      if (node.formula) inside = outcome.texts[node.formula.text];
    }
    if ((node.kind === 'name' || node.kind === 'table') && node.formula) typesInside = typesOf?.(outcome.texts[node.formula.text], node.formula.notation);
    for (const child of traceChildren(node).reverse()) todo.push({ node: child, text: inside, types: typesInside });
  }
  return { heads: heads.sort((a, b) => byId(a.die, b.die)), dice: dice.sort(byId), draws, names, tables, block };
}

/** A head as a die of a part. `!!` adds its explosions to one die: they are told apart here, as the thrown dice they were. */
function partDie({ term, turn, type, die, explosions }: Head, notations: readonly Notation[]): PartDie {
  const { id, rolls, thrownIds } = die;
  const added = positionsOf(type, rolls[0], notations)?.length === 1 ? Math.max(thrownIds.length - 1, 0) : 0;
  const own = rolls.length - added;
  return {
    id,
    die: type,
    rolls: rolls.slice(0, own),
    explosions: [
      // A place between this die and the next one.
      ...rolls.slice(own).map((face, i) => ({ id: id + (i + 1) / (added + 1), rolls: [face], thrownIds: [thrownIds[i + 1]] })),
      ...explosions.map((made) => ({ id: made.id, rolls: [...made.rolls], thrownIds: [...made.thrownIds] })),
    ],
    thrownIds: thrownIds.slice(0, thrownIds.length - added),
    term,
    turn,
  };
}

/** Every face of the dice of a part, in order: what tells that someone changed them. */
export function facesOf(dice: readonly PartDie[]): number[] {
  return flat(dice.map((die) => flat([die.rolls, ...die.explosions.map((made) => made.rolls)])));
}

/** What can be between a part of a sum and its next sign: labels and spaces, or a comment to the end of the line, which the second group has. */
const NOTE = /(\[[^\]]*\]|\/\*[^]*?\*\/|[^+\-#/])|(#.*|\/\/.*)/y;

/** What is written after a part, up to its next sign or to `end`, and where that is. A comment of a line is left out: the next part would become a piece of it. */
function after(text: string, from: number, end: number): { notes: string; at: number } {
  let notes = '';
  let at = from;
  NOTE.lastIndex = at;
  for (let found = at < end ? NOTE.exec(text) : null; found !== null; found = at < end ? NOTE.exec(text) : null) {
    notes += found[1] ?? '';
    at = NOTE.lastIndex;
  }
  return { notes, at };
}

/** Takes the signs at the start of a part out of its text, and joins them to its own. */
function unsigned(op: Op, text: string): { op: Op; text: string } {
  let sign = op;
  let rest = text.trim();
  while (rest[0] === '+' || rest[0] === '-') {
    if (rest[0] === '-') sign = sign === '-' ? '+' : '-';
    rest = rest.slice(1).trim();
  }
  return { op: sign, text: rest };
}

/**
 * Is `-` and the text of `node` the same as `-(…)`? A sign belongs to the first thing after it, so with `-7%3` and a remainder
 * with the sign of the divisor, or with `-7//2` where `//` is a call of the notation, it is not.
 */
function takesSign(node: FormulaNode, rules: Rules): boolean {
  let first = node;
  while (first.type === 'binary' && (first.op === '*' || first.op === '/' || (first.op === '%' && rules.remainderSign === 'dividend'))) first = first.left;
  // A call that starts with its first argument is an operator that the notation has, and not a name with parentheses.
  return first.type === 'binary' ? false : first.type !== 'call' || first.args.length === 0 || first.args[0].start > first.start;
}

/** The place of the sign before `next`, from the end of the term before it: the first one that is not in a note, or the last one. */
function signBefore(text: string, from: number, next: { start: number; op: Op }, way: 'first' | 'last'): number {
  const at = way === 'first' ? after(text, from, next.start).at : text.lastIndexOf(next.op, next.start - 1);
  return at >= from && at < next.start && text[at] === next.op ? at : -1;
}

/** The sign and the text of each part of the sum, with its labels; null when a sign is not where `way` looks for it. */
function cut(formula: string, { end, rules }: Formula, nodes: readonly FormulaNode[], ops: readonly Op[], way: 'first' | 'last'): Piece[] | null {
  const pieces: Piece[] = [];
  let from = 0;
  for (const [i, node] of nodes.entries()) {
    const at = i + 1 < nodes.length ? signBefore(formula, node.end, { start: nodes[i + 1].start, op: ops[i + 1] }, way) : end;
    if (at < 0) return null;
    const notes = way === 'first' || i + 1 === nodes.length ? after(formula, node.end, at).notes : formula.slice(node.end, at);
    const text = formula.slice(from, node.end).trim();
    // The parentheses keep the sign where it is.
    const fixed = (ops[i] === '-' || text[0] === '-') && !takesSign(node, rules);
    pieces.push(fixed ? { op: ops[i], text: (`(${text})` + notes).trim() } : unsigned(ops[i], text + notes));
    from = at + 1;
  }
  return pieces;
}

/** What is not compared: where a node was written, and the modifier of a step, which a notation may make again each time it reads. Its name is compared. */
const SKIPPED = new Set(['start', 'end', 'stepsStart', 'modifier']);

/**
 * Is `part`, a term of the sum of the parts, the same as `node`, the one of the formula? The sign at the start of `node` may
 * have left it, and it may be in parentheses now. Safeguard S22 (docs/safeguards.md): a list of what is left, not recursion.
 */
function sameTerm(node: FormulaNode, part: FormulaNode): boolean {
  let first = node;
  let other = part;
  // Down to where the sign was.
  const todo: [unknown, unknown][] = [];
  if (other.type === 'paren' && first.type !== 'paren' && first.type !== 'sign') other = other.expr;
  else {
    while (first.type === 'binary' && other.type === 'binary' && first.op === other.op) {
      todo.push([first.right, other.right]);
      first = first.left;
      other = other.left;
    }
    while (first.type === 'sign' && other.type !== 'sign') first = first.expr;
    if (first.type === 'number' && other.type === 'number' && first.value === -other.value) other = first;
  }
  todo.push([first, other]);
  for (let pair = todo.pop(); pair !== undefined; pair = todo.pop()) {
    const [a, b] = pair;
    if (Object.is(a, b)) continue;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    const one = a as Record<string, unknown>;
    const two = b as Record<string, unknown>;
    for (const key of new Set([...Object.keys(one), ...Object.keys(two)])) if (!SKIPPED.has(key)) todo.push([one[key], two[key]]);
  }
  return true;
}

/** Reads a list of parts as a roll of it does. */
export type JoinParts = (parts: readonly Piece[], notation: string) => { readonly tree: Formula };

/** Do the pieces, read as a roll reads them, give the terms of the formula again? */
function giveAgain(pieces: readonly Piece[], nodes: readonly FormulaNode[], join: (parts: readonly Piece[]) => { readonly tree: Formula }): boolean {
  let terms: FormulaNode[];
  try {
    terms = sumOf(join(pieces).tree.node);
  } catch (e) {
    if (e instanceof DiceError || e instanceof MixedParts) return false;
    throw e;
  }
  return terms.length === nodes.length && terms.every((term, i) => sameTerm(nodes[i], term));
}

/**
 * The pieces of the formula, one for each term of its sum. The tree says where each term is, and the text between two of
 * them has the sign. A notation may write anything there, so the pieces are read again: when they are not the same formula,
 * it is null, and the whole formula is one part (decision D93).
 */
function piecesOf(formula: string, tree: Formula, nodes: readonly FormulaNode[], ops: readonly Op[], join: (parts: readonly Piece[]) => { readonly tree: Formula }): Piece[] | null {
  for (const way of ['first', 'last'] as const) {
    const pieces = cut(formula, tree, nodes, ops, way);
    if (pieces && giveAgain(pieces, nodes, join)) return pieces;
  }
  return null;
}

/** The sign of each term of a sum, in the order of the terms. */
function signsOf(root: FormulaNode): Op[] {
  const ops: Op[] = [];
  let node = root;
  while (node.type === 'binary' && (node.op === '+' || node.op === '-')) {
    ops.push(node.op);
    node = node.left;
  }
  ops.push('+');
  return ops.reverse();
}

/** The parts of the sum in the trace, which has the shape of the tree. */
function sumOfTrace(root: TraceNode): TraceNode[] {
  const found: TraceNode[] = [];
  let node = root;
  while (node.kind === 'binary' && (node.op === '+' || node.op === '-')) {
    found.push(node.right);
    node = node.left;
  }
  found.push(node);
  return found.reverse();
}

/** The dice of symbols: `draws` has the position of each face. They are one part, because they have no signs. */
function symbolDice(outcome: Outcome, terms: readonly WrittenTerm[], symbols: Symbols): PartDie[] {
  if (terms.reduce((sum, { count }) => sum + count, 0) > outcome.draws.length) throw notOne();
  let at = 0;
  const dice = terms.map(({ type, count }, term) => {
    const faces = symbols.dice[type];
    return Array.from({ length: count }, (): PartDie => {
      const position = Math.floor(outcome.draws[at] * faces.length);
      return { id: at++, die: type, rolls: [position + 1], symbols: [...faces[position]], explosions: [], thrownIds: [], term, turn: 0 };
    });
  });
  return flat(dice);
}

/** Refuses what is not a whole result of a roll. */
function checkOutcome(outcome: unknown): asserts outcome is Outcome & { trace: TraceNode } {
  if (!isOutcome(outcome)) throw notOne();
  if (outcome.average) throw refuse('it is an average, so no die was rolled.');
  if (!outcome.trace) throw refuse("it has no trace. Roll with detail: 'full'.");
}

/**
 * The parts of `outcome`. `read` reads its formula with the notation that read it, one of `notations`, `readSaved` a formula
 * that it used, and `join` a list of parts.
 */
export function partsOf(outcome: Outcome, notations: readonly Notation[], read: (outcome: Outcome) => Formula, readSaved: ReadFormula, join: JoinParts): RollPart[] {
  checkOutcome(outcome);
  const { formula, notation, rollId, draws } = outcome;
  const tree = read(outcome);
  const { node } = tree;
  if (node.type === 'symbols') {
    const { terms } = writtenIn(node, formula);
    const dice = symbolDice(outcome, terms, tree.rules.symbols as Symbols);
    const text = formula.slice(0, tree.end).trim();
    return [
      {
        op: '+',
        text,
        dice,
        rolled: { text, notation, rollId, terms: terms.map((term) => term.text), draws: [...draws], faces: facesOf(dice), thrown: [], free: 0, names: [], tables: [], block: false },
      },
    ];
  }
  let nodes = sumOf(node);
  let traces = sumOfTrace(outcome.trace);
  if (traces.length !== nodes.length) throw refuse('its trace does not have the shape of its formula. Was it rolled with other functions or modifiers, or was its trace too big?');
  let pieces = piecesOf(formula, tree, nodes, signsOf(node), (list) => join(list, notation));
  if (pieces === null) {
    // With its sign apart, as the roll of the part takes it. In a closed formula the sign is of its first term, so it stays.
    const text = formula.slice(0, tree.end);
    pieces = [tree.closed === true ? { op: '+', text: text.trim() } : signed({ text })];
    nodes = [node];
    traces = [outcome.trace];
  }
  let free = 0;
  for (const die of outcome.dice) for (const id of die.thrownIds) free = Math.max(free, id + 1);
  const types = typesIn(node);
  // A saved formula may be used many times: its types are taken once.
  const saved = new Map<string, Types>();
  const typesOf = (text: string, notation: string): Types => {
    const key = `${notation} ${text}`;
    let found = saved.get(key);
    if (!found) {
      try {
        found = typesIn(readSaved(text, notation).node);
      } catch {
        // This engine may not have what read it. The ends of the dice are enough for everything else.
        found = new Map();
      }
      saved.set(key, found);
    }
    return found;
  };
  let at = 0;
  const parts = pieces.map(({ op, text }, i): RollPart => {
    const { terms } = writtenIn(nodes[i], formula);
    const fallen = fallenIn(outcome, traces[i], terms, types, typesOf);
    const dice = fallen.heads.map((head) => partDie(head, notations));
    const own = draws.slice(at, at + fallen.draws);
    at += fallen.draws;
    return {
      op,
      text,
      dice,
      rolled: {
        text,
        notation,
        rollId,
        terms: terms.map((term) => term.text),
        draws: own,
        faces: facesOf(dice),
        thrown: fallen.dice.map((die) => [...die.thrownIds]),
        free,
        names: fallen.names,
        tables: fallen.tables,
        block: fallen.block,
      },
    };
  });
  if (at !== draws.length) throw refuse('its dice do not account for its random numbers. Does a table take more than one, or does a function roll dice and leave them out?');
  return parts;
}
