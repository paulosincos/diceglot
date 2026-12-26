/**
 * `rollAsync` and `tryRollAsync` (phase 5, decisions D23, D24, D36 and D52): a roll whose names and tables arrive late
 * gives the result of the roll that is not asynchronous, with the same random numbers.
 *
 * Safeguard S32, S33, S34 and S35 (docs/safeguards.md) are what these tests protect.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { asyncCounts, asyncHooks } from '../src/async.ts';
import { evalCounts } from '../src/evaluator/index.ts';
import { DiceError, createEngine, random, roll, rollAsync, tryRoll, tryRollAsync } from './all.ts';
import type { AsyncRollOptions, FunctionArg, LoadContext, Outcome, Resolved, RollFunction, RollOptions, TableCell, TableSource } from './all.ts';
import { readCounts } from '../src/readers.ts';
import { unnamed } from './helpers.ts';

// What reaches nobody must not become an unhandled rejection: the process would fail with it.
const unhandled: unknown[] = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));

/** The same value, after a turn of the event loop. */
const later = <T>(value: T): Promise<T> => new Promise((resolve) => setImmediate(() => resolve(value)));

type Rows = readonly (string | TableCell)[];

/** A table that picks a row with one draw. A `TableCell` row is given as it is. */
const rowsOf = (rows: Rows): TableSource => ({
  pick(draw) {
    const row = rows[Math.floor(draw() * rows.length)];
    return typeof row === 'string' ? { text: row } : row;
  },
});

/** A cell that is a formula of its own. */
const formulaCell = (formula: string): TableCell => ({ text: formula, formula: { formula, notation: 'plain' } });

/** The tables of a program: by target, with the loader in its synchronous and its asynchronous form. */
function library(tables: Record<string, Rows>): { sync: NonNullable<RollOptions['table']>; async: NonNullable<RollOptions['table']> } {
  const find = (target: string): TableSource | undefined => (Object.hasOwn(tables, target) ? rowsOf(tables[target]) : undefined);
  return { sync: (target) => find(target), async: (target) => later(find(target)) };
}

/** The names of a program: a number, or the text of a saved formula of the plain notation. */
function names(known: Record<string, number | string>): { sync: NonNullable<RollOptions['resolve']>; async: NonNullable<RollOptions['resolve']> } {
  const find = (name: string): Resolved | undefined => {
    if (!Object.hasOwn(known, name)) return undefined;
    const found = known[name];
    return typeof found === 'string' ? { formula: found, notation: 'plain' } : found;
  };
  return { sync: (name) => find(name), async: (name) => later(find(name)) };
}

/** The two results are all the same, but for the `rollId` of each one. */
function same(a: Outcome, b: Outcome): void {
  assert.deepStrictEqual(unnamed(a), unnamed(b));
  assert.deepStrictEqual(a.draws, b.draws);
}

const reset = (): void => {
  asyncCounts.record = true;
  asyncCounts.attempts = 0;
  asyncCounts.steps = [];
  asyncHooks.stale = undefined;
};

// Equal to the roll that is not asynchronous -------------------------------------

test('an asynchronous table gives the result of the synchronous one, with the same draws', async () => {
  reset();
  const tables = library({ 'Arms#Damage': ['2', '2d6+3', formulaCell('[[Arms#Extra]]')], 'Arms#Extra': ['1d4', '7'] });
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const asked = await rollAsync('1d6+[[Arms#Damage]]', { random: random.seeded(seed), table: tables.async });
    same(asked, roll('1d6+[[Arms#Damage]]', { random: random.seeded(seed), table: tables.sync }));
  }
});

test('an asynchronous name with a saved formula that uses another one gives the same result, and the preload needs one attempt', async () => {
  reset();
  const known = names({ attack: '1d20+bonus+[[Arms#Hit]]', bonus: 'level+2', level: 3 });
  const tables = library({ 'Arms#Hit': ['1', '2', '3'] });
  const options = { random: random.seeded(9), resolve: known.async, table: tables.async };
  const asked = await rollAsync('attack+1d4', options);
  assert.equal(asyncCounts.attempts, 1, 'the preload found every name and table, so one attempt was enough');
  same(asked, roll('attack+1d4', { random: random.seeded(9), resolve: known.sync, table: tables.sync }));
});

