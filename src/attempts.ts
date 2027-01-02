/**
 * Rolls a formula in attempts, for what the evaluator cannot wait for: a name or a table that arrives late
 * (`rollAsync`), and dice from outside (`rollDice`, in `roll` too). The evaluator stays synchronous. Each attempt is the
 * whole roll, with the same random numbers and the same dice as the one before, and it stops where something is not here
 * yet. Whoever runs the attempts gets it, and runs the next one. Nothing a stopped attempt did is kept.
 */
import type { Formula } from './ast.ts';
import { DiceError } from './errors.ts';
import { evalCounts, evaluateFormula, sourceOf } from './evaluator/index.ts';
import type { Outside, Work } from './evaluator/index.ts';
import { fromProgram, isFromProgram, NO_CONTEXT, show } from './evaluator/host.ts';
import type { Read } from './evaluator/trace.ts';
import { message } from './messages.ts';
import type { FormulaNode } from './ast.ts';
import type { Known } from './parts/known.ts';
import { readersOf } from './readers.ts';
import { isThenable, NOT_LOADED } from './types.ts';
import type { DieRequest, LoadContext, Outcome, Settings } from './types.ts';

/** The sum of the steps of every attempt of a call is at most this many times `limits.steps` (Safeguard S34, docs/safeguards.md). */
const STEPS_FACTOR = 4;

/**
 * What the last calls did, for the tests (`index.ts` does not export it): how many attempts, and the steps of each one.
 * A test sets it to zero before the case. The steps are kept only when a test sets `record`: in a program that stays up,
 * the list would grow for ever.
 */
export const asyncCounts = { attempts: 0, record: false, steps: [] as number[] };

/** One run of the roll. */
export class Attempt {
  /** The roll met something that is not here yet. */
  stopped = false;
  /** The dice it stopped for, if it was for dice. */
  dice: readonly DieRequest[] | null = null;
}

/** The source of an attempt: it gives the numbers of the attempts before, one by one, and reads the source of the program only for the new ones (Safeguard S35, docs/safeguards.md). */
class Replay {
  /** Every number the source of the program gave, as it came (a bad one too: the evaluator checks it, as in a roll that is not asynchronous). */
  private readonly values: number[] = [];
  /** What the source threw, by place: it is not asked again. */
  private readonly thrown = new Map<number, unknown>();
  private at = 0;
  private attempt: Attempt = new Attempt();
  private readonly source: () => number;

  constructor(source: () => number) {
    this.source = source;
  }

  begin(attempt: Attempt): void {
    this.at = 0;
    this.attempt = attempt;
  }

  /** How many numbers this attempt took. */
  get taken(): number {
    return this.at;
  }

  /** Goes over numbers that an attempt before this one took, for work that it does not do again. */
  skip(count: number): void {
    this.at += count;
  }

  /** Not `random.sequence`: it checks the numbers when it is made, and a bad one that a modifier with a `try` swallowed would stop the repetition. */
  readonly next = (): number => {
    // After the marker the source of the program is not read: its numbers would go ahead of a roll that is not asynchronous.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (this.attempt.stopped) throw NOT_LOADED;
    const place = this.at++;
    if (place < this.values.length) {
      if (this.thrown.size > 0 && this.thrown.has(place)) throw this.thrown.get(place);
      return this.values[place];
    }
    try {
      const value = this.source();
      this.values.push(value);
      return value;
    } catch (error) {
      // The attempt stopped here to ask for a die: the source gave nothing.
      if (this.attempt.stopped) throw error;
      this.values.push(Number.NaN);
      this.thrown.set(place, error);
      throw error;
    }
  };
}

/** The largest number a random source can give. */
const LAST = 1 - 2 ** -53;

/** The number in the middle of the ones that give the face at `position` (from 1) of a die with `sides` faces, so the evaluator, and a replay of `draws`, read the same face. */
export const numberOfFace = (position: number, sides: number): number => Math.min((position - 0.5) / sides, LAST);

const sameDie = (a: DieRequest, b: DieRequest): boolean => a.sides === b.sides && a.min === b.min && a.max === b.max && a.thrownId === b.thrownId && a.from === b.from && a.reason === b.reason;

/** A piece of work that the attempts share: where it starts in an attempt, and what it takes. */
interface SharedWork extends Work {
  readonly key: readonly unknown[];
  readonly group: number;
  readonly number: number;
  groups: number;
  numbers: number;
}

