/**
 * Where each die of a list of parts goes (decision D61). `preview` shows it and the roll follows it, so the two never
 * differ. Nothing here rolls a die of the result.
 *
 * 1. A part that did not change is whole: it will give the same again, whatever it has inside.
 * 2. In a part that changed, each die that still fits stays in its place.
 * 3. The dice that lost their place take the free places that `redistribute` lets them take, in the order they were rolled.
 *
 * Safeguard S66 (docs/safeguards.md): a die only takes a place of its own type, and only one.
 */
import { DiceError } from '../errors.ts';
import { evalCounts, evaluateFormula } from '../evaluator/index.ts';
import { message } from '../messages.ts';
import { readersOf } from '../readers.ts';
import type { PartDie, PartPreview, PreviewDie, Redistribute, Settings } from '../types.ts';
import { facesOf, fallenIn } from './edit.ts';
import type { ReadPart, ReadParts } from './read.ts';
import { flat } from './terms.ts';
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
  /** Do its own dice say how many dice it has? */
  readonly varies: boolean;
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

/** What is known of the dice of a part before it is rolled. */
interface Known {
  readonly shape: Shape;
  /** Do the dice themselves say how many there are, as in `repeat(1d4, 2d6)`? Then the shape is only one of the ones it may have. */
  readonly varies: boolean;
}

/** How many times a part with functions is tried: one roll may fail, as when it divides by the successes of a throw. */
const TRIALS = 8;

/** Numbers for a roll that only shows how many times a function rolls its arguments: always the same ones for a trial. */
function trial(number: number): () => number {
  let state = 1 + number * 1000003;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** Says how many dice each part has. The trials of all the parts together have the steps of one roll (Safeguard S19, docs/safeguards.md). */
class Shapes {
  private readonly settings: Settings;
  private readonly known = new Map<string, Known>();
  private room: number;

  constructor(settings: Settings, parts: readonly ReadPart[]) {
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
      resolve: (name) => names.get(name) ?? 1,
      table: () => ({ pick: (random) => (random(), { text: '1' }) }),
    };
  }

  of(part: ReadPart, same: boolean): Known {
    const { alone, written, text } = part;
    let known: Known | undefined = { shape: writtenShape(written.terms), varies: false };
    if (alone !== null && written.calls) {
      known = this.known.get(text);
      if (!known) this.known.set(text, (known = this.tried(text, alone)));
    }
    return same ? { ...known, shape: shapeOf(part.dice) } : known;
  }

  /** Rolls the part alone, to see how many times each function rolls its arguments: until two rolls give it. When none does, each term counts once. */
  private tried(text: string, alone: NonNullable<ReadPart['alone']>): Known {
    let first: Shape | null = null;
    for (let n = 0; n < TRIALS && this.room > 0; n++) {
      const shape = this.try(text, alone, trial(n));
      if (first && shape) return { shape: first, varies: first.length !== shape.length || first.some(({ term, turn }, i) => term !== shape[i].term || turn !== shape[i].turn) };
      first ??= shape;
    }
    return { shape: first ?? writtenShape(alone.written.terms), varies: true };
  }

  /** One trial; null when it fails. */
  private try(text: string, { tree, written }: NonNullable<ReadPart['alone']>, random: () => number): Shape | null {
    const settings = { ...this.settings, limits: { ...this.settings.limits, steps: this.room }, random };
    const { read, readCell } = readersOf(settings);
    try {
      const outcome = evaluateFormula(tree, text, settings, read, readCell);
      const { heads } = fallenIn(outcome, outcome.trace as NonNullable<typeof outcome.trace>, written.terms);
      return shapeOf(heads);
    } catch (e) {
      // A `TypeError` here is a trace that is too big to say it.
      if (e instanceof DiceError || e instanceof TypeError) return null;
      throw e;
    } finally {
      this.room -= evalCounts.steps;
    }
  }
}

