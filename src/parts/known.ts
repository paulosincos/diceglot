/**
 * The dice that fell before, for the roll of a list of parts (decision D61). The roll asks for its dice as it asks for the
 * ones from outside, and this answers with the faces that `arrange` gave to each term; what it does not know is thrown.
 *
 * A part that did not change is not answered die by die: it gets the random numbers it had, in the order it had them, so it
 * gives the same again whatever it has inside, with its saved formulas, tables and functions. A number that changed may
 * make it roll other dice, so the type of each die is compared when it takes its number. The number of the thrown die goes
 * by the face: a random number does not say which die had it, because a reroll may come after all the dice.
 *
 * A list that is joined is one part here: the parts that `arrange` kept, put together. What comes after them in the formula
 * may ask for its dice in the same call, so the type of each die is always compared.
 *
 * Safeguard S66 (docs/safeguards.md): a face goes to a die of the same type, and only once.
 */
import type { DiceNode, FormulaNode } from '../ast.ts';
import { numberOfFace } from '../attempts.ts';
import type { DieRequest, DieTrace, Outcome, PartDie, PartRolled } from '../types.ts';
import { compareReads, typesOfDraws } from './arrange.ts';
import type { Arranged, Loose, Seat } from './arrange.ts';
import type { Read } from '../evaluator/trace.ts';
import type { Notation } from '../notation.ts';
import { digitsOf, flat, listType, positionsOf, rangeType, thrownFor, thrownOf } from './terms.ts';

/** A die that the roll asked for, with its type. */
interface Owed {
  readonly die: DieRequest;
  readonly type: string;
}

/** A part in the roll. */
interface Part {
  readonly arranged: Arranged;
  /** How many of its numbers were given again; only for a part that did not change. */
  at: number;
  /** The dice that were told to take one of its numbers and did not take it yet, by their number in this roll. */
  readonly owed: Map<number, Owed>;
  /** Did it stop being the same? A saved formula or a table changed in the meantime, so the rest of it is rolled. */
  broken: boolean;
  /** Did a number that it reads change, or is its list joined? Then a die may not be where it was, and its face says which one it is. */
  changed: boolean;
  /**
   * The type of the die that had each of its numbers (`typesOfDraws`), when it may roll other dice: it `changed`, or nobody can
   * tell if a name or a table is what it was. Then the type of each die is compared. Null when it rolls the same dice as before.
   */
  types: readonly (string | null)[] | null;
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

const typeOfRequest = ({ faces, min, max }: DieRequest): string => (faces ? listType(faces as readonly number[]) : rangeType(min, max));

/** Says the type of each die of a group that is asked for, one after the other. A digit of a `d36%` has a type of its own, and a die of symbols has one that no old die has. */
function typer(): (want: DieRequest, term: object | null) => string {
  const orders = new Map<object, number>();
  return (want, term) => {
    if (Array.isArray(want.faces?.[0])) return 'symbols';
    const faces = (term as DiceNode | null)?.faces;
    if (!term || faces?.type !== 'digits') return typeOfRequest(want);
    const order = orders.get(term) ?? 0;
    orders.set(term, order + 1);
    const types = thrownOf(`d${faces.digits.join('')}%`).filter((one) => one !== null);
    return types[order % types.length].type;
  };
}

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
    const digits = digitsOf(type) ? thrownOf(type).filter((one) => one !== null) : null;
    if (digits) positionsOf(type, rolls[0], notations)?.forEach((digit, i) => add(thrown, digits[i].type, digit, thrownIds[i]));
    // An explosion that a reroll took away is one of these faces: the result does not have its number.
    else for (const face of rolls) add(thrown, type, face, thrownIds[0]);
    for (const one of explosions) for (const face of one.rolls) add(made, type, face, one.thrownIds[0]);
  }
  for (const faces of [thrown, made]) faces.forEach((ids) => ids.reverse());
  return { thrown, made };
}

/** Can this die take the next number of the part? It has to be of the type of the die that had it. Without one, the number is for no thrown die. */
function fits({ at, types }: Part, owed: Owed | undefined): boolean {
  return types === null || types[at] === (owed ? owed.type : null);
}

export class Known {
  private readonly places = new Map<object, Place>();
  private readonly entries = new Map<FormulaNode, Part>();
  /** In a list that is joined, the terms that are written in the parts that keep no dice. */
  private readonly rolled = new Set<object>();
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
  /** What each list of names, or of tables, had for a name. */
  private readonly values = new Map<object, Map<string, Read[]>>();
  /** How many times this attempt read each table of a part, by what the part had for it. */
  private readonly turns = new Map<object, number>();
  /** The numbers of `kept` that a die got by its face. */
  private readonly given = new Set<number>();
  private next = 0;
  /** The thrown die that the next random number is for. */
  private taker: number | null = null;

  private readonly notations: readonly Notation[];