test('a saved formula that cites 500 names ends in 3 attempts or less, and each text is read once in the whole call', async () => {
  reset();
  const many: Record<string, number | string> = {};
  const parts: string[] = [];
  for (let i = 0; i < 500; i++) {
    // Every text is different, so the reads are told apart.
    many[`n${i}`] = i % 2 === 0 ? i : `${i}+0`;
    parts.push(`n${i}`);
  }
  many.big = parts.join('+');
  // A table whose cell is a formula that cites one more name: found only by an attempt.
  many.late = 5;
  const tables = library({ T: [formulaCell('late+1')] });
  const known = names(many);
  const limits = { length: 3000 };
  const options: AsyncRollOptions = { random: random.seeded(1), limits, resolve: known.async, table: tables.async };
  readCounts.formula = 0;
  readCounts.cell = 0;
  const asked = await rollAsync('big+[[T]]', options);
  assert.ok(asyncCounts.attempts <= 3, `${asyncCounts.attempts} attempts`);
  // `big` and the 250 saved formulas `${i}+0`, each once, and the cell of the table once.
  assert.equal(readCounts.formula, 251 + 1, 'a saved formula is read once in the call, the cell of the table too');
  assert.equal(readCounts.cell, 0);
  same(asked, roll('big+[[T]]', { random: random.seeded(1), limits, resolve: known.sync, table: tables.sync }));
});

// The preload -----------------------------------------------------------------------

/** A loader that answers when the test says so. */
function deferred(): { starts: string[]; waitingKeys: () => string[]; inFlight: () => number; peak: () => number; settle: (key: string, value: unknown) => void; loader: (key: string) => Promise<unknown> } {
  const starts: string[] = [];
  const waiting = new Map<string, (value: unknown) => void>();
  let peak = 0;
  return {
    starts,
    waitingKeys: () => [...waiting.keys()],
    inFlight: () => waiting.size,
    peak: () => peak,
    settle(key, value) {
      const resolve = waiting.get(key);
      assert.ok(resolve, `${key} is not waiting`);
      waiting.delete(key);
      resolve(value);
    },
    loader(key) {
      starts.push(key);
      return new Promise((resolve) => {
        waiting.set(key, resolve);
        peak = Math.max(peak, waiting.size);
      });
    },
  };
}

test('the preload asks for every name and table before the first attempt', async () => {
  reset();
  const names = deferred();
  const tables = deferred();
  const pending = rollAsync('[[A]]+[[B]]+x', {
    random: random.seeded(1),
    resolve: names.loader as NonNullable<RollOptions['resolve']>,
    table: tables.loader as NonNullable<RollOptions['table']>,
  });
  // Nothing was resolved yet, and the three loaders were started.
  assert.deepEqual([...tables.starts, ...names.starts].sort(), ['A', 'B', 'x']);
  assert.equal(asyncCounts.attempts, 0);
  tables.settle('A', rowsOf(['3']));
  tables.settle('B', rowsOf(['4']));
  names.settle('x', 5);
  const asked = await pending;
  assert.equal(asyncCounts.attempts, 1);
  assert.equal(asked.total, 12);
});

test('with 20 targets, there are never more than 8 loads at once (Safeguard S33)', async () => {
  reset();
  const tables = deferred();
  const formula = Array.from({ length: 20 }, (_, i) => `[[T${i}]]`).join('+');
  const pending = rollAsync(formula, { random: random.seeded(1), table: tables.loader as NonNullable<RollOptions['table']> });
  assert.equal(tables.inFlight(), 8);
  // Each answer lets the next one in.
  for (let i = 0; i < 20; i++) {
    tables.settle(tables.waitingKeys()[0], rowsOf(['1']));
    await later(0);
    assert.ok(tables.inFlight() <= 8);
  }
  assert.equal(tables.starts.length, 20);
  assert.equal(tables.peak(), 8);
  assert.equal((await pending).total, 20);
});

