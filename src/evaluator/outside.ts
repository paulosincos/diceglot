/**
 * The dice that come from outside (`DiceConfig.rollDice`). The evaluator asks for them here, in groups:
 *
 * 1. `withPlan`: before an expression is rolled, the first throws of every term that is sure to roll are asked for together;
 * 2. `Supply.follow`: then the explosions and the rerolls of one term, a round at a time;
 * 3. `Supply.next`: what depends on another die is asked for alone, when its turn comes.
 *
 * A face from outside becomes the random number that gives it, and takes the place a draw has in `draws`. So the rest of
 * the evaluator does not know where a face came from, and a replay of `draws` gives the same roll.
 *
 * The roll runs again from the start each time dice come. The first throws and the explosions of a term are kept between
 * the attempts (`recall`), so a term with a thousand explosions is not gone over a thousand times.
 *
 * The dice have the numbers that every thrown die has (`thrown.ts`), and only faces come from outside.
 *
 * Without `rollDice`, `run.outside` is null and nothing here does any work.
 */
import { diceIn } from '../ast.ts';
import type { DiceNode, FormulaNode, Rules, Symbols } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { message } from '../messages.ts';
import { NOT_LOADED } from '../types.ts';
import type { DieRequest } from '../types.ts';
import { keepHostError, outOfSteps, stopForLoad } from './host.ts';
import { addId, firstId, headId, newThrown, nextThrown } from './thrown.ts';
import type { Read } from './trace.ts';
import type { Die, Run, Scope } from './types.ts';

type SymbolsNode = Extract<FormulaNode, { type: 'symbols' }>;
type Reason = DieRequest['reason'];

/**
 * A die to ask for: the request. Its `thrownId` is null when it is a new die, which gets its number when it is asked for.
 * `term` is where the die is written in its tree (the node, or one kind of dice of symbols); null for a die of a function.
 */
type Want = Omit<DieRequest, 'thrownId'> & { thrownId: number | null; term: object | null };

/** What came for a die: its `thrownId`, null when it was not asked for, and the random number of its face, null when the engine draws it. */
interface Throw {
  readonly thrownId: number | null;
  readonly number: number | null;
}

/** A die that was not asked for. */
const NOT_ASKED: Throw = /* @__PURE__ */ Object.freeze({ thrownId: null, number: null });

/** A piece of work that the attempts of a call share. */
export interface Work {
  /** What an attempt before this one left, null when none did. */
  state: unknown;
  /** The number of the next thrown die after what is in `state`. */
  nextThrown: number;
}

/** Where the dice from outside come from, for every attempt of a call. */
export interface Outside {
  /** The limit of steps of the whole roll. An attempt may have less left (Safeguard S34, docs/safeguards.md), and it still asks for the same groups. */
  readonly steps: number;
  /**
   * Gives the random number of the face of each die of a group, null for one that the engine draws; or the marker when
   * they are not here yet: then the roll stops, and runs again when they are. `terms` says where each die is written.
   */
  readonly ask: (dice: readonly DieRequest[], terms: readonly (object | null)[]) => readonly (number | null)[] | typeof NOT_LOADED;
  /** The roll is going to work out `node`; `nextDie` is the `id` that the next die gets. */
  enter(node: FormulaNode, nextDie: number): void;
  /** The next random number of the source is for the thrown die `thrownId`; null for what was not asked for. Every draw says it. */
  takes(thrownId: number | null): void;
  /** The roll read a name (its number, its formula, or that it has none) or the cell of a table. */
  saw(kind: 'name' | 'table', read: Read): void;
  /** The roll is going to pick a row of a table. */
  picks(target: string): void;
  /** What was being rolled failed, and a function may catch the error: the thrown dice from `first` up to `end` that took no number never will. */
  failed(first: number, end: number): void;
  /**
   * The next piece of work of this attempt. When it has a state, the groups and the random numbers it took are skipped:
   * the attempt goes on from there. `key` says what the work is; it is the same in every attempt.
   */
  recall(key: readonly unknown[]): Work;
  /** Keeps the state of a piece of work, with what the attempt took for it until now. */
  save(work: Work, state: unknown): void;
}

/** The first throws that were asked for ahead, by the term they belong to: one number for each draw of the term. */
export type Plan = ReadonlyMap<FormulaNode, readonly Throw[]>;

/** Is the roll going to fail whatever comes? What it does from here on is thrown away. */
const failing = (run: Run): boolean => run.hostError !== null || run.notLoaded !== null;

