/**
 * The dice that fell before, for the roll of a list of parts (decision D61). The roll asks for its dice as it asks for the
 * ones from outside, and this answers with the faces that `arrange` gave to each term; what it does not know is thrown.
 *
 * A part that did not change is not answered die by die: it gets the random numbers it had, in the order it had them, so it
 * gives the same again whatever it has inside, with its saved formulas, tables and functions. A number that changed may
 * make it roll other dice, so the type of each die is compared when it takes its number. The number of the thrown die goes
 * by the face: a random number does not say which die had it, because a reroll may come after all the dice.
 *
 * Safeguard S66 (docs/safeguards.md): a face goes to a die of the same type, and only once.
 */
import type { FormulaNode } from '../ast.ts';
import { numberOfFace } from '../attempts.ts';
import type { DieRequest, DieTrace, Outcome } from '../types.ts';
import type { Arranged, Loose, Seat } from './arrange.ts';
import type { Notation } from '../notation.ts';
import { digitsOf, flat, listType, positionsOf, rangeType, thrownFor } from './terms.ts';

/** A part in the roll. */
interface Part {
  readonly arranged: Arranged;
  /** How many of its numbers were given again; only for a part that did not change. */
  at: number;
  /** The dice that were told to take one of its numbers and did not take it yet, by their number in this roll. */
  readonly owed: Map<number, DieRequest>;
  /** Did it stop being the same? A saved formula or a table changed in the meantime, so the rest of it is rolled. */
  broken: boolean;
  /** Did a number that it reads change? Then it may roll other dice, and the type of each one is compared with `types`. */
  moved: boolean;
  /**
   * The types of the dice that had its numbers, when it has dice of one type only, in an order that repeats: a `d36%` is a
   * `d3` and a `d6`. Null is a number that no thrown die had: the row of a table, or a die of one face. The whole list is
   * null when nobody can tell whose each number is.
   */
  readonly types: readonly (string | null)[] | null;
  /** The thrown dice it had, when it did not change: the ones of the formula, and the ones that explosions made. */
  readonly old: { readonly thrown: Faces; readonly made: Faces };
}

/** The numbers of the thrown dice that showed each face of each type; the first one is the last of its list. */
type Faces = ReadonlyMap<string, number[]>;

/** A die that took a random number of its part, by the first face it showed. */
interface Shown {
  readonly part: Part;
  readonly made: boolean;
  readonly face: string;
}

/** A term of dice in the roll. */
interface Place {
  readonly part: Part;
  readonly turns: readonly (readonly Seat[])[];
  /** How many times it was rolled. */
  turn: number;
}

/** The node that the roll works out first in a part: a chain of operators starts at the operand on its left end. */
function firstOf(node: FormulaNode): FormulaNode {
  let first = node;
  while (first.type === 'binary') first = first.left;
  return first;
}

const NONE: Part['old'] = /* @__PURE__ */ Object.freeze({ thrown: new Map(), made: new Map() });

/** Whose the numbers of a part that did not change are, for `Part.types`. */
function typesOf({ dice, rolled }: Arranged['read']): Part['types'] {
  const { draws, faces, tables } = rolled as NonNullable<typeof rolled>;
  if (dice.length === 0) return draws.length === tables.length ? [null] : null;
  const type = dice[0].die;
  if (dice.some((die) => die.die !== type)) return null;
  const digits = digitsOf(type)?.filter((digit) => digit > 0);
  // Other numbers are of tables, or of dice of symbols, which are not in the list.
  if (draws.length !== (digits ? digits.length * dice.length : faces.length)) return null;
  if (digits) return digits.map((digit) => (digit > 1 ? rangeType(1, digit) : null));
  return [dice.every((die) => die.thrownIds.length === 0) ? null : type];
}

const typeOfRequest = ({ faces, min, max }: DieRequest): string => (faces ? listType(faces as readonly number[]) : rangeType(min, max));

/** A face of a type, for `Faces`. */
const faceKey = (type: string, face: number): string => `${type} ${face}`;