test('a table inside the cell of a table, found only by rolling, is loaded in a second attempt', async () => {
  reset();
  const tables = library({ Outer: [formulaCell('[[Inner]]+1')], Inner: ['6'] });
  const asked = await rollAsync('[[Outer]]', { random: random.seeded(2), table: tables.async });
  assert.equal(asyncCounts.attempts, 2);
  same(asked, roll('[[Outer]]', { random: random.seeded(2), table: tables.sync }));
});

test('a table of 30 cells that cite 30 different tables ends, and gives the roll that is not asynchronous', async () => {
  reset();
  const tables: Record<string, Rows> = { Encounter: Array.from({ length: 30 }, (_, i) => formulaCell(`[[Sub${i + 1}]]`)) };
  for (let i = 1; i <= 30; i++) tables[`Sub${i}`] = [String(i), String(i * 2)];
  const loaded = library(tables);
  const asked = await rollAsync('repeat(30, [[Encounter]])', { random: random.seeded(4), table: loaded.async });
  same(asked, roll('repeat(30, [[Encounter]])', { random: random.seeded(4), table: loaded.sync }));
});

test('with names: 1 there is no limit of attempts: four asynchronous tables give the roll that is not asynchronous (D52)', async () => {
  reset();
  const loaded = library({ A: ['1'], B: ['2'], C: ['3'], D: ['4'] });
  const limits = { names: 1 };
  const asked = await rollAsync('[[A]]+[[B]]+[[C]]+[[D]]', { random: random.seeded(1), limits, table: loaded.async });
  assert.equal(asked.total, 10);
  assert.ok(asyncCounts.attempts >= 4, `${asyncCounts.attempts} attempts: the preload takes only one target`);
  same(asked, roll('[[A]]+[[B]]+[[C]]+[[D]]', { random: random.seeded(1), limits, table: loaded.sync }));
});

test('an attempt that stops again for what is loaded already throws an Error and does not loop (Safeguard S34)', async () => {
  reset();
  const loaded = library({ A: ['1'] });
  asyncHooks.stale = () => true;
  await assert.rejects(
    rollAsync('[[A]]', { random: random.seeded(1), table: loaded.async }),
    (e: unknown) => e instanceof Error && !(e instanceof DiceError) && /already loaded/.test(e.message),
  );
  assert.equal(asyncCounts.attempts, 1);
  reset();
});

// Nothing comes out of the source after the marker -------------------------------

/** A function `alt(a, b)`: the first argument, and the second when the first fails. */
const alt: RollFunction = {
  args: { min: 2, max: 2 },
  evaluate(args: FunctionArg[]) {
    try {
      return args[0].roll().items.length;
    } catch {
      return args[1].roll().items.length;
    }
  },
};

test('what a function rolls after it caught a name that is not loaded does not take numbers from the source (Safeguard S35)', async () => {
  reset();
  // The name is in the cell of a table, so only an attempt finds it, inside the first argument of `alt`.
  const known = names({ x: 5 });
  const tables = library({ T: [formulaCell('x')] });
  const functions = { add: { alt } };
  const a = random.seeded(1);
  const asked = await rollAsync('alt([[T]], 3d6)', { random: a, resolve: known.async, table: tables.async, functions });
  const after = roll('1d6', { random: a });
  const b = random.seeded(1);
  const direct = roll('alt([[T]], 3d6)', { random: b, resolve: known.sync, table: tables.sync, functions });
  same(asked, direct);
  same(after, roll('1d6', { random: b }));
  assert.ok(asyncCounts.attempts >= 2, 'the first attempt stopped at x');
});

