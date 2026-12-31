/**
 * The dice that fell before, for the roll of a list of parts (decision D61). The roll asks for its dice as it asks for the
 * ones from outside, and this answers with the faces that `arrange` gave to each term; what it does not know is thrown.
 *
 * A part that did not change is not answered die by die: it gets the random numbers it had, in the order it had them, so it
 * gives the same again whatever it has inside, with its saved formulas, tables and functions.
 *
 * Safeguard S66 (docs/safeguards.md): a face goes to a die of the same type, and only once.
 */
import type { FormulaNode } from '../ast.ts';
import { numberOfFace } from '../attempts.ts';
import type { DieRequest, DieTrace, Outcome } from '../types.ts';
import type { Arranged, Loose, Seat } from './arrange.ts';
import type { Notation } from '../notation.ts';
import { flat, positionsOf, thrownFor } from './terms.ts';

/** A part in the roll. */
interface Part {
  readonly arranged: Arranged;
  /** How many of its numbers were given again; only for a part that did not change. */
  at: number;
  /** How many dice were told to take one of its numbers and did not take it yet. */
  owed: number;
  /** Did it stop being the same? A saved formula or a table changed in the meantime, so the rest of it is rolled. */
  broken: boolean;
  /** Does it have dice of one type only? Then no number can go to another type. */
  readonly even: boolean;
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
  private next = 0;

  private readonly notations: readonly Notation[];

  constructor(arranged: readonly Arranged[], notations: readonly Notation[]) {
    this.notations = notations;
    this.parts = arranged.map((one): Part => {
      const { read, turns, whole } = one;
      const types = new Set(read.dice.map((die) => die.die));
      const part: Part = { arranged: one, at: 0, owed: 0, broken: false, even: types.size + (read.rolled?.tables.length ? 1 : 0) < 2 };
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
  saw(kind: 'name' | 'table', key: string, value: number | string, byFunction = false): void {
    const part = this.current;
    if (!part?.arranged.whole) return;
    // A number that changed moves no die, unless it says how many there are; and then, with one type of dice, each number still goes to a die of its type.
    // A function may use the number as the faces of a die, so there it has to be the same (Safeguard S66, docs/safeguards.md).
    if (typeof value === 'number' && part.even && !byFunction) return;
    const { names, tables } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
    if (!(kind === 'name' ? names : tables).some(([name, before]) => name === key && before === value)) part.broken = true;
  }

  /** The next random number of a part that did not change; null when the source gives it. */
  number(): number | null {
    const part = this.current;
    if (!part?.arranged.whole || part.broken) return null;
    const { draws } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
    if (part.at < draws.length) {
      if (part.owed > 0) part.owed--;
      return draws[part.at++];
    }
    part.broken = true;
    return null;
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
        if (!part.broken && part.at + part.owed < draws.length) {
          part.owed++;
          return null;
        }
      } else if (place && want.reason === 'throw') this.seat(place, want, orders);
      else if (want.reason === 'explosion') this.explode(want);
      const face = this.faces.get(want.thrownId)?.shift();
      if (face !== undefined) return numberOfFace(face, want.sides);
      this.fresh.add(want.thrownId);
      // It gets its number now, so the numbers are the same with `rollDice` and without it.
      this.numberOf(want.thrownId);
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

  /** The number that a thrown die of this roll has in the result. A die that is new gets the next one, after all the ones of before. */
  numberOf(thrownId: number): number {
    let number = this.numbers.get(thrownId);
    if (number === undefined) this.numbers.set(thrownId, (number = this.next++));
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
      const same = whole && !part.broken && thrown.length === own.length && own.every(isOld);
      const again = this.kept.get(part);
      own.forEach((die, k) => {
        // A die with one face is not thrown: it is as old as its part.
        die.reused = die.thrownIds.length > 0 ? isOld(die) : whole;
        die.thrownIds = same ? thrown[k].map((id) => again?.get(id) as number) : die.thrownIds.map((id) => this.numberOf(id));
      });
    });
  }
}