/**
 * The dice of one call that the engine does not draw: every group that was asked for, with what came. An attempt gets the
 * groups again in the same order (Safeguard S65, docs/safeguards.md). The dice of a list of parts (`known`) are given at
 * once, and only the ones that are missing are asked for, with `rollDice` when there is one.
 */
class Table implements Outside {
  readonly steps: number;
  private readonly replay: Replay;
  private readonly works: SharedWork[] = [];
  private worksAt = 0;
  private readonly groups: { wants: readonly DieRequest[]; numbers: (number | null)[] }[] = [];
  private at = 0;
  private attempt: Attempt = new Attempt();
  private readonly known: Known | null;
  private readonly asks: boolean;
  /** The group the roll waits for, when some of its dice are known: `undefined` for each one that is asked for. */
  private partial: { wants: readonly DieRequest[]; numbers: readonly (number | null | undefined)[] } | null = null;
  /** Is the roll waiting for dice of groups that are here already, because the numbers they were going to have were dropped? */
  private dropped = false;
  /** How many dice this attempt got again. */
  given = 0;

  constructor(steps: number, replay: Replay, known: Known | null, asks: boolean) {
    this.steps = steps;
    this.replay = replay;
    this.known = known;
    this.asks = asks;
  }

  begin(attempt: Attempt): void {
    this.at = 0;
    this.worksAt = 0;
    this.given = 0;
    this.attempt = attempt;
    this.known?.begin();
  }

  recall(key: readonly unknown[]): Work {
    const { at, replay } = this;
    const place = this.worksAt++;
    if (place >= this.works.length) this.works.push({ key, group: at, number: replay.taken, state: null, nextThrown: 0, groups: 0, numbers: 0 });
    const work = this.works[place];
    if (work.group !== at || work.number !== replay.taken || work.key.length !== key.length || !key.every((part, i) => Object.is(part, work.key[i]))) throw changed();
    this.at += work.groups;
    replay.skip(work.numbers);
    return work;
  }

  save(work: Work, state: unknown): void {
    const shared = work as SharedWork;
    shared.state = state;
    shared.groups = this.at - shared.group;
    shared.numbers = this.replay.taken - shared.number;
  }

  readonly ask: Outside['ask'] = (wants, terms) => {
    if (this.attempt.stopped) return NOT_LOADED;
    if (this.at < this.groups.length) {
      const known = this.groups[this.at++];
      if (known.wants.length !== wants.length || !wants.every((want, i) => sameDie(want, known.wants[i]))) throw changed();
      this.given += wants.length;
      return known.numbers;
    }
    if (this.known) {
      const numbers = this.known.answer(wants, terms);
      const missing = wants.filter((_, i) => numbers[i] === undefined);
      if (!this.asks || missing.length === 0) {
        const all = numbers.map((number) => number ?? null);
        this.groups.push({ wants, numbers: all });
        this.at++;
        return all;
      }
      this.partial = { wants, numbers };
      this.attempt.dice = missing;
    } else {
      this.attempt.dice = wants;
    }
    this.attempt.stopped = true;
    return NOT_LOADED;
  };

  enter(node: FormulaNode, nextDie: number): void {
    this.known?.enter(node, nextDie);
  }

  saw(kind: 'name' | 'table', read: Read): void {
    this.known?.saw(kind, read);
  }

  picks(target: string): void {
    this.known?.picks(target);
  }

  /** An attempt that only stopped goes on in the next one, and its dice still wait for their numbers. */
  failed(first: number, end: number): void {
    if (!this.attempt.stopped) this.known?.failed(first, end);
  }

  takes(thrownId: number | null): void {
    this.known?.takes(thrownId);
  }

  /**
   * The number that a die of before had, for the next draw; null when the source gives it. When the program throws the dice,
   * the roll stops for the ones that lost their numbers: they are dice of now (Safeguard S66, docs/safeguards.md).
   */
  number(): number | null {
    const got = (this.known as Known).number();
    if (typeof got === 'number') return got;
    if (!this.asks || got.length === 0) return null;
    this.attempt.dice = got;
    this.attempt.stopped = true;
    this.dropped = true;
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw NOT_LOADED;
  }