test('a function that catches the error of a name that is not loaded cannot make the roll finish with 0 (Safeguard S49)', async () => {
  reset();
  const safe: RollFunction = {
    args: { min: 1, max: 1 },
    evaluate(args: FunctionArg[]) {
      try {
        return args[0].roll().items.length;
      } catch {
        return 0;
      }
    },
  };
  const known = names({ x: 7 });
  const functions = { add: { safe } };
  const asked = await rollAsync('1+safe(x)', { resolve: known.async, functions });
  assert.equal(asked.total, 2);
  const tables = library({ Z: ['4'] });
  for (const formula of ['safe([[Z]])', '1+safe(1d6+[[Z]])', 'repeat(2, safe([[Z]]))']) {
    same(await rollAsync(formula, { random: random.seeded(3), functions, table: tables.async }), roll(formula, { random: random.seeded(3), functions, table: tables.sync }));
  }
});

test('the source of the program is read once for each number, and what it throws is thrown once', async () => {
  reset();
  let calls = 0;
  const source = (): number => {
    calls++;
    return ((calls * 0.37) % 1) * 0.999;
  };
  const tables = library({ T: ['1', '2'], U: ['3'] });
  const asked = await rollAsync('1d20+[[T]]+[[U]]+1d6', { random: source, table: tables.async });
  const used = calls;
  calls = 0;
  const direct = roll('1d20+[[T]]+[[U]]+1d6', { random: source, table: tables.sync });
  assert.equal(used, calls, 'as many numbers as the roll that is not asynchronous');
  same(asked, direct);
  const boom = new Error('the source broke');
  let thrown = 0;
  await assert.rejects(
    rollAsync('1d6+[[T]]', {
      random: () => {
        thrown++;
        throw boom;
      },
      table: tables.async,
    }),
    (e: unknown) => e === boom,
  );
  assert.equal(thrown, 1);
});

// The cost of attempts ----------------------------------------------------------

test('the last attempt spends the same steps as the roll that is not asynchronous, and the earlier ones no more', async () => {
  reset();
  const tables = library({ A: [formulaCell('[[B]]+1d6')], B: [formulaCell('[[C]]+2')], C: ['4'] });
  const asked = await rollAsync('1d20+[[A]]', { random: random.seeded(5), table: tables.async });
  assert.equal(asyncCounts.attempts, 3);
  const direct = roll('1d20+[[A]]', { random: random.seeded(5), table: tables.sync });
  same(asked, direct);
  const [first, second, last] = asyncCounts.steps;
  assert.equal(last, evalCounts.steps, 'the roll that is not asynchronous spends the same');
  assert.ok(first <= second && second <= last, asyncCounts.steps.join());
});

test('the steps of all the attempts together are at most four times limits.steps (Safeguard S34)', async () => {
  reset();
  // About 5 000 steps, and then a chain of 10 tables, each one cited in the cell of the one before.
  const tables: Record<string, Rows> = {};
  for (let i = 0; i < 10; i++) tables[`T${i}`] = [i === 9 ? '1' : formulaCell(`[[T${i + 1}]]`)];
  const loaded = library(tables);
  const formula = `1${'+1'.repeat(1200)}+[[T0]]`;
  const limits = { steps: 10000, length: 10000 };
  const direct = roll(formula, { random: random.seeded(1), limits, table: loaded.sync });
  assert.equal(direct.total, 1202);
  assert.ok(evalCounts.steps > 4800 && evalCounts.steps < 6000, `${evalCounts.steps} steps`);
  reset();
  await assert.rejects(
    rollAsync(formula, { random: random.seeded(1), limits, table: loaded.async }),
    (e: unknown) => e instanceof DiceError && e.code === 'tooManySteps',
  );
  assert.ok(asyncCounts.attempts > 3, 'it took several attempts, one for each table of the chain');
  // The last attempt is cut short when the steps that are left are gone, so the ones before it are what the cap counts.
  const before = asyncCounts.steps.slice(0, -1).reduce((sum, steps) => sum + steps, 0);
  assert.ok(before <= 4 * limits.steps && before + evalCounts.steps > 4 * limits.steps, 'the work stopped at the cap');
  const failure = await tryRollAsync(formula, { random: random.seeded(1), limits, table: loaded.async });
  assert.ok(!failure.ok && failure.error.code === 'tooManySteps' && failure.notation === 'plain');
});