/** The thrown dice of a part that did not change, by the faces they showed, for `Part.old`. */
function oldDice({ dice }: Arranged['read'], notations: readonly Notation[]): Part['old'] {
  const thrown = new Map<string, number[]>();
  const made = new Map<string, number[]>();
  const add = (faces: Map<string, number[]>, type: string, face: number, id: number | undefined): void => {
    if (id === undefined) return;
    const key = faceKey(type, face);
    const ids = faces.get(key);
    if (ids) ids.push(id);
    else faces.set(key, [id]);
  };
  for (const { die: type, rolls, thrownIds, explosions } of dice) {
    const digits = digitsOf(type)?.filter((digit) => digit > 1);
    if (digits) positionsOf(type, rolls[0], notations)?.forEach((digit, i) => add(thrown, rangeType(1, digits[i]), digit, thrownIds[i]));
    // An explosion that a reroll took away is one of these faces: the result does not have its number.
    else for (const face of rolls) add(thrown, type, face, thrownIds[0]);
    for (const one of explosions) for (const face of one.rolls) add(made, type, face, one.thrownIds[0]);
  }
  for (const faces of [thrown, made]) faces.forEach((ids) => ids.reverse());
  return { thrown, made };
}

/** Can `die` take the next number of the part? It has to be of the type of the die that had it. Without `die`, the number is for no thrown die. */
function fits({ at, types, moved }: Part, die: DieRequest | undefined): boolean {
  if (!moved || !types) return true;
  const type = types[at % types.length];
  if (!die) return type === null;
  // A part with dice of symbols has no `types`, so the faces are numbers.
  return type === typeOfRequest(die);
}

export class Known {
  private readonly parts: readonly Part[];
  private readonly places = new Map<object, Place>();
  private readonly entries = new Map<FormulaNode, Part>();
  private current: Part | null = null;
  /** Where the dice of each part start, in the order of the roll. */
  private readonly starts = new Map<Part, number>();
  /** The faces that wait for each thrown die, by its number in this roll. */
  private readonly faces = new Map<number, number[]>();
  /** The explosions that wait for each die of the formula. */
  private readonly made = new Map<number, Loose[]>();
  /** The thrown dice that have a face of now. */
  private readonly fresh = new Set<number>();
  /** The number that a thrown die of this roll has in the result: the one it had before, or a new one. */
  private readonly numbers = new Map<number, number>();
  private readonly taken = new Set<number>();
  /** For each part that did not change, the number that each of its thrown dice has in the result. */
  private readonly kept = new Map<Part, Map<number, number>>();
  /** The dice that took a random number of a part that did not change, by their number in this roll. */
  private readonly shown = new Map<number, Shown>();
  /** The numbers of `kept` that a die got by its face. */
  private readonly given = new Set<number>();
  private next = 0;
  /** The thrown die that the next random number is for. */
  private taker: number | null = null;

  private readonly notations: readonly Notation[];

  constructor(arranged: readonly Arranged[], notations: readonly Notation[]) {
    this.notations = notations;
    this.parts = arranged.map((one): Part => {
      const { read, turns, whole } = one;
      const part: Part = { arranged: one, at: 0, owed: new Map(), broken: false, moved: false, types: whole ? typesOf(read) : null, old: whole ? oldDice(read, notations) : NONE };
      read.written.terms.forEach(({ node }, i) => this.places.set(node, { part, turns: whole ? [] : turns[i], turn: 0 }));
      for (const node of read.nodes) this.entries.set(firstOf(node), part);
      const ids = flat([...(read.rolled?.thrown ?? []), ...flat(read.dice.map((die) => [die.thrownIds, ...die.explosions.map((other) => other.thrownIds)]))]);
      this.next = Math.max(this.next, read.rolled?.free ?? 0);
      for (const id of ids) this.next = Math.max(this.next, id + 1);
      return part;
    });
    // The numbers of a part that did not change are its own, unless another part has them: the list may come from two results.
    for (const part of this.parts) {
      if (!part.arranged.whole) continue;
      const again = new Map<number, number>();
      for (const id of flat(part.arranged.read.rolled?.thrown ?? [])) again.set(id, this.take(id));
      this.kept.set(part, again);
    }
  }

