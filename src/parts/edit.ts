/**
 * `edit`: a result as a list of parts, one for each term of its sum, each one with its sign, its text and the dice that
 * fell for it (decision D61). A result says everything this needs: the tree (`trace`) says which dice each term rolled,
 * and the faces say how many random numbers each part took, so each part gets its own piece of `draws`.
 */
import type { Formula, FormulaNode, Symbols } from '../ast.ts';
import type { ReadFormula } from '../evaluator/index.ts';
import type { Notation } from '../notation.ts';
import { nodeText, traceChildren } from '../trace.ts';
import type { DieTrace, Outcome, PartDie, RollPart, TraceNode } from '../types.ts';
import { isOutcome } from './outcome.ts';
import { flat, listType, positionsOf, rangeType, sumOf, typesIn, writtenIn } from './terms.ts';
import type { WrittenTerm } from './terms.ts';

type Op = '+' | '-';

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
  readonly names: [string, number | string][];
  readonly tables: [string, string][];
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
    if (node.kind === 'omitted') throw refuse('its trace left nodes out, because the roll was too big (see limits.traceNodes).');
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
      names.push([node.name, node.formula ? outcome.texts[node.formula.text] : (node.value as { value: number }).value]);
    } else if (node.kind === 'table') {
      tables.push([node.target, outcome.texts[node.cell]]);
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

/** Is it a chain of `*`, `/` and `%` with a remainder in it? */
function hasRemainder(node: FormulaNode): boolean {
  let left = node;
  while (left.type === 'binary' && left.op !== '%') left = left.left;
  return left.type === 'binary';
}

/** The sign and the text of each part of the sum, with its labels. */
function textsOf(formula: string, { end, rules }: Formula, nodes: readonly FormulaNode[]): { op: Op; text: string }[] {
  let op: Op = '+';
  let from = 0;
  return nodes.map((node) => {
    const { notes, at } = after(formula, node.end, end);
    const text = formula.slice(from, node.end).trim();
    // With this remainder, `-3%7` is 4 and `-(3%7)` is -3: the sign cannot change places, so the parentheses keep it where it is.
    const fixed = rules.remainderSign === 'divisor' && (op === '-' || text[0] === '-') && hasRemainder(node);
    const part = fixed ? { op, text: (`(${text})` + notes).trim() } : unsigned(op, text + notes);
    op = formula[at] as Op;
    from = at + 1;
    return part;
  });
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

/** The parts of `outcome`. `read` reads its formula with the notation that read it, one of `notations`, and `readSaved` a formula that it used. */
export function partsOf(outcome: Outcome, notations: readonly Notation[], read: (outcome: Outcome) => Formula, readSaved: ReadFormula): RollPart[] {
  checkOutcome(outcome);
  const { formula, notation, rollId, draws } = outcome;
  const tree = read(outcome);
  const { node } = tree;
  if (node.type === 'symbols') {
    const { terms } = writtenIn(node, formula);
    const dice = symbolDice(outcome, terms, tree.rules.symbols as Symbols);
    return [
      {
        op: '+',
        text: formula.trim(),
        dice,
        rolled: { text: formula.trim(), notation, rollId, terms: terms.map((term) => term.text), draws: [...draws], faces: facesOf(dice), thrown: [], free: 0, names: [], tables: [], block: false },
      },
    ];
  }
  const nodes = sumOf(node);
  const traces = sumOfTrace(outcome.trace);
  if (traces.length !== nodes.length) throw refuse('its trace does not have the shape of its formula. Was it rolled with other functions or modifiers, or was its trace too big?');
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
  const parts = textsOf(formula, tree, nodes).map(({ op, text }, i): RollPart => {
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
