/**
 * Where each die of a list of parts goes (decision D61). `preview` shows it and the roll follows it, so the two never
 * differ. Nothing here rolls a die of the result.
 *
 * 1. A part that did not change is whole: it will give the same again, whatever it has inside.
 * 2. In a part that changed, each die that still fits stays in its place.
 * 3. The dice that lost their place take the free places that `redistribute` lets them take, in the order they were rolled.
 *
 * A list that is joined, where one call of a function rolls more than one part, has rules of its own: see `arrangeJoined`.
 *
 * Safeguard S66 (docs/safeguards.md): a die only takes a place of its own type, and only one.
 */
import { DiceError } from '../errors.ts';
import { evalCounts, evaluateFormula } from '../evaluator/index.ts';
import type { NameRead } from '../evaluator/trace.ts';
import { message } from '../messages.ts';
import type { Notation } from '../notation.ts';
import { readersOf } from '../readers.ts';
import type { PartDie, PartPreview, PreviewDie, Redistribute, Settings } from '../types.ts';
import { facesOf, fallenIn } from './edit.ts';
import type { ReadPart, ReadParts } from './read.ts';
import { flat, positionsOf, thrownOf } from './terms.ts';
import type { WrittenTerm } from './terms.ts';

/** A die that fell and may take a place: one that was thrown first, or one that an explosion made. */
export interface Loose {
  /** Which roll it comes from, counting from 0 in the order of the list: the parts may come from more than one. */
  readonly roll: number;
  readonly id: number;
  readonly type: string;
  readonly rolls: readonly number[];
  readonly symbols: PartDie['symbols'];
  readonly thrownIds: readonly number[];
  /** The part where it fell. */
  readonly part: number;
  /** Its place there: the term, the turn and the order; empty for an explosion. */
  readonly place: string;
  /** The explosions that go with it. */
  explosions: readonly Loose[];
}

/** A place for a die in a term. */
export interface Seat {
  readonly place: string;
  readonly term: WrittenTerm;
  die: Loose | null;
  /** Is the die in it one that stayed in its term? */
  stayed: boolean;
}

/** What a part does. */
export interface Arranged {
  readonly read: ReadPart;
  /** It gives exactly what it gave before, and has no seats. */
  whole: boolean;
  /** Its places, in the order they are rolled. */
  readonly seats: readonly Seat[];
  /** The places of each term, by turn. */
  readonly turns: readonly (readonly (readonly Seat[])[])[];
  /** Do its own dice say how many dice it has, or a name that a function asks for and that is not a known number? */
  readonly varies: boolean;
  /** The types of the dice that its functions throw by themselves: they are in no term, so no die that fell can take their places. */
  readonly own: readonly string[];
  /** Is its list joined? Then only the roll tells which dice it has. */
  readonly joined: boolean;
  /** The dice that fell for it and are not used. */
  discarded: PreviewDie[];
}

const sameList = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

/** Is the part as it was when it was rolled? The types count too: a letter of dice of symbols may be another die when the rest of the formula changes. */
function unchanged({ text, dice, rolled, written }: ReadPart, { notation }: Settings): boolean {
  if (rolled === null || rolled.text !== text || rolled.notation !== notation) return false;
  return dice.every((die) => !die.out && (die.term === null || written.terms[die.term]?.type === die.die)) && sameList(facesOf(dice), rolled.faces);
}

/** The order the dice were rolled in, one roll after the other. */
const byAge = (a: Loose, b: Loose): number => a.roll - b.roll || a.id - b.id;

const placeOf = (term: number, turn: number, order: number): string => `${term}/${turn}/${order}`;

// The places

/** The term and the turn of each die that a part is going to roll, in order. */
type Shape = readonly { term: number; turn: number }[];

/** The dice of a part whose terms are each rolled once. */
const writtenShape = (terms: readonly WrittenTerm[]): Shape => flat(terms.map(({ count }, term) => Array.from({ length: count }, () => ({ term, turn: 0 }))));

/** The dice that are in a written term. */
function shapeOf(dice: readonly { term: number | null; turn: number }[]): Shape {
  return flat(dice.map(({ term, turn }) => (term === null ? [] : [{ term, turn }])));
}