  /** The roll is going to work out `node`. The parts are rolled one after the other, so this says which one is being rolled. */
  enter(node: FormulaNode, nextDie: number): void {
    const part = this.entries.get(node);
    if (!part || part === this.current) return;
    this.current = part;
    this.starts.set(part, nextDie);
  }

  /** The roll read a name or a table. When a part that did not change finds another thing there, its numbers are for other dice. */
  saw(kind: 'name' | 'table', key: string, value: number | string): void {
    const part = this.current;
    if (!part?.arranged.whole) return;
    const { names, tables } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
    const before = (kind === 'name' ? names : tables).filter(([name]) => name === key);
    if (before.some(([, was]) => was === value)) return;
    // A number that changed may say how many dice there are, or how many faces they have. With one type of dice, `number` sees if each one is still of that type.
    // A saved formula that is now a number had dice of its own, and nobody else can take them.
    if (typeof value === 'number' && part.types && !before.some(([, was]) => typeof was === 'string')) part.moved = true;
    else part.broken = true;
  }

  /** The next random number is for this thrown die; null for what is not a thrown die. */
  takes(thrownId: number | null): void {
    this.taker = thrownId;
  }

  /**
   * The next random number of a part that did not change. When the source has to give it, the dice that were told to take a
   * number of the part and cannot have it any more: they are thrown now. The list is empty when there are none.
   */
  number(): number | readonly DieRequest[] {
    const part = this.current;
    const id = this.taker;
    this.taker = null;
    if (!part?.arranged.whole) return [];
    const { owed } = part;
    const die = id === null ? undefined : owed.get(id);
    // A die that had no number to take is a new one, and the numbers that are left stay for the dice that wait for them.
    if (id !== null && !die) return [];
    if (!part.broken) {
      const { draws } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
      if (part.at < draws.length && fits(part, die)) {
        const draw = draws[part.at++];
        if (die) {
          owed.delete(die.thrownId);
          this.show(part, die, draw);
        }
        return draw;
      }
      part.broken = true;
    }
    if (!die) return [];
    const lost = [...owed.values()];
    owed.clear();
    for (const { thrownId } of lost) this.throwNow(thrownId);
    return lost;
  }

  /**
   * The die took `draw`, a random number of its part. A die of the formula gets its number at once, so the numbers are
   * the same with `rollDice`, which asks for its explosions by it. A die of an explosion waits until it is in the result,
   * because a reroll may take it away.
   */
  private show(part: Part, die: DieRequest, draw: number): void {
    const { thrownId, reason, faces, min, sides } = die;
    if (reason === 'reroll') return;
    const position = Math.floor(draw * sides);
    this.shown.set(thrownId, { part, made: reason === 'explosion', face: faceKey(typeOfRequest(die), faces ? (faces[position] as number) : min + position) });
    if (reason === 'throw') this.numberOf(thrownId);
  }

  /** The number of the first thrown die of the part that showed this face and whose number is free. */
  private byFace({ part, made, face }: Shown): number | undefined {
    const { old } = part;
    const again = this.kept.get(part);
    for (const faces of made ? [old.made, old.thrown] : [old.thrown, old.made]) {
      const ids = faces.get(face) ?? [];
      // A number that was given is never free again, so each one leaves the list.
      for (let id = ids.pop(); id !== undefined; id = ids.pop()) {
        const number = again?.get(id);
        if (number === undefined || this.given.has(number)) continue;
        this.given.add(number);
        return number;
      }
    }
    return undefined;
  }

  /** The die has a face of now. It gets its number at once, so the numbers are the same with `rollDice` and without it. */
  private throwNow(thrownId: number): void {
    this.fresh.add(thrownId);
    this.numberOf(thrownId);
  }