/**
 * The next piece of work that the attempts share, so an attempt does not do again what the one before did. Null in a roll
 * that is going to fail: it may do what no other attempt does.
 */
function recall(run: Run, key: readonly unknown[]): Work | null {
  if (run.outside === null || failing(run)) return null;
  try {
    const work = run.outside.recall(key);
    // The dice of what is not done again keep their numbers.
    if (work.state !== null) run.nextThrown = work.nextThrown;
    return work;
  } catch (e) {
    keepHostError(run, e);
    throw e;
  }
}

function save(run: Run, work: Work | null, state: unknown): void {
  if (!work) return;
  work.nextThrown = run.nextThrown;
  run.outside?.save(work, state);
}

/** Asks for a group. A roll that is going to fail whatever comes (an error of the program, a table that is not there) asks for no more dice. */
function ask(run: Run, wants: readonly Want[]): readonly Throw[] {
  if (run.outside === null || failing(run)) return wants.map(() => NOT_ASKED);
  const dice = wants.map(({ thrownId, from, reason, sides, min, max, faces }): DieRequest => ({ thrownId: thrownId ?? newThrown(run), from, reason, sides, min, max, faces }));
  let numbers: ReturnType<Outside['ask']>;
  try {
    numbers = run.outside.ask(dice, wants.map((want) => want.term));
  } catch (e) {
    keepHostError(run, e);
    throw e;
  }
  if (numbers === NOT_LOADED) throw stopForLoad(run, 'A die from outside');
  const came = numbers;
  return dice.map(({ thrownId }, i) => ({ thrownId, number: came[i] }));
}

/** The random number of a draw: the one of the face that came, or a new one of the source. */
function numberFor(run: Run, { thrownId, number }: Throw): number {
  if (number !== null) return run.record(number);
  run.outside?.takes(thrownId);
  return run.random();
}

/** A random number of the source that is for no thrown die: a die of one face, or the row of a table. */
export function drawOther(run: Run): number {
  run.outside?.takes(null);
  return run.random();
}

/** How many draws still fit in the limits, or in `steps` steps. */
const roomOf = (run: Run, steps = run.limits.steps): number => Math.min(run.limits.dice - run.rolled, steps - run.steps);

/**
 * Stops the roll at the limit that a term is sure to go over (Safeguard S1 and Safeguard S19, docs/safeguards.md): the
 * failure is the one that drawing the dice one by one gives, and nobody throws dice for nothing.
 */