/** The dice of a trial. */
type Dice = Pick<Known, 'shape' | 'own'>;

const sameDice = (a: Dice, b: Dice): boolean =>
  a.shape.length === b.shape.length && a.own.length === b.own.length && a.shape.every(({ term, turn }, i) => term === b.shape[i].term && turn === b.shape[i].turn) && a.own.every((type, i) => type === b.own[i]);

/** What is known of the dice of a part before it is rolled. */
interface Known {
  readonly shape: Shape;
  /** Do the dice themselves say how many there are, as in `repeat(1d4, 2d6)`? Then the shape is only one of the ones it may have. */
  readonly varies: boolean;
  /** Did a function ask for a name that is not a known number? Then the shape is the one for a 1. */
  readonly guessed: boolean;
  /** The types of the dice that its functions throw by themselves. */
  readonly own: readonly string[];
}

/** How many times a part with a function is tried. One roll may fail, as when it divides by the successes of a throw, and two may agree by chance. */
const TRIALS = 8;
/** In a trial where every die shows the same end, the numbers after these are of any kind: a die that always explodes never ends. */
const ENDS = 64;

/**
 * Numbers for a roll that only shows how many times a function rolls its arguments: always the same ones for a trial. In the
 * second trial the first dice show the lowest face, and in the third the highest: most counts are different there.
 */
function trial(number: number): () => number {
  let state = 1 + number * 1000003;
  let taken = 0;
  const end = number === 1 ? 0 : number === 2 ? 1 - 2 ** -30 : null;
  return () => {
    state = (state * 48271) % 2147483647;
    return end !== null && taken++ < ENDS ? end : state / 2147483647;
  };
}

/** Says how many dice each part has. The trials of all the parts together have the steps of one roll (Safeguard S19, docs/safeguards.md). */
class Shapes {
  private readonly settings: Settings;
  private readonly known = new Map<string, Known>();
  private room: number;
  private readonly trials: number;
  /** Did a function ask for a name that no part had as a number? */
  private guessed = false;

  /** `trials`: how many times a part with a function is tried. In a list that is joined, nobody asks if the dice vary. */
  constructor(settings: Settings, parts: readonly ReadPart[], trials = TRIALS) {
    this.trials = trials;
    // A name is worth what it was in the result, and 1 when it is new: the program is not asked.
    const names = new Map<string, number>();
    for (const { rolled } of parts) for (const [name, value] of rolled?.names ?? []) if (typeof value === 'number') names.set(name, value);
    this.room = settings.limits.steps;
    this.settings = {
      ...settings,
      average: false,
      detail: 'full',
      rollDice: undefined,
      symbolName: undefined,
      resolve: (name) => {
        this.guessed ||= !names.has(name);
        return names.get(name) ?? 1;
      },
      table: () => ({ pick: (random) => (random(), { text: '1' }) }),
    };
  }

  of(part: ReadPart, same: boolean): Known {
    const { alone, written, text } = part;
    let known: Known | undefined = { shape: writtenShape(written.terms), varies: false, guessed: false, own: [] };
    if (alone !== null && written.calls) {
      known = this.known.get(text);
      if (!known) this.known.set(text, (known = this.tried(text, alone)));
    }
    return same ? { ...known, shape: shapeOf(part.dice), own: [] } : known;
  }

  /**
   * Rolls the part alone many times, to see how many times each function rolls its arguments, and which dice it throws by
   * itself. When two rolls do not have the same dice, or nobody can see it in two rolls, the dice of the part vary.
   */
  private tried(text: string, alone: NonNullable<ReadPart['alone']>): Known {
    let first: Dice | null = null;
    let agree = 0;
    this.guessed = false;
    for (let n = 0; n < this.trials && this.room > 0; n++) {
      const dice = this.try(text, alone, trial(n));
      if (dice === null) continue;
      if (first && !sameDice(first, dice)) return { ...first, varies: true, guessed: this.guessed };
      first ??= dice;
      agree++;
    }
    return { ...(first ?? { shape: writtenShape(alone.written.terms), own: [] }), varies: agree < 2, guessed: this.guessed };
  }