// Rejections -------------------------------------------------------------------------

/** A function that only rolls its first argument. */
const first: RollFunction = { args: { min: 2, max: 2 }, evaluate: (args: FunctionArg[]) => args[0].roll().items.length };

test('a loader that rejects for a name the roll does not reach changes nothing', async () => {
  reset();
  const functions = { add: { first } };
  const boom = new Error('x is broken');
  const asked = await rollAsync('first(1d6, x)', {
    random: random.seeded(8),
    functions,
    resolve: () => Promise.reject(boom),
  });
  const direct = roll('first(1d6, x)', {
    random: random.seeded(8),
    functions,
    resolve: () => {
      throw boom;
    },
  });
  same(asked, direct);
});

test('a loader that rejects for a name the roll reaches rejects rollAsync and tryRollAsync with the same error', async () => {
  reset();
  const boom = new Error('x is broken');
  const resolve = (): Promise<Resolved> => Promise.reject(boom);
  await assert.rejects(rollAsync('x+1', { resolve }), (e: unknown) => e === boom);
  await assert.rejects(tryRollAsync('x+1', { resolve }), (e: unknown) => e === boom);
  const table = (): Promise<TableSource> => Promise.reject(boom);
  await assert.rejects(rollAsync('[[T]]', { table }), (e: unknown) => e === boom);
  // A loader that throws at once is the same.
  await assert.rejects(
    rollAsync('x+1', {
      resolve: () => {
        throw boom;
      },
    }),
    (e: unknown) => e === boom,
  );
});

test('a callback that throws, or returns the wrong shape, rejects without change (D35)', async () => {
  reset();
  const boom = new Error('pick broke');
  await assert.rejects(
    rollAsync('[[T]]', {
      table: () =>
        later({
          pick: () => {
            throw boom;
          },
        }),
    }),
    (e: unknown) => e === boom,
  );
  await assert.rejects(
    rollAsync('x', { resolve: () => later({ notation: 'plain' } as unknown as Resolved) }),
    (e: unknown) => e instanceof TypeError && /resolve returned/.test(e.message),
  );
  await assert.rejects(
    rollAsync('x', { resolve: () => ({ notation: 'plain' }) as unknown as Resolved }),
    (e: unknown) => e instanceof TypeError && /resolve returned/.test(e.message),
  );
});

test('a name that resolves undefined is unknownName, and a table that resolves undefined is tableNotLoaded', async () => {
  reset();
  const unknown = await tryRollAsync('x+1', { resolve: () => later(undefined) });
  assert.ok(!unknown.ok && unknown.error.code === 'unknownName');
  const missing = await tryRollAsync('[[T]]+1', { table: () => later(undefined) });
  assert.ok(!missing.ok && missing.error.code === 'tableNotLoaded' && missing.error.vars.target === 'T');
  assert.equal(asyncCounts.attempts, 2, 'one attempt for each call: the preload already knew the answer');
  await assert.rejects(rollAsync('x', { resolve: () => later(undefined) }), (e: unknown) => e instanceof DiceError && e.code === 'unknownName');
});

test('a formula that does not read rejects with the DiceError, with the other notation when there is one', async () => {
  reset();
  await assert.rejects(rollAsync('1d6+'), (e: unknown) => e instanceof DiceError && e.code === 'endsEarly' && e.otherNotation === undefined);
  await assert.rejects(rollAsync('1dS'), (e: unknown) => e instanceof DiceError && e.otherNotation === 'obsidiandiceroller');
  const failure = await tryRollAsync('1dS');
  assert.ok(!failure.ok && failure.otherNotation === 'obsidiandiceroller');
  const plain = await tryRollAsync('1d6+');
  assert.ok(!plain.ok && plain.error.code === 'endsEarly');
});

