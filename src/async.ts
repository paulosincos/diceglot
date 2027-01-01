/**
 * `rollAsync`: rolls a formula whose tables and saved formulas may arrive late. The evaluator stays synchronous. The
 * roll is run as many times as it needs, always with the same random numbers, and each time it stops where a name or a
 * table is not here yet, the program waits for it and rolls again. The result is the one `roll` gives with the same
 * loaders in their synchronous form: nothing the roll did in a failed attempt is kept, and the source of the program is
 * read once for each number.
 *
 * 1. Preload: the names and the tables written in the formula are asked for at once, 8 at a time. The text of a saved
 *    formula that arrives is read, and what it cites is asked for too.
 * 2. Attempt: the roll runs on what is loaded. A name or a table that is not loaded gives the roll a marker that
 *    stops it (`NOT_LOADED`), and the loader is called for it and gives a Promise.
 * 3. After a stop, the Promise is awaited, what the new text cites is preloaded, and the roll runs again.
 *
 * An attempt also stops for dice from outside (`rollDice`), which are awaited the same way. `attempts.ts` runs the attempts.
 *
 * This file is on the side of the door: it reads the formulas (`readers.ts`), and the evaluator never does.
 */
import { childrenOf } from './ast.ts';
import type { Formula, FormulaNode } from './ast.ts';
import { Attempt, Attempts } from './attempts.ts';
import type { RollInput } from './attempts.ts';
import { fromProgram } from './evaluator/host.ts';
import { isThenable, NOT_LOADED } from './types.ts';
import type { AbortSignalLike, DieRequest, LoadContext, Outcome, Settings } from './types.ts';

/** How many loaders may be running at once in the preload (Safeguard S33, docs/safeguards.md). */
const CONCURRENCY = 8;

export { asyncCounts } from './attempts.ts';

/**
 * A hook for the tests (`index.ts` does not export it): when it says yes, the loaders of an attempt give the marker for
 * something that is loaded already, which is the defect that Safeguard S34 turns into an `Error`.
 */
export const asyncHooks: { stale?: (attempt: number, kind: 'name' | 'table', key: string) => boolean } = {};

/** What a load gave, or is giving. */
interface Slot {
  state: 'ok' | 'failed' | 'pending';
  value?: unknown;
  error?: unknown;
  /** Settles when the slot is not pending anymore. It never rejects. */
  done: Promise<void>;
}

const SETTLED = /* @__PURE__ */ Promise.resolve();

type Kind = 'name' | 'table';

/** What one call of `rollAsync` knows. */
class Call {
  readonly names = new Map<string, Slot>();
  readonly tables = new Map<string, Slot>();
  /** What the preload still has to ask for, and where it is in the list. */
  private readonly todo: { kind: Kind; key: string }[] = [];
  private head = 0;
  /** Everything that was asked for or is waiting to be, so nothing is asked twice. */
  private readonly seen = new Set<string>();
  /** How many targets the preload took on; it stops at `limits.names`. */
  private scheduled = 0;
  /** Set when the signal aborts: nothing new is started. */
  dead = false;
  readonly context: LoadContext;
  readonly settings: Settings;
  readonly signal: AbortSignalLike | undefined;
  readonly read: (text: string, notation: string) => Formula;

  constructor(settings: Settings, signal: AbortSignalLike | undefined, read: (text: string, notation: string) => Formula) {
    this.settings = settings;
    this.signal = signal;
    this.context = signal ? { signal } : {};
    this.read = read;
  }

  private mapOf(kind: Kind): Map<string, Slot> {
    return kind === 'name' ? this.names : this.tables;
  }

  /** Writes down that a target is asked for (by an attempt), so the preload does not ask again. */
  known(kind: Kind, key: string): void {
    this.seen.add(`${kind}:${key}`);
  }