  /** `joined`: is the list joined (`ReadParts`)? */
  constructor(arranged: readonly Arranged[], notations: readonly Notation[], joined: boolean) {
    this.notations = notations;
    for (const { read } of arranged) {
      const ids = flat([...(read.rolled?.thrown ?? []), ...flat(read.dice.map((die) => [die.thrownIds, ...die.explosions.map((other) => other.thrownIds)]))]);
      this.next = Math.max(this.next, read.rolled?.free ?? 0);
      for (const id of ids) this.next = Math.max(this.next, id + 1);
    }
    if (joined) {
      for (const { whole, read } of arranged) if (!whole) for (const { node } of read.terms) this.rolled.add(node);
      // It is rolled from the start to the end.
      this.current = this.join(arranged.filter(({ whole }) => whole).map(({ read }) => read));
      this.starts.set(this.current, 0);
      return;
    }
    const parts = arranged.map((one): Part => {
      const { read, turns, whole } = one;
      const part: Part = { arranged: one, at: 0, owed: new Map(), broken: false, changed: false, types: null, old: whole ? oldDice(read, notations) : NONE };
      read.written.terms.forEach(({ node }, i) => this.places.set(node, { part, turns: whole ? [] : turns[i], turn: 0 }));
      for (const node of read.nodes) this.entries.set(firstOf(node), part);
      return part;
    });
    // The numbers of a part that did not change are its own, unless another part has them: the list may come from two results.
    for (const part of parts) {
      if (!part.arranged.whole) continue;
      const again = new Map<number, number>();
      for (const id of flat(part.arranged.read.rolled?.thrown ?? [])) again.set(id, this.take(id));
      this.kept.set(part, again);
    }
  }

  /**
   * The parts of a list that is joined that did not change, as one part. The list may come from two results, so each die gets
   * here the number that it has in this roll.
   */
  private join(reads: readonly Arranged['read'][]): Part {
    const again = new Map<number, number>();
    const renumber = (ids: readonly number[]): number[] =>
      ids.map((id) => {
        const number = this.take(id);
        again.set(number, number);
        return number;
      });
    const dice = flat(reads.map((read) => read.dice)).map((die): PartDie => ({ ...die, thrownIds: renumber(die.thrownIds), explosions: die.explosions.map((made) => ({ ...made, thrownIds: renumber(made.thrownIds) })) }));
    const all = <T>(list: (rolled: PartRolled) => readonly T[]): T[] => flat(reads.map(({ rolled }) => list(rolled as PartRolled)));
    const rolled: PartRolled = { text: '', notation: '', rollId: '', terms: [], draws: all((one) => one.draws), faces: [], thrown: [], free: 0, names: all((one) => one.names), tables: all((one) => one.tables), block: true };
    const read: Arranged['read'] = { op: '+', text: '', dice, rolled, written: { terms: [], calls: false, names: [], calculated: false }, alone: null, nodes: [], terms: [] };
    const part: Part = {
      arranged: { read, whole: true, seats: [], turns: [], varies: false, own: [], joined: true, discarded: [] },
      at: 0,
      owed: new Map(),
      broken: false,
      changed: true,
      types: flat(reads.map((one) => typesOfDraws(one, this.notations) as NonNullable<Part['types']>)),
      old: oldDice(read, this.notations),
    };
    this.kept.set(part, again);
    return part;
  }

  /** An attempt starts: it reads the tables from the first row again (Safeguard S65, docs/safeguards.md). */
  begin(): void {
    this.turns.clear();
  }

  /** The roll is going to work out `node`. The parts are rolled one after the other, so this says which one is being rolled. */
  enter(node: FormulaNode, nextDie: number): void {
    const part = this.entries.get(node);
    if (!part || part === this.current) return;
    this.current = part;
    this.starts.set(part, nextDie);
  }

  /** What each name of a list had. Safeguard S19 (docs/safeguards.md): the list is read once, and not for each name of the formula. */
  private valuesOf(reads: readonly Read[]): ReadonlyMap<string, readonly Read[]> {
    let found = this.values.get(reads);
    if (!found) {
      found = new Map();
      for (const was of reads) {
        const had = found.get(was[0]);
        if (had) had.push(was);
        else found.set(was[0], [was]);
      }
      this.values.set(reads, found);
    }
    return found;
  }

  /** The cells that a part had for a table, in order, and how many times this attempt read it. */
  private rowOf(part: Part, target: string): { rows: readonly Read[]; turn: number } {
    const rows = this.valuesOf((part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>).tables).get(target) ?? [];
    return { rows, turn: this.turns.get(rows) ?? 0 };
  }

  /**
   * The roll is going to pick a row of a table, which takes a number. A part that had no row there has no number for it: the
   * table was an error that a function caught, or something before it changed.
   */
  picks(target: string): void {
    const part = this.current;
    if (!part?.arranged.whole || part.arranged.joined) return;
    const { rows, turn } = this.rowOf(part, target);
    if (turn >= rows.length) part.broken = true;
  }