  /** At the end of an attempt that gave a result: every die that came is in it. */
  finish(): void {
    if (this.at < this.groups.length) throw changed();
  }

  /** The dice of a group as the program gets them: copies, so what it does to them changes nothing here. With a list of parts, the numbers are the ones of the result. */
  requests(wants: readonly DieRequest[]): DieRequest[] {
    const { known } = this;
    if (!known) return wants.map((want) => ({ ...want }));
    return wants.map((want) => ({ ...want, thrownId: known.numberOf(want.thrownId), from: want.from === null ? null : known.numberOf(want.from) }));
  }

  /** Checks what `rollDice` gave for a group, and keeps it. */
  keep(wants: readonly DieRequest[], answers: unknown): void {
    if (!Array.isArray(answers)) throw new TypeError(`rollDice returned ${show(answers)}; it must return a list with one answer for each die.`);
    const given = answers as unknown[];
    if (given.length !== wants.length) {
      throw new TypeError(`rollDice returned ${given.length} answers for ${wants.length} dice: ${show(given)}; it must return one answer for each die.`);
    }
    const numbers = wants.map(({ thrownId, sides }, i) => {
      const answer = given[i];
      if (answer === null) return null;
      if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 1 || answer > sides) {
        throw new TypeError(`rollDice returned ${show(answer)} for the die ${this.known?.numberOf(thrownId) ?? thrownId}, which has ${sides} faces; an answer must be a whole number from 1 to ${sides}, or null.`);
      }
      return numberOfFace(answer, sides);
    });
    if (this.dropped) {
      const late = new Map(wants.map(({ thrownId }, i) => [thrownId, numbers[i]]));
      // Only the last time that each die was asked for: the faces of before were used.
      for (let at = this.groups.length - 1; at >= 0 && late.size > 0; at--) {
        const group = this.groups[at];
        group.wants.forEach(({ thrownId }, i) => {
          const number = late.get(thrownId);
          if (number === undefined) return;
          group.numbers[i] = number;
          late.delete(thrownId);
        });
      }
      // What the attempts share has the numbers of before.
      this.works.length = 0;
      this.dropped = false;
      return;
    }
    const { partial } = this;
    if (!partial) {
      this.groups.push({ wants, numbers });
      return;
    }
    let at = 0;
    this.groups.push({ wants: partial.wants, numbers: partial.numbers.map((number) => (number === undefined ? numbers[at++] : number)) });
    this.partial = null;
  }
}

/** The error of a roll that asks for other dice when it runs again. */
function changed(): Error {
  return new Error('The roll needed other dice when it ran again with the ones that rollDice gave. A function, a modifier or a table of the program must do the same every time: it may only take chance from the roll (ctx.rollDie, arg.roll and the random of pick).');
}

/** What a call of an engine rolls. */
export interface RollInput {
  /** The formula of the roll. */
  formula: string;
  /** Its tree, already read. */
  tree: Formula;
  /** The settings of the call, with `notation` decided. */
  settings: Settings;
  /** What reads the saved formulas and the cells, for the whole call. */
  readers: ReturnType<typeof readersOf>;
  /** The id of the roll. */
  rollId: string;
  /** The dice that fell before, when the formula comes from a list of parts. */
  known?: Known;
}

/** The attempts of one call. */
export class Attempts {
  private readonly input: RollInput;
  private readonly replay: Replay;
  private readonly table: Table | null;
  private spent = 0;

  /** Safeguard S16 (docs/safeguards.md): a source that is not one throws here, before anything is loaded or thrown, as in a roll that is not asynchronous. */
  constructor(input: RollInput) {
    this.input = input;
    const { settings, known = null } = input;
    const source = sourceOf(settings.random);
    // A part that did not change gets the numbers it had, and takes none from the source.
    this.replay = new Replay(known ? () => (this.table as Table).number() ?? source() : source);
    this.table = settings.rollDice || known ? new Table(settings.limits.steps, this.replay, known, settings.rollDice !== undefined) : null;
  }