function exhaust(run: Run): never {
  const draws = Math.max(roomOf(run), 0) + 1;
  run.rolled += draws;
  if (run.rolled > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
  run.steps += draws;
  throw outOfSteps(run);
}

// The first throws

/** The die of a term, or null when it has a single face: there is nothing to throw, and the engine draws it. */
function wantOf(term: DiceNode, min: number, max: number): Want | null {
  const { faces } = term;
  const list = faces.type === 'list' ? Object.freeze([...faces.values]) : null;
  const sides = list ? list.length : max - min + 1;
  return sides < 2 ? null : { thrownId: null, from: null, reason: 'throw', sides, min, max, faces: list, term };
}

const simple = (sides: number, term: object | null): Want => ({ thrownId: null, from: null, reason: 'throw', sides, min: 1, max: sides, faces: null, term });

const listed = (faces: readonly number[], term: object | null): Want => ({ ...simple(faces.length, term), min: Math.min(...faces), max: Math.max(...faces), faces });

/** What a term throws first, as the dice of one repetition and how many times they repeat. */
interface First {
  dice: readonly (Want | null)[];
  times: number;
}

function firstOf(node: DiceNode, quantity: number, min: number, max: number): First {
  const { faces } = node;
  // One die for each digit that is not 0.
  if (faces.type === 'digits') return { dice: faces.digits.filter((d) => d > 0).map((d) => (d < 2 ? null : simple(d, node))), times: quantity };
  if (faces.type === 'stunt') return { dice: [simple(6, node)], times: 3 };
  return { dice: [wantOf(node, min, max)], times: quantity };
}

function symbolsOf(node: SymbolsNode, rules: Rules): First[] {
  const { dice } = rules.symbols as Symbols;
  return node.dice.map((die) => {
    const faces = Object.freeze(dice[die.name].map((face) => Object.freeze([...face])));
    return { dice: [{ ...simple(faces.length, die), faces }], times: die.count };
  });
}

/** What the term at `node` throws first when its count and its faces are written as numbers; null when they are calculated. */
function written(node: DiceNode | SymbolsNode, rules: Rules): First[] | null {
  if (node.type === 'symbols') return symbolsOf(node, rules);
  const { count, faces } = node;
  if ((count !== null && count.type !== 'number') || faces.type === 'expr') return null;
  const [min, max] = faces.type === 'range' ? [faces.min, faces.max] : faces.type === 'list' ? [Math.min(...faces.values), Math.max(...faces.values)] : [1, 6];
  return [firstOf(node, diceIn(node, count === null ? 1 : count.value).quantity, min, max)];
}

const drawsOf = (firsts: readonly First[]): number => firsts.reduce((sum, { dice, times }) => sum + dice.length * times, 0);

/** A term, and what it throws first. */
interface Term {
  node: FormulaNode;
  firsts: readonly First[];
}

/** Asks for the first throws of some terms together. */
function askFirst(run: Run, terms: readonly Term[]): Plan {
  const key: unknown[] = ['first'];
  for (const { firsts } of terms) {
    for (const { dice, times } of firsts) {
      key.push(times);
      for (const want of dice) key.push(want?.sides, want?.min, want?.max);
    }
  }
  const work = recall(run, key);
  let thrown = work?.state as readonly (readonly Throw[])[] | null | undefined;
  if (!thrown) {
    thrown = throwFirst(run, terms);
    save(run, work, thrown);
  }
  const throws = thrown;
  return new Map(terms.map(({ node }, i) => [node, throws[i]]));
}

/** The first throws of each term, in one group. */
function throwFirst(run: Run, terms: readonly Term[]): (readonly Throw[])[] {
  const wants: Want[] = [];
  const places = terms.map(({ firsts }) => {
    const first = wants.length;
    // For each draw, whether it is one of the dice asked for.
    const asked: boolean[] = [];
    for (const { dice, times } of firsts) {
      // Safeguard S1 (docs/safeguards.md): `d00%` throws nothing, so the limit of dice has not bounded its `times` yet.
      if (dice.length === 0) continue;
      for (let k = 0; k < times; k++) {
        for (const want of dice) {
          asked.push(want !== null);
          if (want) wants.push(want);
        }
      }
    }
    return { first, asked };
  });
  const thrown = wants.length > 0 ? ask(run, wants) : [];
  return places.map(({ first, asked }) => {
    let at = first;
    return asked.map((yes) => (yes ? thrown[at++] : NOT_ASKED));
  });
}

/**
 * The first throws of everything in `root` that is sure to roll: the operands, what is in parentheses, in a group and in
 * an inline roll. The rest (a calculated count, a target, a name, the argument of a function) has a plan of its own when
 * its turn comes. The terms are taken in the order they are rolled, up to the first one that does not fit in the limits.
 * Safeguard S22 (docs/safeguards.md): a list of what is left, so a long chain cannot overflow the stack.
 */
function planOf(root: FormulaNode, { run, rules }: Scope): Plan {
  const terms: Term[] = [];
  // An attempt with few steps left takes the same terms as the ones before it, so it asks for the same group.
  let room = roomOf(run, run.outside?.steps);
  let taken = 0;
  const todo: FormulaNode[] = [root];
  for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
    if (node.type === 'binary') todo.push(node.right, node.left);
    else if (node.type === 'paren' || node.type === 'sign' || node.type === 'inline') todo.push(node.expr);
    else if (node.type === 'group') for (let i = node.args.length - 1; i >= 0; i--) todo.push(node.args[i].expr);
    else if (node.type === 'dice' || node.type === 'symbols') {
      const firsts = written(node, rules);
      if (!firsts) continue;
      const draws = drawsOf(firsts);
      room -= draws;
      // The roll fails here, so nothing after it is thrown.
      if (room < 0) break;
      taken += draws;
      terms.push({ node, firsts });
    }
  }
  // These throws fit in the roll, and not in what the attempts before left of its steps.
  if (taken > roomOf(run)) exhaust(run);
  return askFirst(run, terms);
}

/** The scope in which the expression `node` is rolled: with dice from outside, its first throws are asked for now. */
export function withPlan(scope: Scope, node: FormulaNode): Scope {
  return scope.run.outside === null || node.type === 'number' ? scope : { ...scope, plan: planOf(node, scope) };
}

/** The first throws of one term: the ones of the plan, or asked for now. */
function firstThrows(scope: Scope, node: FormulaNode, firsts: () => First[]): readonly Throw[] {
  const { run, plan } = scope;
  const planned = plan?.get(node);
  if (planned) return planned;
  const term = { node, firsts: firsts() };
  if (drawsOf(term.firsts) > roomOf(run)) exhaust(run);
  return askFirst(run, [term]).get(node) as readonly Throw[];
}