test('a saved formula that fails gives its failure, as the roll that is not asynchronous does', async () => {
  reset();
  const known = names({ x: '1d6+' });
  const asked = await tryRollAsync('x', { resolve: known.async });
  const direct = tryRoll('x', { resolve: known.sync });
  assert.deepStrictEqual(asked, direct);
  assert.ok(!asked.ok && asked.error.code === 'savedFormula');
});

// Configuration ----------------------------------------------------------------------

test('an instance and a call can each have an asynchronous resolve; both get the context', async () => {
  reset();
  const contexts: LoadContext[] = [];
  const engine = createEngine({
    resolve: (name, context) => {
      contexts.push(context);
      return later(name === 'a' ? 1 : undefined);
    },
  });
  const controller = new AbortController();
  const asked = await engine.rollAsync('a+b', {
    signal: controller.signal,
    resolve: (name, context) => {
      contexts.push(context);
      return later(name === 'b' ? 2 : undefined);
    },
  });
  assert.equal(asked.total, 3);
  assert.ok(contexts.length >= 3);
  assert.ok(contexts.every((context) => context.signal === controller.signal));
  // A resolve that gives a Promise in one layer and a value in the other.
  const mixed = await createEngine({ resolve: (name) => (name === 'a' ? 1 : undefined) }).rollAsync('a+b', { resolve: (name) => later(name === 'b' ? 2 : undefined) });
  assert.equal(mixed.total, 3);
});

test('the methods of an engine work when they are taken out of it', async () => {
  reset();
  const { rollAsync: rolling, tryRollAsync: trying } = createEngine({ resolve: (name) => later(name === 'x' ? 4 : undefined) });
  assert.equal((await rolling('x+1')).total, 5);
  assert.ok((await trying('x+1')).ok);
});

// Abort ------------------------------------------------------------------------------

/** A signal that counts its listeners. */
function fakeSignal(): { signal: { aborted: boolean; reason?: unknown; addEventListener(type: 'abort', listener: () => void): void; removeEventListener(type: 'abort', listener: () => void): void }; listeners: Set<() => void>; abort(reason: unknown): void } {
  const listeners = new Set<() => void>();
  const signal = {
    aborted: false,
    reason: undefined as unknown,
    addEventListener: (_type: 'abort', listener: () => void) => void listeners.add(listener),
    removeEventListener: (_type: 'abort', listener: () => void) => void listeners.delete(listener),
  };
  return {
    signal,
    listeners,
    abort(reason) {
      signal.aborted = true;
      signal.reason = reason;
      for (const listener of [...listeners]) listener();
    },
  };
}

test('a signal that is already aborted rejects with its reason, and no loader is called', async () => {
  reset();
  const controller = new AbortController();
  controller.abort(new Error('too late'));
  let called = 0;
  const count = (): undefined => {
    called++;
    return undefined;
  };
  await assert.rejects(rollAsync('x+[[T]]', { signal: controller.signal, resolve: count, table: count }), (e: unknown) => e === controller.signal.reason);
  await assert.rejects(tryRollAsync('x', { signal: controller.signal, resolve: count }), (e: unknown) => e === controller.signal.reason);
  assert.equal(called, 0);
});

test('a signal that aborts during the wait rejects with its reason, and the loader gets the signal', async () => {
  reset();
  const controller = new AbortController();
  let given: LoadContext | undefined;
  let release: (() => void) | undefined;
  const pending = rollAsync('x+1', {
    signal: controller.signal,
    resolve: (_name, context) => {
      given = context;
      return new Promise<Resolved>((_resolve, reject) => {
        // The loader stops what it does when the signal aborts, and its rejection is not unhandled either.
        release = () => reject(new Error('the loader stopped'));
        context.signal?.addEventListener('abort', release, { once: true });
      });
    },
  });
  await later(0);
  assert.equal(given?.signal, controller.signal);
  const reason = new Error('the user gave up');
  controller.abort(reason);
  await assert.rejects(pending, (e: unknown) => e === reason);
  await later(0);
  assert.ok(release);
});