  /** The names and the tables written in a tree, put on the list of the preload. A list of what is left, not recursion (Safeguard S33, docs/safeguards.md). */
  discoverTree(root: FormulaNode): void {
    const { resolve, table } = this.settings;
    const stack: FormulaNode[] = [root];
    for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
      if (node.type === 'name' && resolve) this.want('name', node.name);
      else if (node.type === 'table' && table) this.want('table', node.name);
      for (const child of childrenOf(node)) stack.push(child);
    }
  }

  /** Puts a target on the list, once, and only up to `limits.names` of them: the rest is found by the attempts (Safeguard S33, docs/safeguards.md). */
  private want(kind: Kind, key: string): void {
    const id = `${kind}:${key}`;
    if (this.seen.has(id) || this.scheduled >= this.settings.limits.names) return;
    this.seen.add(id);
    this.scheduled++;
    this.todo.push({ kind, key });
  }

  /** What a text that arrived cites: read it (the reading is kept for the roll), and ask for its names and tables. A text that does not read is left to the roll. */
  private discoverText(value: unknown): void {
    if (typeof value !== 'object' || value === null) return;
    const { formula, notation } = value as { formula?: unknown; notation?: unknown };
    if (typeof formula !== 'string' || typeof notation !== 'string') return;
    try {
      this.discoverTree(this.read(formula, notation).node);
    } catch {
      // The roll reads it again and gives the failure, as `roll` does.
    }
  }

  /** Calls the loader for `key`. The answer, or the failure, is kept; a Promise makes a pending slot that settles by itself. */
  start(kind: Kind, key: string): Slot {
    const loader = (kind === 'name' ? this.settings.resolve : this.settings.table) as ((key: string, context: LoadContext) => unknown) | undefined;
    const map = this.mapOf(kind);
    let given: unknown;
    try {
      given = (loader as NonNullable<typeof loader>)(key, this.context);
    } catch (error) {
      const slot: Slot = { state: 'failed', error, done: SETTLED };
      map.set(key, slot);
      return slot;
    }
    if (!isThenable(given)) {
      const slot: Slot = { state: 'ok', value: given, done: SETTLED };
      map.set(key, slot);
      if (kind === 'name') this.discoverText(given);
      return slot;
    }
    const slot: Slot = { state: 'pending', done: SETTLED };
    slot.done = Promise.resolve(given).then(
      (value) => {
        slot.state = 'ok';
        slot.value = value;
        if (kind === 'name') this.discoverText(value);
      },
      (error) => {
        slot.state = 'failed';
        slot.error = error;
      },
    );
    map.set(key, slot);
    return slot;
  }

  /** Asks for everything on the list, 8 at a time, until nothing is left, what arrives in the meantime included (Safeguard S33, docs/safeguards.md). */
  async preload(): Promise<void> {
    const running = new Set<Promise<void>>();
    // A loader may abort in its own call, before anything listens to the signal.
    const stopped = (): boolean => this.dead || this.signal?.aborted === true;
    while (!stopped()) {
      while (this.head < this.todo.length && running.size < CONCURRENCY && !stopped()) {
        const { kind, key } = this.todo[this.head++];
        const slot = this.start(kind, key);
        if (slot.state !== 'pending') continue;
        const finished: Promise<void> = slot.done.then(() => {
          running.delete(finished);
        });
        running.add(finished);
      }
      // Nothing is running and the queue is empty (the loop above takes all it can): the preload is done.
      if (running.size === 0) return;
      await Promise.race(running);
    }
  }

  /**
   * Waits for `promise`, unless the signal aborts first: then it gives the reason. The listener never outlives the wait
   * (Safeguard S35, docs/safeguards.md). The promise never rejects (a load that fails is a slot that says so), so only the
   * answer is handled; the one that loses the race is not left alone, because it does not reject.
   */
  guard<T>(promise: Promise<T>): Promise<T> {
    const { signal } = this;
    if (!signal) return promise;
    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => {
        this.dead = true;
        signal.removeEventListener('abort', onAbort);
        // The reason of an abort is whatever the program gave `abort()`: it is the rejection as it is.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        reject(fromProgram(signal.reason));
      };
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      void promise.then((value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      });
    });
  }
}

/** One run of the roll, with what it is waiting for. */
class LoadingAttempt extends Attempt {
  /** What this attempt asked for and is waiting for. */
  readonly pending: Slot[] = [];
}

/**
 * Rolls the formula, waiting for what the loaders and `rollDice` give. Throws a `DiceError` for a failure of the formula,
 * and the error of a loader that rejects when the roll reaches it, or of `rollDice`.
 */
export async function rollLoading(input: RollInput, signal: AbortSignalLike | undefined): Promise<Outcome> {
  const { tree, settings, readers } = input;
  const attempts = new Attempts(input);
  const call = new Call(settings, signal, readers.read);
  call.discoverTree(tree.node);
  await call.guard(call.preload());
  for (let number = 1; ; number++) {
    if (signal?.aborted) throw fromProgram(signal.reason);
    const attempt = new LoadingAttempt();
    const names = settings.resolve ? wrap(call, attempt, number, 'name') : undefined;
    const tables = settings.table ? wrap(call, attempt, number, 'table') : undefined;
    const outcome = attempts.run(attempt, names as Settings['resolve'], tables as Settings['table']);
    if (outcome) return outcome;
    if (attempt.dice) {
      await throwDice(attempts, call, attempt.dice);
      continue;
    }
    // Safeguard S34 (docs/safeguards.md): a stop that has nothing new to load would run for ever.
    if (attempt.pending.length === 0) throw new Error('rollAsync stopped for a name or a table that is already loaded. This is a defect of diceglot.');
    await call.guard(Promise.all(attempt.pending.map((slot) => slot.done)));
    // The roll reached this load, so its failure is the failure of the roll.
    for (const slot of attempt.pending) if (slot.state === 'failed') throw fromProgram(slot.error);
    await call.guard(call.preload());
  }
}

/** Asks `rollDice` for the dice an attempt stopped for, and waits for them. */
async function throwDice(attempts: Attempts, call: Call, wants: readonly DieRequest[]): Promise<void> {
  // The program may abort inside the attempt, in a function of its own.
  if (call.signal?.aborted) throw fromProgram(call.signal.reason);
  let answers = attempts.call(wants, call.context);
  if (isThenable(answers)) {
    // The wait gets a Promise that never rejects, so a rejection that comes after an abort is not left alone (Safeguard S35, docs/safeguards.md).
    const settled = await call.guard(
      Promise.resolve(answers).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      ),
    );
    if ('error' in settled) throw fromProgram(settled.error);
    answers = settled.value;
  }
  attempts.keep(wants, answers);
}

/** The `resolve` or the `table` of an attempt: it answers from what is loaded, and asks the loader for what is not. */
function wrap(call: Call, attempt: LoadingAttempt, number: number, kind: Kind): (key: string) => unknown {
  const map = kind === 'name' ? call.names : call.tables;
  return (key) => {
    // Safeguard S35 (docs/safeguards.md): after the marker, nothing reaches a loader.
    if (attempt.stopped) return NOT_LOADED;
    const known = map.get(key);
    if (known) {
      if (known.state === 'failed') throw known.error;
      if (known.state === 'ok' && !asyncHooks.stale?.(number, kind, key)) return known.value;
      attempt.stopped = true;
      return NOT_LOADED;
    }
    call.known(kind, key);
    const slot = call.start(kind, key);
    if (slot.state === 'failed') throw slot.error;
    if (slot.state === 'ok') return slot.value;
    attempt.pending.push(slot);
    attempt.stopped = true;
    return NOT_LOADED;
  };
}