/** The dice that are thrown once, one after the other. */
interface Throws {
  /** The random number of the next one, which has `sides` faces. */
  readonly next: (sides: number) => number;
  /** The `thrownId` of the one that `next` gave last. */
  readonly thrownId: () => number | null;
}

/**
 * The random numbers of the dice that are thrown once, dice of symbols and the digits of `d66%`, in order; without dice
 * from outside, the ones of the source. `quantity` is how many times the digits repeat.
 */
export function throwsOf(scope: Scope, node: SymbolsNode | DiceNode, quantity = 0): Throws {
  const { run } = scope;
  if (run.outside === null) {
    let last: number | null = null;
    const next = (sides: number): number => {
      last = nextThrown(run, sides);
      return run.random();
    };
    return { next, thrownId: () => last };
  }
  const throws = firstThrows(scope, node, () => (node.type === 'symbols' ? symbolsOf(node, scope.rules) : [firstOf(node, quantity, 1, 1)]));
  let at = 0;
  return { next: () => numberFor(run, throws[at++]), thrownId: () => throws[at - 1].thrownId };
}

/** The random numbers of dice a function rolls by itself, and their `thrownId`: how many faces each one has, or the numbers on them. */
export function functionDice(run: Run, dice: readonly (number | readonly number[])[]): { number: number; thrownId: number | null }[] {
  const sidesOf = (faces: number | readonly number[]): number => (typeof faces === 'number' ? faces : faces.length);
  if (run.outside === null) return dice.map((faces) => ({ number: run.random(), thrownId: nextThrown(run, sidesOf(faces)) }));
  // There is nothing to throw in a die of one face.
  const thrown = dice.filter((faces) => sidesOf(faces) > 1);
  const came = thrown.length > 0 ? ask(run, thrown.map((faces) => (typeof faces === 'number' ? simple(faces, null) : listed(faces, null)))) : [];
  let at = 0;
  return dice.map((faces) => {
    const one = sidesOf(faces) > 1 ? came[at++] : NOT_ASKED;
    return { number: numberFor(run, one), thrownId: one.thrownId };
  });
}

// The dice of a term

/** What a face asks for next: one more throw of its die, or nothing. */
export type Next = Exclude<Reason, 'throw'> | null;

/** What to ask for when a die explodes or is thrown again. `thrownId` is the die that a reroll throws, and `head` the die of the formula it comes from. */
function again(shape: Want, reason: Reason, thrownId: number | null, head: number | null): Want {
  return reason === 'reroll' ? { ...shape, thrownId, from: thrownId === head ? null : head, reason } : { ...shape, thrownId: null, from: head, reason };
}

/** A die that may be thrown many times before it is done. */
export interface Chain {
  /** The die that a reroll throws again: the last one that exploded into the chain, or the first when `merge`. */
  thrownId: number | null;
  /** The die of the formula it comes from. */
  readonly head: number | null;
  /** Do the explosions go into the value of the first die? Then a reroll takes them away and throws that die. */
  readonly merge: boolean;
  /** The number that came for its next face, null when the engine has to draw it. Not read while `want` is set. */
  given: number | null;
  /** The `thrownId` of the face in `given`; the one of the first throw when it is not set. */
  last?: number | null;
  /** What it has to be thrown for before it goes on. */
  want: Next;
  /** What a face that came asks for. */
  readonly after: (face: number) => Next;
}

/** How far the chains of a term went. The chains are named by their place. */
interface Progress {
  readonly chains: readonly Chain[];
  /** The faces of each chain, in order. */
  readonly got: Throw[][];
  /** How many faces there are in `got`. */
  count: number;
  /** The chains that wait for a die from outside, in order. */
  asking: number[];
  /** The chains whose next face the engine draws, when every chain before them is done; the last one is the first to go. */
  blocked: number[];
}

/**
 * Goes on with the chains at `places`, in order, until each one is done or waits. A chain that the engine draws waits
 * until every chain before it is done: the source gives its numbers in the order of a roll with no dice from outside
 * (Safeguard S10, docs/safeguards.md). The chains after it whose face came go on.
 */