test('AbortSignal.timeout stops a roll that waits for ever', async () => {
  reset();
  // The timer of `AbortSignal.timeout` does not keep the process alive, so this one does.
  const alive = setTimeout(() => undefined, 1000);
  await assert.rejects(
    rollAsync('x', { signal: AbortSignal.timeout(20), resolve: () => new Promise<Resolved>(() => undefined) }),
    (e: unknown) => e instanceof Error && e.name === 'TimeoutError',
  );
  clearTimeout(alive);
});

test('after 100 calls with the same signal, it has no listener left (Safeguard S35)', async () => {
  reset();
  const { signal, listeners, abort } = fakeSignal();
  const tables = library({ T: ['3'] });
  for (let i = 0; i < 100; i++) {
    const asked = await rollAsync('[[T]]+x', { signal, table: tables.async, resolve: (name) => later(name === 'x' ? 1 : undefined) });
    assert.equal(asked.total, 4);
    assert.equal(listeners.size, 0);
  }
  // A call that is aborted, and one that fails, leave no listener either.
  const waiting = rollAsync('x', { signal, resolve: () => new Promise<Resolved>(() => undefined) });
  await later(0);
  assert.equal(listeners.size, 1);
  abort('stop');
  await assert.rejects(waiting, (e: unknown) => e === 'stop');
  assert.equal(listeners.size, 0);
  const second = fakeSignal();
  await assert.rejects(rollAsync('x', { signal: second.signal, resolve: () => Promise.reject(new Error('no')) }), /no/);
  assert.equal(second.listeners.size, 0);
});

test('a signal that is not a signal is a TypeError', async () => {
  await assert.rejects(rollAsync('1d6', { signal: 5 as never }), TypeError);
});

// No unhandled rejection ----------------------------------------------------------

test('a roll that is not asynchronous refuses a Promise from a loader with a TypeError, and leaves no rejection alone (Safeguard S32)', async () => {
  reset();
  const rejecting = (): Promise<never> => Promise.reject(new Error('nobody waits for this'));
  assert.throws(
    () => roll('x', { resolve: rejecting as unknown as NonNullable<RollOptions['resolve']> }),
    (e: unknown) => e instanceof TypeError && /use rollAsync/.test(e.message) && /resolve returned a Promise/.test(e.message),
  );
  assert.throws(
    () => roll('[[T]]', { table: rejecting as unknown as NonNullable<RollOptions['table']> }),
    (e: unknown) => e instanceof TypeError && /use rollAsync/.test(e.message) && /table returned a Promise/.test(e.message),
  );
  // Inside a function, a Promise is a mistake of the program too, and reaches the caller.
  assert.throws(
    () => roll('repeat(2, x)', { resolve: rejecting as unknown as NonNullable<RollOptions['resolve']> }),
    (e: unknown) => e instanceof TypeError && /use rollAsync/.test(e.message),
  );
  assert.throws(() => tryRoll('x', { resolve: (() => later(1)) as unknown as NonNullable<RollOptions['resolve']> }), TypeError);
  await later(0);
  await later(0);
  assert.deepEqual(unhandled, []);
});

test('an abort leaves no rejection alone: neither the loaders that lose the race nor the ones that fail later', async () => {
  reset();
  const controller = new AbortController();
  // The loaders fail after the abort, and never before it, however slow the machine is.
  const lateFailure = (): Promise<never> =>
    new Promise((_resolve, reject) => controller.signal.addEventListener('abort', () => setTimeout(() => reject(new Error('late failure')), 10)));
  let asked = 0;
  const waiting = rollAsync('[[A]]+[[B]]+x', { signal: controller.signal, resolve: () => (asked++, lateFailure()), table: () => (asked++, lateFailure()) });
  await later(0);
  controller.abort(new Error('stop'));
  await assert.rejects(waiting, /stop/);
  assert.equal(asked, 3);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(unhandled, []);
});

