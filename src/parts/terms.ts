/**
 * What `edit` and a roll of a list of parts read in a formula: the parts of its sum, the terms of dice written in each
 * part, and the type of a die, which says where a face that fell may be used (Safeguard S66, docs/safeguards.md).
 */
import { childrenOf, diceIn } from '../ast.ts';
import type { DiceNode, FormulaNode, NotationSymbols, SymbolDice } from '../ast.ts';
import type { Notation } from '../notation.ts';

/** A term of dice whose count and faces are written as numbers: its dice can be told before the roll, so they can be given to it. */
export interface WrittenTerm {
  readonly node: DiceNode | SymbolDice;
  readonly type: string;
  readonly text: string;
  /** How many dice it has each time it is rolled. */
  readonly count: number;
  /** Does it have a modifier that makes new dice? */
  readonly explodes: boolean;
}

/** What is written in a formula, or in a part of one. */
export interface Written {
  /** In the order of the text. */
  readonly terms: readonly WrittenTerm[];
  /** Does a function have terms of dice in its arguments? It may roll them many times. */
  readonly calls: boolean;
  readonly names: readonly string[];
  /** Does it have a table, or dice that depend on others: a calculated count or calculated faces, or a target that is rolled? */
  readonly calculated: boolean;
}

/** One list with the items of many. */
export function flat<T>(lists: Iterable<readonly T[]>): T[] {
  const all: T[] = [];
  for (const list of lists) for (const item of list) all.push(item);
  return all;
}

/** The digits of a `d66%`, or null for any other type. */
export const digitsOf = (type: string): number[] | null => (/^d\d+%$/.test(type) ? [...type.slice(1, -1)].map(Number) : null);

/** The type of the dice whose faces go from `min` to `max`. */
export function rangeType(min: number, max: number): string {
  if (min === 1) return `d${max}`;
  return min === -1 && max === 1 ? 'dF' : `d[${min}-${max}]`;
}

/** The type of a die with a number of its own on each face. */
export const listType = (faces: readonly number[]): string => (faces.length > 1 ? `d[${faces.join(',')}]` : `d[${faces[0]}-${faces[0]}]`);

/** The type of the dice of a term; null when its faces are calculated, or when there is nothing to throw. */
function typeOf({ faces }: DiceNode): string | null {
  switch (faces.type) {
    case 'range':
      return faces.max > faces.min ? rangeType(faces.min, faces.max) : null;
    case 'list':
      return faces.values.length > 1 ? listType(faces.values) : null;
    case 'digits':
      return faces.digits.some((digit) => digit > 1) ? `d${faces.digits.join('')}%` : null;
    case 'stunt':
      return 'd6';
    default:
      return null;
  }
}

/** How many dice are thrown for one die of this type: a `d66%` is two. */
export function thrownFor(type: string): number {
  return digitsOf(type)?.filter((digit) => digit > 1).length ?? 1;
}

/** A die that is thrown for a die of some type. */
interface ThrownDie {
  /** A digit of a `d36%` has a type of its own, `d36% 0` and `d36% 1`: it is not the die of the same faces. */
  readonly type: string;
  readonly sides: number;
  /** The faces of a `d[1,3,5]`, where the same one may be there twice. */
  readonly list: readonly number[] | null;
}

/** A die whose faces are numbers, and that has no digits. */
function numbered(type: string): ThrownDie {
  const list = type.includes(',') ? type.slice(2, -1).split(',').map(Number) : null;
  const range = /^d(?:(\d+)|\[(-?\d+)-(-?\d+)\])$/.exec(type);
  return { type, sides: list ? list.length : !range ? 3 : range[1] ? Number(range[1]) : Number(range[3]) - Number(range[2]) + 1, list };
}

/** The dice thrown for one die of this type, which shows numbers: a `d36%` is two. A digit with one face takes a random number too, and is not thrown: it is null. */
export function thrownOf(type: string): (ThrownDie | null)[] {
  const digits = digitsOf(type)?.filter((digit) => digit > 0);
  if (!digits) return [numbered(type)];
  let order = 0;
  return digits.map((sides) => (sides > 1 ? { type: `${type} ${order++}`, sides, list: null } : null));
}