  /** One trial; null when it fails. */
  private try(text: string, { tree, written }: NonNullable<ReadPart['alone']>, random: () => number): Dice | null {
    const settings = { ...this.settings, limits: { ...this.settings.limits, steps: this.room }, random };
    const { read, readCell } = readersOf(settings);
    try {
      const outcome = evaluateFormula(tree, text, settings, read, readCell);
      const { heads } = fallenIn(outcome, outcome.trace as NonNullable<typeof outcome.trace>, written.terms);
      return { shape: shapeOf(heads), own: flat(heads.map(({ term, type }) => (term === null ? [type] : []))) };
    } catch (e) {
      // A `TypeError` here is a trace that is too big to say it.
      if (e instanceof DiceError || e instanceof TypeError) return null;
      throw e;
    } finally {
      this.room -= evalCounts.steps;
    }
  }
}

type Seated = Pick<Arranged, 'seats' | 'turns' | 'varies' | 'own'>;

function seatsOf({ shape, varies, guessed, own }: Known, terms: readonly WrittenTerm[]): Seated {
  const turns: Seat[][][] = terms.map(() => []);
  const seats = shape.filter(({ term }) => term < terms.length).map(({ term, turn }) => {
    const here = (turns[term][turn] ??= []);
    const seat: Seat = { place: placeOf(term, turn, here.length), term: terms[term], die: null, stayed: false };
    here.push(seat);
    return seat;
  });
  return { seats, turns, varies: varies || guessed, own };
}

/** How many dice each term has. */
const sizesOf = (turns: Arranged['turns']): number[] => turns.map((term) => term.reduce((sum, seats) => sum + seats.length, 0));

/**
 * The places of a part whose dice say how many dice it has, as in `repeat(1d4, 2d6)`. The dice that stay say it as they did,
 * so a term that the part had before is rolled as many times as it was, and each time keeps its dice. Safeguard S1
 * (docs/safeguards.md): not when this makes more places than `room`, because the list may be made by hand.
 */
function seatsAgain(known: Known, seated: Seated, old: readonly OldTerm[], terms: readonly WrittenTerm[], room: number): Seated {
  const matched = matchTerms(old, terms, sizesOf(seated.turns));
  const times = matched.map((term, k) => (term ? [...term.turns.keys()].reduce((most, turn) => Math.max(most, turn + 1), 0) : seated.turns[k].length));
  const last = times.reduce((most, count) => Math.max(most, count), 0);
  if (last * terms.length > room || times.reduce((sum, count, k) => sum + count * terms[k].count, 0) > room) return seated;
  const shape: { term: number; turn: number }[] = [];
  for (let turn = 0; turn < last; turn++) times.forEach((count, term) => void (turn < count && shape.push(...Array.from({ length: terms[term].count }, () => ({ term, turn })))));
  return seatsOf({ ...known, shape }, terms);
}

// The dice

/** The dice of a written term, by turn, each with its order there. */
interface OldTerm {
  readonly text: string | undefined;
  readonly type: string;
  readonly turns: Map<number, { die: Loose; order: number }[]>;
  size: number;
}

/** The dice of a part that may take a place: not the ones that are out, and not the ones that only exist while its text is the same. */
function oldTermsOf({ dice, rolled }: ReadPart, part: number, roll: number): OldTerm[] {
  const found = new Map<string, OldTerm & { term: number }>();
  const orders = new Map<string, number>();
  for (const { id, die: type, rolls, symbols, thrownIds, explosions, term, turn, out } of [...dice].sort((a, b) => a.id - b.id)) {
    if (term === null) continue;
    const key = `${term}/${type}`;
    let old = found.get(key);
    if (!old) found.set(key, (old = { term, text: rolled?.terms[term], type, turns: new Map(), size: 0 }));
    const order = orders.get(`${key}/${turn}`) ?? 0;
    orders.set(`${key}/${turn}`, order + 1);
    if (out) continue;
    const made = explosions.map((one): Loose => ({ roll, id: one.id, type, rolls: one.rolls, symbols: undefined, thrownIds: one.thrownIds, part, place: '', explosions: [] }));
    const here = old.turns.get(turn) ?? [];
    old.turns.set(turn, here);
    here.push({ die: { roll, id, type, rolls, symbols, thrownIds, part, place: placeOf(term, turn, order), explosions: made }, order });
    old.size++;
  }
  return [...found.values()].sort((a, b) => a.term - b.term);
}