  /** What the part had for a name or for a table. A name is one thing in a roll, and a table gives another row each time, so only the cell of this time counts. */
  private before(part: Part, kind: 'name' | 'table', key: string): readonly Read[] {
    if (kind === 'name') return this.valuesOf((part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>).names).get(key) ?? [];
    const { rows, turn } = this.rowOf(part, key);
    if (rows.length > 0) this.turns.set(rows, turn + 1);
    return rows.slice(turn, turn + 1);
  }

  /** The roll read a name or a table. When a part that did not change finds another thing there, its numbers are for other dice. */
  saw(kind: 'name' | 'table', read: Read): void {
    const part = this.current;
    if (!part?.arranged.whole) return;
    const before = this.before(part, kind, read[0]);
    // In a list that is joined, only a part that is new reads what nobody read before.
    if (part.arranged.joined && before.length === 0) return;
    const was = before.find((one) => compareReads(one, read) !== 'other');
    if (was && compareReads(was, read) === 'same') return;
    // Nobody can tell if it changed: a part of 2.6.0 or before says only the text of a formula, and the trace does not have what
    // gave an error that a function caught. Then the types are compared when they are known. When they are not, the part stays,
    // unless it reads now what it did not read before.
    if (was || before.length === 0) {
      part.types ??= typesOfDraws(part.arranged.read, this.notations);
      // An error says nothing new: the part may have had it (C23).
      if (part.types === null && !was && read[2] !== null) part.broken = true;
      return;
    }
    part.changed = true;
    // A number that changed may say how many dice there are, or how many faces they have. `number` sees if each die is still of the type of the one that had its number.
    // A saved formula that is now a number had dice of its own, and nobody else can take them.
    if (typeof read[1] === 'number' && !before.some((one) => typeof one[1] === 'string')) part.types ??= typesOfDraws(part.arranged.read, this.notations);
    else part.types = null;
    if (part.types === null) part.broken = true;
  }

  /**
   * An argument of a function failed, and the function may catch the error. The dice from `first` up to `end` that were asked for
   * and took no number never will: the numbers that are left are for the dice after them.
   */
  failed(first: number, end: number): void {
    const owed = this.current?.owed;
    for (let id = first; owed && id < end; id++) owed.delete(id);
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
    const one = id === null ? undefined : owed.get(id);
    // A die that had no number to take is a new one, and the numbers that are left stay for the dice that wait for them.
    if (id !== null && !one) return [];
    if (!part.broken) {
      const { draws } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
      if (part.at < draws.length && fits(part, one)) {
        const draw = draws[part.at++];
        if (one) {
          owed.delete(one.die.thrownId);
          this.show(part, one, draw);
        }
        return draw;
      }
      part.broken = true;
    }
    if (!one) return [];
    const lost = [...owed.values()].map(({ die }) => die);
    owed.clear();
    for (const { thrownId } of lost) this.throwNow(thrownId);
    return lost;
  }

  /**
   * The die took `draw`, a random number of its part. A die of the formula gets its number at once, so the numbers are
   * the same with `rollDice`, which asks for its explosions by it. A die of an explosion waits until it is in the result,
   * because a reroll may take it away.
   */
  private show(part: Part, { die, type }: Owed, draw: number): void {
    const { thrownId, reason, faces, min, sides } = die;
    if (reason === 'reroll') return;
    const position = Math.floor(draw * sides);
    this.shown.set(thrownId, { part, made: reason === 'explosion', face: faceKey(type, faces ? (faces[position] as number) : min + position) });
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
    const typeOf = typer();
    return wants.map((want, i) => {
      const term = terms[i];
      const place = term ? this.places.get(term) : undefined;
      const part = place?.part ?? this.current;
      if (part?.arranged.whole) {
        // Dice of symbols are all one node, so the part that is being rolled does not say whose they are.
        const { draws } = part.arranged.read.rolled as NonNullable<Arranged['read']['rolled']>;
        if (place && Array.isArray(want.faces?.[0])) return draws[part.at++];
        if (!part.broken && !(term && this.rolled.has(term)) && part.at + part.owed.size < draws.length) {
          part.owed.set(want.thrownId, { die: want, type: typeOf(want, term) });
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
      const { whole, read, joined } = part.arranged;
      const thrown = read.rolled?.thrown ?? [];
      const isOld = (die: DieTrace): boolean => !die.thrownIds.some((id) => this.fresh.has(id));
      const same = whole && !part.broken && !part.changed && thrown.length === own.length && own.every(isOld);
      const again = this.kept.get(part);
      // A die with one face is not thrown: it is as old as its part. In a list that is joined, the old ones are the first ones.
      const single = read.dice.filter((die) => die.thrownIds.length === 0).map((die) => die.rolls[0]).reverse();
      const isOldSingle = ({ rolls }: DieTrace): boolean => {
        if (!joined) return whole;
        if (single.length === 0 || single[single.length - 1] !== rolls[0]) return false;
        single.pop();
        return true;
      };
      own.forEach((die, k) => {
        die.reused = die.thrownIds.length > 0 ? isOld(die) : isOldSingle(die);
        die.thrownIds = same ? thrown[k].map((id) => again?.get(id) as number) : die.thrownIds.map((id) => this.numberOf(id));
      });
    });
  }
}