function seatsOf({ shape, varies }: Known, terms: readonly WrittenTerm[]): Pick<Arranged, 'seats' | 'turns' | 'varies'> {
  const turns: Seat[][][] = terms.map(() => []);
  const seats = shape.filter(({ term }) => term < terms.length).map(({ term, turn }) => {
    const here = (turns[term][turn] ??= []);
    const seat: Seat = { place: placeOf(term, turn, here.length), term: terms[term], die: null, stayed: false };
    here.push(seat);
    return seat;
  });
  return { seats, turns, varies };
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

/** The dice that wait for a place, by type, each list in the order they were rolled. */
class Queue {
  private readonly lists = new Map<string, { dice: Loose[]; at: number }>();

  constructor(dice: readonly Loose[]) {
    for (const die of [...dice].sort(byAge)) {
      const list = this.lists.get(die.type);
      if (list) list.dice.push(die);
      else this.lists.set(die.type, { dice: [die], at: 0 });
    }
  }

  /** Fills the empty seats, in order. */
  fill(seats: readonly Seat[]): void {
    for (const seat of seats) {
      const list = seat.die === null ? this.lists.get(seat.term.type) : undefined;
      if (!list || list.at >= list.dice.length) continue;
      for (const die of sit(seat, list.dice[list.at++])) {
        // Back in the queue, in the order of the roll.
        let to = list.at;
        while (to < list.dice.length && byAge(list.dice[to], die) < 0) to++;
        list.dice.splice(to, 0, die);
      }
    }
  }

  get rest(): Loose[] {
    return flat([...this.lists.values()].map(({ dice, at }) => dice.slice(at)));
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

/** Decides where every die goes. */
export function arrange({ parts, settings }: ReadParts, mode: Redistribute): Arranged[] {
  const { limits } = settings;
  const shapes = new Shapes(settings, parts);
  const same = parts.map((part) => unchanged(part, settings));
  let size = 0;
  const arranged = parts.map((read, i): Arranged => {
    // With `all`, the dice of a part that did not change are given again too, but not when it has something that is only known in the roll.
    if (same[i] && (mode !== 'all' || read.rolled?.block)) return { read, whole: true, seats: [], turns: [], varies: false, discarded: [] };
    // Safeguard S1 (docs/safeguards.md): no list is made for dice that the roll cannot have.
    for (const { count } of read.written.terms) size += count;
    if (size > limits.dice) throw new DiceError(message('tooManyDice', { max: limits.dice }));
    return { read, whole: false, ...seatsOf(shapes.of(read, same[i]), read.written.terms), discarded: [] };
  });

  const rolls = new Map<string | undefined, number>();
  for (const { rolled } of parts) if (!rolls.has(rolled?.rollId)) rolls.set(rolled?.rollId, rolls.size);
  const loose = arranged.map(({ read, whole, turns }, part): Loose[] => {
    if (whole) return [];
    const old = oldTermsOf(read, part, rolls.get(read.rolled?.rollId) as number);
    const left: Loose[] = [];
    const matched = mode === 'all' ? [] : matchTerms(old, read.written.terms, turns.map((term) => term.reduce((sum, seats) => sum + seats.length, 0)));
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

/** What `preview` shows. */
export function previewOf(arranged: readonly Arranged[]): PartPreview[] {
  return arranged.map(({ read, whole, seats, varies, discarded }, i): PartPreview => {
    const { op, text, dice, rolled, written } = read;
    if (whole) return { op, text, dice: dice.map((die) => asIs('kept', die, i)), unknown: false };
    const placed = seats.map(({ die, place, term, stayed }): PreviewDie => {
      if (die === null) return { state: 'new', die: term.type, rolls: [], explosions: [], thrownIds: [], from: null };
      return shown(stayed || (die.part === i && die.place === place) ? 'kept' : 'moved', die);
    });
    const numbers = new Map(rolled?.names ?? []);
    return { op, text, dice: [...placed, ...discarded], unknown: varies || written.calculated || written.names.some((name) => typeof numbers.get(name) !== 'number') };
  });
}