/** The faces of a die that has a name and not a number, such as `ability`; null when no notation has a die with this name. */
function facesOfKind(type: string, notations: readonly Notation[]): NotationSymbols['dice'][string] | null {
  for (const { symbols } of notations) if (symbols && Object.prototype.hasOwnProperty.call(symbols.dice, type)) return symbols.dice[type];
  return null;
}

/** The position of each thrown die, from 1, when a die of this type shows `face`; null when it has no such face. */
export function positionsOf(type: string, face: number, notations: readonly Notation[]): number[] | null {
  const digits = digitsOf(type);
  if (digits) {
    const shown = [...String(face).padStart(digits.length, '0')].map(Number);
    const right = shown.length === digits.length && digits.every((digit, i) => (digit === 0 ? shown[i] === 0 : shown[i] >= 1 && shown[i] <= digit));
    return right ? shown.filter((_, i) => digits[i] > 1) : null;
  }
  const kind = facesOfKind(type, notations);
  const range = /^d(?:(\d+)|(F)|\[(-?\d+)-(-?\d+)\])$/.exec(type);
  let position = 0;
  if (kind) {
    position = face <= kind.length ? face : 0;
  } else if (range) {
    const [min, max] = range[1] ? [1, Number(range[1])] : range[2] ? [-1, 1] : [Number(range[3]), Number(range[4])];
    position = face <= max ? face - min + 1 : 0;
  } else if (/^d\[.+,.+\]$/.test(type)) {
    position = type.slice(2, -1).split(',').map(Number).indexOf(face) + 1;
  }
  return position > 0 ? [position] : null;
}

/** How many dice the term rolls, by the rules of its count; null when it is calculated. `dS` is always three. */
function countOf(node: DiceNode): number | null {
  const { count, faces } = node;
  if (faces.type === 'stunt') return 3;
  if (count !== null && count.type !== 'number') return null;
  return Math.max(diceIn(node, count === null ? 1 : count.value).quantity, 0);
}

const explodes = ({ draw, steps }: DiceNode): boolean => draw.explode !== null || steps.some((step) => step.type === 'explode');

/** What is written under `root`, whose positions are of `text`. Safeguard S22 (docs/safeguards.md): a list of what is left, so a long chain cannot overflow the stack. */
export function writtenIn(root: FormulaNode, text: string): Written {
  const terms: WrittenTerm[] = [];
  const names: string[] = [];
  let calls = false;
  let calculated = false;
  // `inside`: in a count, in faces or in a target, where a die is not one of the dice of the part.
  const todo: { node: FormulaNode; inside: boolean; called: boolean }[] = [{ node: root, inside: false, called: false }];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    const { node, inside } = next;
    const called = next.called || node.type === 'call';
    if (node.type === 'name') names.push(node.name);
    else if (node.type === 'table') calculated = true;
    else if (node.type === 'symbols') {
      for (const die of node.dice) terms.push({ node: die, type: die.name, text: text.slice(die.start, die.end), count: die.count, explodes: false });
    } else if (node.type === 'dice') {
      const type = typeOf(node);
      const count = countOf(node);
      if (inside || count === null || node.faces.type === 'expr') calculated = true;
      else if (type !== null) {
        terms.push({ node, type, text: text.slice(node.start, node.end), count, explodes: explodes(node) });
        calls ||= called;
      }
    }
    // In a group, what comes after the arguments is a target of its modifiers.
    const args = node.type === 'group' ? node.args.length : node.type === 'dice' ? 0 : Infinity;
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) todo.push({ node: children[i], inside: inside || i >= args, called });
  }
  return { terms, calls, names, calculated };
}

/** The type of the dice of every term under `root`, by where the term starts. A term whose faces are calculated has none. Safeguard S22 (docs/safeguards.md): a list of what is left, not recursion. */
export function typesIn(root: FormulaNode): Map<number, string> {
  const types = new Map<number, string>();
  const todo: FormulaNode[] = [root];
  for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
    const type = node.type === 'dice' ? typeOf(node) : null;
    if (type !== null) types.set(node.start, type);
    for (const child of childrenOf(node)) todo.push(child);
  }
  return types;
}

/** The parts of the sum of a formula, from the first to the last. */
export function sumOf(root: FormulaNode): FormulaNode[] {
  const found: FormulaNode[] = [];
  let node = root;
  while (node.type === 'binary' && (node.op === '+' || node.op === '-')) {
    found.push(node.right);
    node = node.left;
  }
  found.push(node);
  return found.reverse();
}