/** Above this many pairs of terms, the terms are matched by their place only (Safeguard S19, docs/safeguards.md). */
const MAX_PAIRS = 1_000_000;
/** What an equal text is worth: more than any number of dice. */
const SAME_TEXT = 1e7;

/**
 * Which old term each term of the new text is: in the same order, first the ones with an equal text, and then the ones
 * that keep more dice. `null` for a term that is new.
 */
function matchTerms(old: readonly OldTerm[], terms: readonly WrittenTerm[], sizes: readonly number[]): (OldTerm | null)[] {
  const gain = (i: number, k: number): number => (old[i].type === terms[k].type ? (old[i].text === terms[k].text ? SAME_TEXT : 0) + Math.min(old[i].size, sizes[k]) : -1);
  if (old.length * terms.length > MAX_PAIRS) return terms.map((_, k) => (k < old.length && gain(k, k) >= 0 ? old[k] : null));
  const width = terms.length + 1;
  // The best worth of what is left from the old term `i` and the new term `k`.
  const best = new Float64Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let k = terms.length - 1; k >= 0; k--) {
      const worth = gain(i, k);
      best[i * width + k] = Math.max(best[(i + 1) * width + k], best[i * width + k + 1], worth < 0 ? 0 : worth + best[(i + 1) * width + k + 1]);
    }
  }
  const found = terms.map((): OldTerm | null => null);
  for (let i = 0, k = 0; i < old.length && k < terms.length; ) {
    const worth = gain(i, k);
    if (worth >= 0 && best[i * width + k] === worth + best[(i + 1) * width + k + 1]) found[k++] = old[i++];
    else if (best[i * width + k] === best[i * width + k + 1]) k++;
    else i++;
  }
  return found;
}

/** Puts a die in a seat. The explosions it had go with it only when the term explodes; the others are given back. */
function sit(seat: Seat, die: Loose): readonly Loose[] {
  if (seat.term.explodes) {
    seat.die = die;
    return [];
  }
  seat.die = { ...die, explosions: [] };
  return die.explosions;
}

/**
 * The dice of one turn of a term in the seats of the same turn. Each one keeps its order, and moves up only when there is no
 * room: of three dice with the first one out, two seats get the other two. Gives what is left over.
 */
function stay(dice: readonly { die: Loose; order: number }[], seats: readonly Seat[]): Loose[] {
  const left = dice.slice(seats.length).map(({ die }) => die);
  const staying = dice.slice(0, seats.length);
  staying.forEach(({ die, order }, i) => {
    const seat = seats[Math.min(order, seats.length - staying.length + i)];
    seat.stayed = true;
    left.push(...sit(seat, die));
  });
  return left;
}

/** Dice that came back to the queue: a heap, with the oldest one first. */
class Heap {
  readonly dice: Loose[] = [];

  push(die: Loose): void {
    const { dice } = this;
    let at = dice.length;
    while (at > 0) {
      const above = (at - 1) >> 1;
      if (byAge(dice[above], die) <= 0) break;
      dice[at] = dice[above];
      at = above;
    }
    dice[at] = die;
  }

  /** Takes the oldest one out. There has to be one. */
  pop(): Loose {
    const { dice } = this;
    const oldest = dice[0];
    const last = dice.pop() as Loose;
    if (dice.length === 0) return oldest;
    let at = 0;
    for (;;) {
      let below = 2 * at + 1;
      if (below >= dice.length) break;
      if (below + 1 < dice.length && byAge(dice[below + 1], dice[below]) < 0) below++;
      if (byAge(last, dice[below]) <= 0) break;
      dice[at] = dice[below];
      at = below;
    }
    dice[at] = last;
    return oldest;
  }
}