  /** Runs the roll with the loaders of this attempt. Gives null when it stopped, and throws the failure of a roll that did not. */
  run(attempt: Attempt, resolve: Settings['resolve'], table: Settings['table']): Outcome | null {
    const { formula, tree, settings, readers, rollId } = this.input;
    // Safeguard S34 (docs/safeguards.md): the steps of all the attempts together stay within this many.
    const cap = STEPS_FACTOR * settings.limits.steps;
    this.replay.begin(attempt);
    this.table?.begin(attempt);
    const room = cap - this.spent;
    const cut = room < settings.limits.steps;
    const limits = cut ? { ...settings.limits, steps: room } : settings.limits;
    const settingsOfAttempt: Settings = { ...settings, random: this.replay.next, resolve, table, limits };
    let outcome: Outcome | undefined;
    let failure: unknown;
    let failed = false;
    try {
      outcome = evaluateFormula(tree, formula, settingsOfAttempt, readers.read, readers.readCell, this.table, rollId, cut);
    } catch (e) {
      failed = true;
      failure = e;
    }
    // An attempt that stops in the middle of a term went over dice that it has not counted as steps yet.
    const steps = evalCounts.steps + (attempt.stopped && this.table ? this.table.given : 0);
    asyncCounts.attempts++;
    if (asyncCounts.record) asyncCounts.steps.push(steps);
    this.spent += steps;
    // Safeguard S49 (docs/safeguards.md): stopped at the marker, the attempt gives no result: what it did or failed to do after it is thrown away, and so is its failure.
    // When no steps are left, the next attempt fails at its first step, and says `tooManySteps` (below).
    if (attempt.stopped) return null;
    if (!failed) {
      this.table?.finish();
      this.input.known?.finish(outcome as Outcome);
      return outcome as Outcome;
    }
    // The attempt ran out of the steps that were left to the call, and not of the ones of one roll. It fails with this error even when a function caught it (`outOfSteps`).
    if (cut && failure instanceof DiceError && !isFromProgram(failure) && failure.detail.code === 'tooManySteps') throw new DiceError(message('tooManySteps', { max: cap }));
    throw failure;
  }

  /** Calls `rollDice` for the dice an attempt stopped for. What it gives goes to `keep`. */
  call(wants: readonly DieRequest[], context: LoadContext): unknown {
    const { input } = this;
    try {
      return (input.settings.rollDice as NonNullable<Settings['rollDice']>)((this.table as Table).requests(wants), { ...context, rollId: input.rollId });
    } catch (e) {
      throw fromProgram(e);
    }
  }

  /** Checks the answers of `rollDice`, and keeps them for the attempts that come (Safeguard S65, docs/safeguards.md). */
  keep(wants: readonly DieRequest[], answers: unknown): void {
    (this.table as Table).keep(wants, answers);
  }
}

/** A loader that is asked for each key once in a call, whatever it does: it gives, or throws, the same again. After the attempt stopped, it is not asked. */
function once<T>(loader: (key: string, context: LoadContext) => T): (attempt: Attempt) => (key: string) => T {
  const known = new Map<string, { value: T } | { error: unknown }>();
  return (attempt) => (key) => {
    // Safeguard S35 (docs/safeguards.md): after the marker, nothing reaches a loader.
    if (attempt.stopped) return NOT_LOADED as T;
    let found = known.get(key);
    if (!found) {
      try {
        found = { value: loader(key, NO_CONTEXT) };
      } catch (error) {
        found = { error };
      }
      known.set(key, found);
    }
    if ('error' in found) throw found.error;
    return found.value;
  };
}

/** Rolls a formula whose dice come from outside, or from a list of parts, without waiting for anything: `rollDice` in `roll`, `rollTotal` and `tryRoll`. */
export function rollOutside(input: RollInput): Outcome {
  const { resolve, table } = input.settings;
  const attempts = new Attempts(input);
  const names = resolve && once(resolve);
  const tables = table && once(table);
  for (;;) {
    const attempt = new Attempt();
    const outcome = attempts.run(attempt, names?.(attempt), tables?.(attempt));
    if (outcome) return outcome;
    // Only dice stop a roll that is not asynchronous.
    const wants = attempt.dice as readonly DieRequest[];
    const answers = attempts.call(wants, NO_CONTEXT);
    if (isThenable(answers)) {
      // Safeguard S32 (docs/safeguards.md): the roll cannot wait, so a Promise is refused, and its rejection is handled so it is not left alone.
      answers.then(undefined, () => undefined);
      throw new TypeError('rollDice returned a Promise; use rollAsync to wait for dice that are not ready.');
    }
    attempts.keep(wants, answers);
  }
}