function advance(run: Run, progress: Progress, places: readonly number[], faceOf: (number: number) => number): void {
  const { chains, got, blocked } = progress;
  const asking: number[] = [];
  const late: number[] = [];
  let next = 0;
  // Is a chain before this one still waiting? Then no blocked chain can go, and nobody has to look at them.
  let waiting = false;
  for (;;) {
    const free = !waiting && blocked.length > 0 && (next >= places.length || blocked[blocked.length - 1] < places[next]);
    if (!free && next >= places.length) break;
    const i = free ? (blocked.pop() as number) : places[next++];
    const chain = chains[i];
    if (chain.want === null) {
      if (chain.given === null && waiting) {
        late.push(i);
        continue;
      }
      const thrownId = chain.last === undefined ? chain.thrownId : chain.last;
      if (chain.given === null) run.outside?.takes(thrownId);
      const number = chain.given ?? run.source();
      got[i].push({ thrownId, number });
      progress.count++;
      chain.want = chain.after(faceOf(number));
      if (chain.want === null) continue;
    }
    waiting = true;
    asking.push(i);
  }
  progress.asking = asking;
  if (late.length > 0) progress.blocked = [...blocked, ...late].sort((a, b) => b - a);
}

/** The random numbers of a term whose dice come from outside, in the order the term draws them. */
export class Supply {
  private readonly run: Run;
  private readonly want: Want;
  private ready: readonly Throw[];
  private at = 0;
  /** The `thrownId` of the face that `next` gave last. */
  thrownId: number | null = null;

  constructor(run: Run, want: Want, throws: readonly Throw[]) {
    this.run = run;
    this.want = want;
    this.ready = throws;
  }

  /** The first throws that came, one for each die of the term. */
  get firsts(): readonly Throw[] {
    return this.ready;
  }

  /** Says that the face `next` gave last is a face of `die`. After a reroll, nothing thrown for it before counts. */
  give(die: Die, reason: Reason): void {
    if (reason === 'reroll' && die.thrownIds) die.thrownIds.length = 0;
    addId(die, this.thrownId);
  }

  /** The next random number of the term: one that is here already, or a die asked for alone. */
  next(die: Die | null, reason: Reason): number {
    const { run } = this;
    const one = this.at < this.ready.length ? this.ready[this.at++] : ask(run, [again(this.want, reason, die && firstId(die), die && headId(die))])[0];
    this.thrownId = one.thrownId;
    return numberFor(run, one);
  }

  /**
   * Throws the dice of the chains until none asks for more, a round at a time: every die that is known to need one more
   * throw is in the same group. Then the numbers are ready for `next`, one die after the other.
   *
   * With a `key`, which says what the chains depend on, an attempt goes on from where the one before stopped, and
   * `chainsOf` is not called again.
   */
  follow(key: readonly unknown[] | null, chainsOf: () => readonly Chain[], faceOf: (number: number) => number): void {
    const { run } = this;
    const work = key && recall(run, ['follow', ...key]);
    let progress = work?.state as Progress | null | undefined;
    if (!progress) {
      const chains = chainsOf();
      progress = { chains, got: chains.map(() => []), count: 0, asking: [], blocked: [] };
      advance(run, progress, chains.map((_, i) => i), faceOf);
      save(run, work, progress);
    }
    const { chains, got } = progress;
    while (progress.asking.length > 0) {
      const { asking } = progress;
      if (progress.count + asking.length > roomOf(run)) exhaust(run);
      const throws = ask(run, asking.map((i) => again(this.want, chains[i].want as Reason, chains[i].thrownId, chains[i].head)));
      asking.forEach((i, k) => {
        const chain = chains[i];
        const { thrownId, number } = throws[k];
        if (chain.want === 'explosion' && !chain.merge) chain.thrownId = thrownId;
        chain.last = thrownId;
        chain.given = number;
        chain.want = null;
      });
      advance(run, progress, asking, faceOf);
      save(run, work, progress);
    }
    const ready: Throw[] = [];
    for (const throws of got) for (const one of throws) ready.push(one);
    this.ready = ready;
    this.at = 0;
  }

  /** The roll fails: the dice of the term never stop. */
  exhaust(): never {
    return exhaust(this.run);
  }
}

/** The supply of a term of ordinary dice or of `dS`; null when the engine draws them all. The digits of `d66%` have `throwsOf`. */
export function supplyOf(scope: Scope, node: DiceNode, quantity: number, min: number, max: number): Supply | null {
  const { run } = scope;
  if (run.outside === null || node.faces.type === 'digits') return null;
  const [want] = firstOf(node, quantity, min, max).dice;
  return want ? new Supply(run, want, firstThrows(scope, node, () => [firstOf(node, quantity, min, max)])) : null;
}