/**
 * The dice that wait for a place, by type, each list in the order they were rolled. The explosions that come back wait
 * beside it, and the oldest die of the two goes first. Safeguard S19 (docs/safeguards.md): to put them in the list, one by
 * one, would move the rest of it each time.
 */
class Queue {
  private readonly lists = new Map<string, { dice: Loose[]; at: number; back: Heap }>();

  constructor(dice: readonly Loose[]) {
    for (const die of [...dice].sort(byAge)) {
      const list = this.lists.get(die.type);
      if (list) list.dice.push(die);
      else this.lists.set(die.type, { dice: [die], at: 0, back: new Heap() });
    }
  }

  /** Fills the empty seats, in order. */
  fill(seats: readonly Seat[]): void {
    for (const seat of seats) {
      const list = seat.die === null ? this.lists.get(seat.term.type) : undefined;
      if (!list) continue;
      const { dice, back } = list;
      const waits = list.at < dice.length;
      if (!waits && back.dice.length === 0) continue;
      const die = waits && (back.dice.length === 0 || byAge(dice[list.at], back.dice[0]) < 0) ? dice[list.at++] : back.pop();
      for (const made of sit(seat, die)) back.push(made);
    }
  }

  /** The ones with no place, in no order. */
  get rest(): Loose[] {
    return flat([...this.lists.values()].map(({ dice, at, back }) => [...dice.slice(at), ...back.dice]));
  }
}

const shown = (state: PreviewDie['state'], { type, rolls, symbols, explosions, thrownIds, part }: Loose): PreviewDie => ({
  state,
  die: type,
  rolls: [...rolls],
  ...(symbols && { symbols: [...symbols] }),
  explosions: explosions.map((made) => ({ id: made.id, rolls: [...made.rolls], thrownIds: [...made.thrownIds] })),
  thrownIds: [...thrownIds],
  from: part,
});

/** A die of a part as it is, for the ones that take no place. */
const asIs = (state: PreviewDie['state'], die: PartDie, part: number): PreviewDie =>
  shown(state, { ...die, roll: 0, type: die.die, symbols: die.symbols, part, place: '', explosions: die.explosions.map((made) => ({ ...made, roll: 0, type: die.die, symbols: undefined, part, place: '', explosions: [] })) });

/** Has every seat of the part the die that it had, with all its explosions? */
function atHome({ read, seats }: Arranged, part: number): boolean {
  const dice = read.dice.filter((die) => die.term !== null);
  return seats.length === dice.length && seats.every(({ die, place }, i) => die !== null && die.part === part && die.place === place && die.explosions.length === dice[i].explosions.length);
}

// Whose each random number is

/** A face that fell in a part. `single`: on a die of one face, which is not thrown. */
interface Fallen {
  readonly type: string;
  readonly face: number;
  readonly single: boolean;
}

/** The faces of the dice of a part, in the two orders in which they are often thrown. */
const ORDERS: readonly ((dice: readonly PartDie[]) => Fallen[])[] = [
  // One die after the other, each with all its throws. An explosion is a die too.
  (dice) => {
    const all = flat(dice.map((die) => [die, ...die.explosions].map(({ id, rolls }) => ({ id, faces: fallen(die, rolls) }))));
    return flat(all.sort((a, b) => a.id - b.id).map(({ faces }) => faces));
  },
  // The first throw of every die of a term, and then the dice that are thrown again, and the explosions.
  (dice) => {
    const all: Fallen[] = [];
    for (let from = 0, to = 0; from < dice.length; from = to) {
      const { die, term, turn } = dice[from];
      while (to < dice.length && dice[to].die === die && dice[to].term === term && dice[to].turn === turn) to++;
      const own = dice.slice(from, to);
      for (const one of own) for (const face of fallen(one, one.rolls.slice(0, 1))) all.push(face);
      for (const one of own) for (const face of fallen(one, one.rolls.slice(1))) all.push(face);
      for (const one of own) for (const { rolls } of one.explosions) for (const face of fallen(one, rolls)) all.push(face);
    }
    return all;
  },
];

const fallen = ({ die, thrownIds }: PartDie, rolls: readonly number[]): Fallen[] => rolls.map((face) => ({ type: die, face, single: thrownIds.length === 0 }));