// Corners ------------------------------------------------------------------------------

test('a name found late is asked for as the loader answers: at once, or by throwing, or with a rejection', async () => {
  reset();
  // The name is in the cell of a table, so only an attempt finds it. The loader answers at once.
  const tables = library({ T: [formulaCell('x+1')] });
  const asked = await rollAsync('[[T]]', { table: tables.async, resolve: () => 4 });
  assert.equal(asked.total, 5);
  assert.equal(asyncCounts.attempts, 1, 'a name that is not a Promise needs no wait');
  const boom = new Error('late and sync');
  await assert.rejects(
    rollAsync('[[T]]', {
      table: tables.async,
      resolve: () => {
        throw boom;
      },
    }),
    (e: unknown) => e === boom,
  );
  // The roll reaches a name that only an attempt finds, and its loader rejects.
  const late = new Error('late and rejected');
  await assert.rejects(rollAsync('[[T]]', { table: tables.async, resolve: () => later(undefined).then(() => Promise.reject(late)) }), (e: unknown) => e === late);
});

test('a function that goes on after the marker finds the loaders closed: the roll still waits, and gives the roll that is not asynchronous', async () => {
  reset();
  const functions = { add: { alt } };
  const tables = library({ T: [formulaCell('x')] });
  const known = names({ x: 5, y: 2 });
  const asked = await rollAsync('alt([[T]], y)+1', { random: random.seeded(2), functions, table: tables.async, resolve: known.async });
  same(asked, roll('alt([[T]], y)+1', { random: random.seeded(2), functions, table: tables.sync, resolve: known.sync }));
});

test('what the source threw is thrown again in the next attempt, and the source is not asked again', async () => {
  reset();
  const boom = new Error('the source broke');
  let calls = 0;
  const source = (): number => {
    calls++;
    throw boom;
  };
  const functions = { add: { alt } };
  // The function catches the error of the source, and goes on to a name that only an attempt finds.
  const outer: TableSource = { pick: () => formulaCell('x') };
  await assert.rejects(
    rollAsync('alt(1d6, [[Outer]])', { random: source, functions, table: () => later(outer), resolve: (name) => later(name === 'x' ? 5 : undefined) }),
    (e: unknown) => e === boom,
  );
  assert.ok(asyncCounts.attempts >= 2);
  assert.equal(calls, 1);
});

test('a signal that aborts between two waits stops the roll before the next attempt, and before the next wait', async () => {
  reset();
  const tables = library({ A: [formulaCell('[[B]]')], B: ['1'] });
  // `aborted` turns true at the read number `at`, as if it happened between two steps of the call.
  for (const at of [3, 4, 6]) {
    let reads = 0;
    const reason = new Error(`aborted at read ${at}`);
    const signal = { get aborted() { return ++reads >= at; }, reason, addEventListener() {}, removeEventListener() {} };
    await assert.rejects(rollAsync('[[A]]', { signal, table: tables.async }), (e: unknown) => e === reason, `read ${at}`);
  }
});

test('a Promise from `pick` is refused with a TypeError, and its rejection is handled', async () => {
  reset();
  const table = (): TableSource => ({ pick: (() => Promise.reject(new Error('nobody waits for this'))) as unknown as TableSource['pick'] });
  assert.throws(() => roll('[[T]]', { table }), (e: unknown) => e instanceof TypeError && /pick returned/.test(e.message));
  await later(0);
  assert.deepEqual(unhandled, []);
});

test('rollTotal gives the same number with detail none in the config, and with the asynchronous config', async () => {
  const engine = createEngine({ detail: 'none', random: random.seeded(3) });
  assert.equal(engine.rollTotal('3d6'), roll('3d6', { random: random.seeded(3) }).total);
  assert.equal((await engine.rollAsync('3d6', { random: random.seeded(3) })).dice.length, 0);
});