  /**
   * The random number of each die of a group: the one of a face that fell before; null for a die that the roll draws, with
   * `number`; and undefined for a die that has to be thrown now.
   */
  answer(wants: readonly DieRequest[], terms: readonly (object | null)[]): (number | null | undefined)[] {
    const orders = new Map<Place, number>();
    return wants.map((want, i) => {
      const term = terms[i];
      const place = term ? this.places.get(term) : undefined;
      const part = place?.part ?? this.current;
      if (part?.arranged.whole) {
        // Dice of symbols are all one node, so the part that is being rolled does not say whose they are.
        const { draws } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
        if (place && Array.isArray(want.faces?.[0])) return draws[part.at++];
        if (!part.broken && part.at + part.owed.size < draws.length) {
          part.owed.set(want.thrownId, want);
          return null;
        }
      } else if (place && want.reason === 'throw') this.seat(place, want, orders);
      else if (want.reason === 'explosion') this.explode(want);
      const face = this.faces.get(want.thrownId)?.shift();
      if (face !== undefined) return numberOfFace(face, want.sides);
      this.throwNow(want.thrownId);
      return undefined;
    });
  }

  /** The first throw of a die of a term: the die of its seat, if there is one, waits with all its faces. */
  private seat(place: Place, want: DieRequest, orders: Map<Place, number>): void {
    const order = orders.get(place) ?? 0;
    orders.set(place, order + 1);
    if (order === 0) place.turn++;
    const seats = place.turns[place.turn - 1] ?? [];
    const each = seats.length > 0 ? thrownFor(seats[0].term.type) : 1;
    const die = seats[Math.floor(order / each)]?.die;
    if (!die) return;
    const at = order % each;
    this.keep(want.thrownId, die, at);
    this.made.set(want.thrownId, [...die.explosions]);
  }

  private explode({ from, thrownId }: DieRequest): void {
    const die = this.made.get(from as number)?.shift();
    if (die) this.keep(thrownId, die, 0);
  }

  /** The faces of `die` are for the thrown die `thrownId`. `at` is which of its thrown dice it is: a `d66%` is two. */
  private keep(thrownId: number, die: Loose, at: number): void {
    this.faces.set(thrownId, die.rolls.map((face) => (positionsOf(die.type, face, this.notations) as number[])[at]));
    const before = die.thrownIds[at] as number | undefined;
    if (before !== undefined) this.numbers.set(thrownId, this.take(before));
  }

  /** The number `before` when no other die has it, or else a new one. */
  private take(before: number): number {
    if (this.taken.has(before)) return this.next++;
    this.taken.add(before);
    return before;
  }

  /**
   * The number that a thrown die of this roll has in the result. A die that is new gets the next one, after all the ones of
   * before, and so does an old one when no number is left for its face: the second throw of a die that is now a die of its own.
   */
  numberOf(thrownId: number): number {
    let number = this.numbers.get(thrownId);
    if (number === undefined) {
      const shown = this.shown.get(thrownId);
      number = (shown && this.byFace(shown)) ?? this.next++;
      this.numbers.set(thrownId, number);
    }
    return number;
  }

  /** Writes in the result which dice were kept, and gives them the numbers they had. */
  finish({ dice }: Outcome): void {
    const starts = [...this.starts];
    starts.forEach(([part, from], i) => {
      const own = dice.slice(from, starts[i + 1]?.[1] ?? dice.length);
      const { whole, read } = part.arranged;
      const thrown = read.rolled?.thrown ?? [];
      const isOld = (die: DieTrace): boolean => !die.thrownIds.some((id) => this.fresh.has(id));
      const same = whole && !part.broken && !part.moved && thrown.length === own.length && own.every(isOld);
      const again = this.kept.get(part);
      own.forEach((die, k) => {
        // A die with one face is not thrown: it is as old as its part.
        die.reused = die.thrownIds.length > 0 ? isOld(die) : whole;
        die.thrownIds = same ? thrown[k].map((id) => again?.get(id) as number) : die.thrownIds.map((id) => this.numberOf(id));
      });
    });
  }
}