/**
 * The type of the thrown die that had each random number of a part that did not change. Null in the list is a number that no
 * thrown die had: the row of a table, or a die of one face. The whole list is null when nobody can tell whose each number is.
 *
 * With dice of one type, the order of the dice says nothing. With more types, an order is right only when each number gives
 * the face that it has there. Then no number gives a face to a type that did not show it, even if the dice were thrown in
 * another order (Safeguard S66, docs/safeguards.md).
 */
export function typesOfDraws({ dice, rolled }: ReadPart, notations: readonly Notation[]): readonly (string | null)[] | null {
  const { draws, tables } = rolled as NonNullable<typeof rolled>;
  if (dice.length === 0) return draws.length === tables.length ? draws.map(() => null) : null;
  // The type of a die of symbols is its name, and the roll asks for a die by its faces.
  if (dice.some((die) => die.symbols !== undefined)) return null;
  const thrown = new Map(dice.map(({ die }) => [die, thrownOf(die)]));
  for (const order of ORDERS) {
    const types: (string | null)[] = [];
    let right = true;
    for (const { type, face, single } of order(dice)) {
      // Null only when a person changed the list: then the order is not right.
      const shown = positionsOf(type, face, notations);
      let at = 0;
      for (const one of thrown.get(type) as ReturnType<typeof thrownOf>) {
        const draw = draws[types.length];
        types.push(one === null || single ? null : one.type);
        if (one === null) continue;
        const position = Math.floor(draw * one.sides);
        right &&= one.list ? one.list[position] === face : position + 1 === shown?.[at++];
      }
    }
    // Other numbers are of tables, or of dice of symbols, which are not in the list.
    if (types.length !== draws.length) return null;
    if (right || thrown.size === 1) return types;
  }
  return null;
}

/** Did the part read another saved formula in a name that a part before it read? A name is one thing in a roll, so one of the two changed: the parts come from two results. */
function contradicts({ rolled }: ReadPart, names: ReadonlyMap<string, NameRead>): boolean {
  return (rolled as NonNullable<typeof rolled>).names.some((read) => {
    const before = names.get(read[0]);
    return before !== undefined && compareReads(before, read) === 'other' && (typeof before[1] === 'string' || typeof read[1] === 'string');
  });
}

/**
 * Did two reads of a name find the same thing? A formula is its text and its notation. `maybe`: one of them is of a version before
 * 2.7.0, which did not keep the notation, and the texts are the same.
 */
export function compareReads([, value, notation]: NameRead, [, other, otherNotation]: NameRead): 'same' | 'maybe' | 'other' {
  if (value !== other) return 'other';
  if (notation === otherNotation) return 'same';
  // What had no formula has a null, and no version before 2.7.0 kept it.
  return (notation === undefined && otherNotation !== null) || (otherNotation === undefined && notation !== null) ? 'maybe' : 'other';
}

/** Counts the dice written in the parts that are rolled. Safeguard S1 (docs/safeguards.md): no list is made for dice that the roll cannot have. */
function counter({ limits }: Settings): (part: ReadPart) => void {
  let size = 0;
  return ({ written }) => {
    for (const { count } of written.terms) size += count;
    if (size > limits.dice) throw new DiceError(message('tooManyDice', { max: limits.dice }));
  };
}

/**
 * Decides where every die goes in a list that is joined. Nobody can tell which part asks for a die, only that the parts come
 * in order. So the parts at the start that did not change give their dice again, one after the other, and at the first one
 * that is new or changed this ends: from there on, an old face could go to another part. No die takes another place.
 */
function arrangeJoined({ parts, settings }: ReadParts): Arranged[] {
  const shapes = new Shapes(settings, parts, 1);
  const count = counter(settings);
  const names = new Map<string, NameRead>();
  let start = true;
  return parts.map((read, i): Arranged => {
    // A part that is out of the formula changes nothing for the others.
    const out = read.text === '';
    start &&= out || (unchanged(read, settings) && typesOfDraws(read, settings.notations) !== null && !contradicts(read, names));
    if (start && !out) {
      for (const one of (read.rolled as NonNullable<typeof read.rolled>).names) names.set(one[0], one);
      return { read, whole: true, seats: [], turns: [], varies: false, own: [], joined: true, discarded: [] };
    }
    count(read);
    return { read, whole: false, ...seatsOf(shapes.of(read, false), read.written.terms), joined: true, discarded: read.dice.map((die) => asIs('discarded', die, i)) };
  });
}

/** Decides where every die goes. */
export function arrange(list: ReadParts, mode: Redistribute): Arranged[] {
  if (list.joined) return arrangeJoined(list);
  const { parts, settings } = list;
  const shapes = new Shapes(settings, parts);
  const same = parts.map((part) => unchanged(part, settings));
  const count = counter(settings);
  const rolls = new Map<string | undefined, number>();
  for (const { rolled } of parts) if (!rolls.has(rolled?.rollId)) rolls.set(rolled?.rollId, rolls.size);
  const olds = parts.map((read, i) => oldTermsOf(read, i, rolls.get(read.rolled?.rollId) as number));
  let places = settings.limits.dice;
  const arranged = parts.map((read, i): Arranged => {
    // With `all`, the dice of a part that did not change are given again too, but not when it has something that is only known in the roll.
    if (same[i] && (mode !== 'all' || read.rolled?.block)) return { read, whole: true, seats: [], turns: [], varies: false, own: [], joined: false, discarded: [] };
    count(read);
    const { terms } = read.written;
    const known = shapes.of(read, same[i]);
    let seated = seatsOf(known, terms);
    if (known.varies && !same[i]) {
      seated = seatsAgain(known, seated, olds[i], terms, places);
      places -= Math.min(places, seated.seats.length);
    }
    return { read, whole: false, ...seated, joined: false, discarded: [] };
  });

  const loose = arranged.map(({ read, whole, turns }, part): Loose[] => {
    if (whole) return [];
    const old = olds[part];
    const left: Loose[] = [];
    const matched = mode === 'all' ? [] : matchTerms(old, read.written.terms, sizesOf(turns));
    for (const term of old) {
      const k = matched.indexOf(term);
      for (const [turn, dice] of term.turns) left.push(...stay(dice, turns[k]?.[turn] ?? []));
    }
    return left;
  });

  let rest = flat(loose);
  if (mode === 'samePart') {
    rest = flat(
      arranged.map(({ seats }, i) => {
        const queue = new Queue(loose[i]);
        queue.fill(seats);
        return queue.rest;
      }),
    );
  } else if (mode !== 'none') {
    const queue = new Queue(rest);
    queue.fill(flat(arranged.map(({ seats }) => seats)));
    rest = queue.rest;
  }

  for (const die of rest.sort(byAge)) arranged[die.part].discarded.push(shown('discarded', die));
  arranged.forEach((part, i) => {
    if (part.whole) return;
    if (same[i] && atHome(part, i)) part.whole = true;
    else for (const die of part.read.dice) if (die.out || die.term === null) part.discarded.push(asIs('discarded', die, i));
  });
  return arranged;
}

/** A die that has to be thrown. */
const missing = (type: string): PreviewDie => ({ state: 'new', die: type, rolls: [], explosions: [], thrownIds: [], from: null });

/** What `preview` shows. */
export function previewOf(arranged: readonly Arranged[]): PartPreview[] {
  return arranged.map(({ read, whole, seats, varies, own, joined, discarded }, i): PartPreview => {
    const { op, text, dice, rolled, written } = read;
    if (whole) return { op, text, dice: dice.map((die) => asIs('kept', die, i)), unknown: joined };
    const placed = seats.map(({ die, place, term, stayed }): PreviewDie => {
      if (die === null) return missing(term.type);
      return shown(stayed || (die.part === i && die.place === place) ? 'kept' : 'moved', die);
    });
    const numbers = new Map(rolled?.names.map(([name, value]) => [name, value]));
    const unknown = joined || varies || written.calculated || written.names.some((name) => typeof numbers.get(name) !== 'number');
    return { op, text, dice: [...placed, ...(unknown ? [] : own.map(missing)), ...discarded], unknown };
  });
}
