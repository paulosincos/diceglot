/**
 * The door into the dice engine: `DiceEngine`, the default instance the loose
 * functions use, `configure` and `getConfig`. A program checks and rolls
 * formulas here and reads the result types from `index.ts`; nothing outside
 * `src/` imports a parser directly (`tests/boundary.test.ts` enforces it).
 *
 * A roll takes layers of configuration: the defaults of the package, the
 * global config (`configure`), the config of an instance and the one of the
 * call. The notation of the layers reads the formula with its parser, and the
 * evaluator rolls the tree; a saved formula is read with the parser of its own
 * notation, so one notation can use the saved formulas of the other.
 *
 * Nothing here is translated: a failure is a `DiceMessage`, with a code, its
 * values and the English text.
 */
import { hasDiceOrCall } from './ast.ts';
import { rollLoading } from './async.ts';
import { rollOutside } from './attempts.ts';
import type { RollInput } from './attempts.ts';
import type { Formula } from './ast.ts';
import { mergeConfig } from './config/merge.ts';
import { DEFAULT_SETTINGS, overlay } from './config/resolve.ts';
import type { AsyncRollOptions, MergeOptions, DiceConfig, RollOptions } from './config/types.ts';
import { validateConfig } from './config/validate.ts';
import { DiceError, isStackOverflow } from './errors.ts';
import { isFromProgram } from './evaluator/host.ts';
import { evaluateFormula } from './evaluator/index.ts';
import { message } from './messages.ts';
import { arrange, previewOf } from './parts/arrange.ts';
import { partsOf } from './parts/edit.ts';
import { Known } from './parts/known.ts';
import { readParts } from './parts/read.ts';
import type { DiceMessage } from './messages.ts';
import { detect, missingNotation, notationNamed } from './notations.ts';
import { readMain, readersOf } from './readers.ts';
import type { AbortSignalLike, Outcome, PartPreview, RollPart, Settings } from './types.ts';

/**
 * Why a formula could not be checked or rolled. `notation` is the notation that read it (`'auto'` already decided);
 * for a failure of the roll, and not of the reading, it is the one of the formula of the roll, even when the failure
 * came from a saved formula of another notation. `otherNotation` is set when the
 * notation of the call did not read the formula and the other one does, and
 * the formula has dice or a function: a program may suggest it. Dice of symbols
 * have no other notation to suggest.
 *
 * @category Rolling
 */
export type Failure = { ok: false; error: DiceMessage; notation: string; otherNotation?: string };

/**
 * What `check` gives: where the formula ends and the notation that read it, or why it cannot be read.
 *
 * @category Rolling
 */
export type CheckResult = { ok: true; end: number; notation: string } | Failure;

/**
 * What `tryRoll` gives: the outcome (`ok: true`), or why the formula cannot be rolled (`ok: false`).
 *
 * @category Rolling
 */
export type TryRollResult = Outcome | Failure;

/** How many times a call had to make `Settings` of its own. Only the tests use it: `index.ts` does not export it. */
export const engineCounts = { settings: 0 };

/** What an instance keeps: its config as merged, and the settings made from it once. */
interface State {
  config: Readonly<DiceConfig>;
  settings: Settings;
}
const states = new WeakMap<DiceEngine, State>();

function stateOf(engine: DiceEngine): State {
  const state = states.get(engine);
  if (!state) throw new TypeError('This is not a DiceEngine.');
  return state;
}

function checkOptions(options: MergeOptions | undefined): void {
  if (options === undefined) return;
  if (typeof options !== 'object' || options === null) throw new TypeError('The options must be an object.');
  validateConfig({ mode: options.mode }, true);
  for (const key of Object.keys(options)) if (key !== 'mode') throw new TypeError(`The options have an unknown key "${key}". The only key is: mode.`);
}

/**
 * The settings of one call.
 * Safeguard S27 (docs/safeguards.md): a call without options uses the settings of the instance as they are, with no merge, no check and no new object.
 */
function settingsFor(engine: DiceEngine, options: RollOptions | undefined, ofParts = false): Settings {
  const { settings } = stateOf(engine);
  if (options === undefined) return settings;
  // Safeguard S32 (docs/safeguards.md): `signal` belongs to `rollAsync`; a roll that is not asynchronous cannot be stopped, so it says so and does not take it in silence.
  if (typeof options === 'object' && options !== null && 'signal' in options) throw new TypeError('`signal` only works with rollAsync: a roll that is not asynchronous cannot be stopped.');
  validateConfig(options, true);
  if (options.redistribute !== undefined && !ofParts) throw new TypeError('`redistribute` only works with a list of parts (see edit): a formula in a text has no dice to give.');
  engineCounts.settings++;
  return overlay(options.mode === 'replace' ? DEFAULT_SETTINGS : settings, options);
}

/**
 * The settings with the notation of this formula decided: with `'auto'`, the one that knows it by its look, else the first. A
 * formula that is too long is not looked at. A roll with no notation is a mistake of the program.
 */
function concrete(formula: string, settings: Settings): Settings {
  const { notation, notations, limits } = settings;
  if (notations.length === 0) throw new TypeError(missingNotation(notation, notations));
  if (notation !== 'auto') return settings;
  return { ...settings, notation: formula.length <= limits.length ? detect(formula, notations) : notations[0].name };
}

/** Reads the formula of the roll. A stack that overflows in the parser is a formula that is too deep (Safeguard S22, docs/safeguards.md). */
function readTop(formula: string, settings: Settings): Formula {
  try {
    return readMain(formula, settings.notation, settings);
  } catch (e) {
    if (isStackOverflow(e)) throw new DiceError(message('tooDeep'));
    throw e;
  }
}

/** The failure of `formula` with the notation of the settings, and the other notation if it reads the formula and the formula has dice or a function. */
function failure(error: DiceError, formula: string, settings: Settings): Failure {
  const notation = settings.notation;
  // Safeguard S21 (docs/safeguards.md): a formula that is too long for this notation is too long for the other one too, so it is not read again.
  if (!notationNamed(notation, settings.notations).suggestsOthers || formula.length > settings.limits.length) return { ok: false, error: error.detail, notation };
  for (const other of settings.notations) {
    if (!other.canBeSuggested || other.name === notation) continue;
    try {
      const read = readMain(formula, other.name, settings, false);
      // Dice Roller reads `1d20 5` as `1d205`, and nobody who wrote a space there wants that die.
      if (/\d\s+\d/.test(formula.slice(0, read.end))) continue;
      if (hasDiceOrCall(read.node)) return { ok: false, error: error.detail, notation, otherNotation: other.name };
    } catch (e) {
      if (!(e instanceof DiceError) && !isStackOverflow(e)) throw e;
    }
  }
  return { ok: false, error: error.detail, notation };
}

/** Reads the formula of a roll that gives a failure: a failure of reading is the `Failure`, with the other notation that would read it. */
function readOrFail(formula: string, settings: Settings): Formula | Failure {
  try {
    return readTop(formula, settings);
  } catch (e) {
    // Only the formula of the roll gets the suggestion, never a saved formula used by name.
    if (e instanceof DiceError) return failure(e, formula, settings);
    throw e;
  }
}

/** Reads the formula of a roll that throws: a failure of reading is a `DiceError` with the other notation that would read it, when there is one. */
function readOrThrow(formula: string, settings: Settings): Formula {
  try {
    return readTop(formula, settings);
  } catch (e) {
    if (!(e instanceof DiceError)) throw e;
    const { otherNotation } = failure(e, formula, settings);
    throw otherNotation === undefined ? e : new DiceError(e.detail, otherNotation);
  }
}

/** What a call takes: a formula in a text, or a list of parts, which has the dice that fell before. */
type Given = string | readonly RollPart[];

/** A formula that is ready to roll, or the failure of reading it. */
type Ready = { input: RollInput } | { failure: Failure };

/** Reads what a call rolls. `detail` is the one of the call when it has its own. */
function prepare(formula: Given, given: Settings, options: RollOptions | undefined): RollInput {
  const id = options?.rollId ?? newRollId();
  if (typeof formula === 'string') return { formula, tree: readOrThrow(formula, given), settings: given, readers: readersOf(given), rollId: id };
  const read = readParts(formula, given, options?.notation !== undefined);
  const { settings } = read;
  return { formula: read.formula, tree: read.tree, settings, readers: readersOf(settings), rollId: id, known: new Known(arrange(read, options?.redistribute ?? 'samePart'), settings.notations, read.joined) };
}

/** The same for a call that does not throw. */
function prepareOrFail(formula: Given, given: Settings, options: RollOptions | undefined): Ready {
  if (typeof formula === 'string') {
    const tree = readOrFail(formula, given);
    if ('ok' in tree) return { failure: tree };
    return { input: { formula, tree, settings: given, readers: readersOf(given), rollId: options?.rollId ?? newRollId() } };
  }
  try {
    return { input: prepare(formula, given, options) };
  } catch (e) {
    if (e instanceof DiceError) return { failure: partsFailure(e, formula, given, options) };
    throw e;
  }
}

/** The failure of a list of parts. There is no other notation to suggest: its dice fell with this one. */
function partsFailure({ detail }: DiceError, parts: readonly RollPart[], { notation, notations }: Settings, options: RollOptions | undefined): Failure {
  const from = options?.notation === undefined ? parts.find((part) => part.rolled)?.rolled?.notation : undefined;
  return { ok: false, error: detail, notation: from ?? (notation === 'auto' ? notations[0].name : notation) };
}

/** The settings of a call that rolls, with the notation decided when it has a formula in a text; a list of parts decides it when it is read. */
function settingsOfCall(engine: DiceEngine, formula: Given, options: RollOptions | undefined): Settings {
  if (typeof formula === 'string') return concrete(formula, settingsFor(engine, options));
  if (!Array.isArray(formula)) throw new TypeError('The formula must be a text or a list of parts.');
  return settingsFor(engine, options, true);
}

let made = 0;

/** A new id for a roll that came with none. A count takes nothing from `random` or `Math.random`, so it changes no roll. */
function newRollId(): string {
  return `roll-${++made}`;
}

/**
 * Rolls a formula that was read, now: with dice from outside in attempts, and else in one go, with nothing of what the
 * attempts need.
 */
function rollNow(input: RollInput): Outcome {
  const { formula, tree, settings, readers, rollId } = input;
  // An average throws no dice.
  if ((settings.rollDice || input.known) && !settings.average) return rollOutside(input);
  return evaluateFormula(tree, formula, settings, readers.read, readers.readCell, null, rollId);
}

/** The failure of a roll that does not throw: a `DiceError` of the formula is a `Failure`, and anything else, a `DiceError` that the program threw included, is a mistake of the program (Safeguard S14, docs/safeguards.md). */
function failureOf(e: unknown, input: RollInput): Failure {
  if (e instanceof DiceError && !isFromProgram(e)) return { ok: false, error: e.detail, notation: input.settings.notation };
  throw e;
}

/** What an asynchronous roll takes from its options: the signal, and the settings of the rest. */
function asyncSettings(engine: DiceEngine, formula: Given, options: AsyncRollOptions | undefined): { settings: Settings; signal: AbortSignalLike | undefined } {
  const { signal, ...rest } = options ?? {};
  if (signal !== undefined && (typeof signal !== 'object' || signal === null || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) {
    throw new TypeError('signal must be an AbortSignal.');
  }
  const settings = settingsOfCall(engine, formula, options === undefined || Object.keys(rest).length === 0 ? undefined : rest);
  if (signal?.aborted) throw signal.reason;
  return { settings, signal };
}

/** The methods of `DiceEngine` that are tied to the instance. */
const METHODS = ['with', 'check', 'roll', 'rollTotal', 'tryRoll', 'rollAsync', 'tryRollAsync', 'edit', 'preview'] as const;

function bindMethods(engine: DiceEngine): void {
  const target = engine as unknown as Record<string, unknown>;
  for (const name of METHODS) target[name] = (engine[name] as (...args: unknown[]) => unknown).bind(engine);
}

/**
 * Rolls with layers of configuration. An instance keeps its own config; the one of a call goes over it.
 *
 * @category Rolling
 */
export class DiceEngine {
  /**
   * @param config - what this instance has over the defaults of the package. It does not take the global config.
   */
  constructor(config: DiceConfig = {}) {
    validateConfig(config);
    // Safeguard S50 (docs/safeguards.md): an instance starts from the defaults of the package, never from the global config.
    const merged = mergeConfig({}, config);
    states.set(this, { config: merged, settings: overlay(DEFAULT_SETTINGS, merged) });
    // The methods are tied to the instance, so `const { roll } = createEngine(config)` works.
    bindMethods(this);
  }

  /** The config of this instance, as given and merged; frozen (shallow). The defaults of the package are not in it. */
  // Safeguard S26 (docs/safeguards.md): what an instance gives back is frozen one level deep.
  get config(): Readonly<DiceConfig> {
    return stateOf(this).config;
  }

  /** A new instance with `config` over this one (or in its place, with `mode: 'replace'`). This instance does not change. */
  with(config: DiceConfig, options?: MergeOptions): DiceEngine {
    validateConfig(config);
    checkOptions(options);
    if (options?.mode === 'replace') return new DiceEngine(config);
    // The engine is made from the config that it gives back, so the two never say different things.
    return new DiceEngine(mergeConfig(stateOf(this).config, config));
  }

  /**
   * Validates `formula` without rolling it. `end` is where the formula ends and free text begins.
   *
   * @example
   * ```ts
   * const engine = createEngine({ notation: rpgdiceroller });
   * const result = engine.check('2d6+3 # to hit');
   * result.ok; // → true
   * if (result.ok) result.end; // → 5
   * ```
   */
  check(formula: string | readonly RollPart[], options?: RollOptions): CheckResult {
    const settings = settingsOfCall(this, formula, options);
    if (typeof formula !== 'string') {
      try {
        const read = readParts(formula, settings, options?.notation !== undefined);
        return { ok: true, end: read.tree.end, notation: read.settings.notation };
      } catch (e) {
        if (e instanceof DiceError) return partsFailure(e, formula, settings, options);
        throw e;
      }
    }
    try {
      return { ok: true, end: readTop(formula, settings).end, notation: settings.notation };
    } catch (e) {
      if (e instanceof DiceError) return failure(e, formula, settings);
      throw e;
    }
  }

  /**
   * Rolls `formula` and gives the `Outcome`. It throws a `DiceError` when the formula cannot be read or rolled; when
   * the other notation reads it, the error says so in `otherNotation`. `tryRoll` gives the failure instead of throwing.
   *
   * With `rollDice`, the roll is run again each time it needs dice from outside, so a function of the program may be called
   * more than once. All the runs together may use at most four times `limits.steps`.
   *
   * @example
   * ```ts
   * const engine = createEngine({ notation: rpgdiceroller, random: random.seeded(7) });
   * engine.roll('2d6+3').text; // → '2d6+3 = [6, 3]+3 = 12'
   * ```
   */
  roll(formula: string | readonly RollPart[], options?: RollOptions): Outcome {
    return rollNow(prepare(formula, settingsOfCall(this, formula, options), options));
  }

  /**
   * Rolls `formula` and gives the number it is worth. It throws a `DiceError`, with the code `notANumber` when the
   * result is a list, a text or a tally. It keeps no detail of the roll (`detail: 'none'`), so it is the cheap way to roll a large one.
   *
   * @example
   * ```ts
   * createEngine({ notation: rpgdiceroller }).rollTotal('2d6+3'); // a number from 5 to 15
   * ```
   */
  rollTotal(formula: string | readonly RollPart[], options?: RollOptions): number {
    // Safeguard S36 (docs/safeguards.md): only the number leaves, so nothing of the detail is made, whatever `detail` the config has.
    const base = settingsOfCall(this, formula, options);
    const settings: Settings = base.detail === 'none' ? base : { ...base, detail: 'none' };
    const { total } = rollNow(prepare(formula, settings, options));
    if (total === null) throw new DiceError(message('notANumber'));
    return total;
  }

  /**
   * Rolls `formula` and gives the `Outcome`, or the `Failure` when the formula cannot be read or rolled. It throws only
   * for a mistake of the program (a callback that throws, with a `DiceError` too, or a bad option).
   *
   * @example
   * ```ts
   * const result = createEngine({ notation: rpgdiceroller }).tryRoll('2d6+');
   * if (!result.ok) result.error.code; // → 'endsEarly'
   * ```
   */
  tryRoll(formula: string | readonly RollPart[], options?: RollOptions): TryRollResult {
    const ready = prepareOrFail(formula, settingsOfCall(this, formula, options), options);
    if ('failure' in ready) return ready.failure;
    const { input } = ready;
    try {
      return rollNow(input);
    } catch (e) {
      return failureOf(e, input);
    }
  }

  /**
   * Rolls `formula` and gives the `Outcome`, waiting for the names and the tables that `resolve` and `table` give as a
   * `Promise`, and for the dice of `rollDice`. It rejects with a `DiceError` when the formula cannot be read or rolled, with the error of a loader that
   * rejects (when the roll reaches it) and with `signal.reason` when `signal` aborts.
   *
   * The result is the one `roll` gives with the same loaders when they answer at once, and the random numbers are the
   * same, one draw each. The roll is run again each time it finds something that is not loaded, or needs dice from outside, so a function of the
   * program may be called more than once for the same roll. The abort is checked between the runs and while a loader
   * is awaited; it does not stop a run that is going. A roll that waits many times may fail with `tooManySteps`
   * where `roll` would not: all its runs together may use at most four times `limits.steps`.
   *
   * @example
   * ```ts
   * import { myNotation } from './my-notation.ts'; // a notation with tables
   * 
   * const engine = createEngine({ notation: myNotation, table: async () => ({ pick: () => ({ text: '1d8' }) }) });
   * const outcome = await engine.rollAsync('1d6+[[Weapons#Damage]]', { signal: AbortSignal.timeout(5000) });
   * outcome.dice.length; // → 2
   * ```
   */
  async rollAsync(formula: string | readonly RollPart[], options?: AsyncRollOptions): Promise<Outcome> {
    const { settings, signal } = asyncSettings(this, formula, options);
    return rollLoading(prepare(formula, settings, options), signal);
  }

  /**
   * Rolls `formula` like `rollAsync`, and gives the `Failure` where `rollAsync` rejects with a `DiceError`. A loader that
   * rejects, a callback that throws and an abort still reject: they are mistakes of the program, not of the formula.
   *
   * @example
   * ```ts
   * import { myNotation } from './my-notation.ts'; // a notation with tables
   * 
   * const engine = createEngine({ notation: myNotation, table: async () => undefined });
   * const result = await engine.tryRollAsync('[[Weapons#Damage]]');
   * if (!result.ok) result.error.code; // → 'tableNotLoaded'
   * ```
   */
  async tryRollAsync(formula: string | readonly RollPart[], options?: AsyncRollOptions): Promise<TryRollResult> {
    const { settings, signal } = asyncSettings(this, formula, options);
    const ready = prepareOrFail(formula, settings, options);
    if ('failure' in ready) return ready.failure;
    const { input } = ready;
    try {
      return await rollLoading(input, signal);
    } catch (e) {
      return failureOf(e, input);
    }
  }

  /**
   * The parts of a result, to change the roll and keep its dice: one for each term of the sum of its formula, with its sign,
   * its text and the dice that fell for it. Change `op` and `text`, add parts or take them out, and give the list to `roll`
   * (or to any other way of rolling), which rolls only what is missing. `outcome` does not change, and the parts are plain JSON.
   *
   * It takes a result with its `trace` (`detail: 'full'`), and reads the formula with the functions and the modifiers of
   * this engine. A `TypeError` says why a result cannot be edited.
   *
   * @example
   * ```ts
   * const engine = createEngine({ notation: rpgdiceroller });
   * const first = engine.roll('3d6+5');
   * const parts = engine.edit(first);
   * parts[1].text = '7';
   * engine.roll(parts).total === first.total! + 2; // → true
   * ```
   */
  edit(outcome: Outcome): RollPart[] {
    const { settings } = stateOf(this);
    return partsOf(
      outcome,
      settings.notations,
      ({ formula, notation }) => readOrThrow(formula, { ...settings, notation }),
      readersOf(settings).read,
      (parts, notation) => readParts(parts, { ...settings, notation }, true),
    );
  }

  /**
   * What a list of parts will do with its dice, and how many it will roll, without rolling any: one `PartPreview` for each
   * part. Give it the options the roll will have. It throws a `DiceError` for a text that cannot be read; the error of a
   * part has the code `part`, with its place.
   *
   * It does not ask `resolve`, `table` or `rollDice` for anything. A function of the program may be called, to see how many
   * times it rolls its arguments.
   *
   * @example
   * ```ts
   * const engine = createEngine({ notation: rpgdiceroller });
   * const parts = engine.edit(engine.roll('3d6+5'));
   * parts[0].text = '4d6';
   * engine.preview(parts)[0].dice.map((die) => die.state); // → ['kept', 'kept', 'kept', 'new']
   * ```
   */
  preview(parts: readonly RollPart[], options?: RollOptions): PartPreview[] {
    if (!Array.isArray(parts)) throw new TypeError('preview takes a list of parts (see edit).');
    const read = readParts(parts, settingsFor(this, options, true), options?.notation !== undefined);
    return previewOf(arrange(read, options?.redistribute ?? 'samePart'));
  }


}

/**
 * Same as `new DiceEngine(config)`. It does not take the global config: a library uses its own instance, so the config of an app never changes it.
 *
 * @example
 * ```ts
 * const engine = createEngine({ notation: rpgdiceroller, random: random.seeded(42) });
 * engine.roll('3d6').total; // → 9
 * const { roll } = engine; // the methods work on their own
 * roll('1d1').total; // → 1
 * ```
 * @category Configuration
 */
export function createEngine(config?: DiceConfig): DiceEngine {
  return new DiceEngine(config);
}

/** The instance the loose functions use, the one `configure` changes. */
let current = /* @__PURE__ */ new DiceEngine();

/**
 * Changes the global config, used by the loose functions. It goes over the one that is there; with `mode: 'replace'`, it
 * takes its place. Gives the config it had before, so a test or a host can put it back with `configure(before, { mode: 'replace' })`.
 *
 * @example
 * ```ts
 * const before = configure({ notation: rpgdiceroller, random: random.seeded(1) });
 * roll('1d20').total; // → 18
 * configure(before, { mode: 'replace' }); // put the old config back
 * ```
 * @category Configuration
 */
export function configure(config: DiceConfig, options?: MergeOptions): Readonly<DiceConfig> {
  // Safeguard S50 (docs/safeguards.md): `configure` gives back the config it replaced.
  const before = current.config;
  current = current.with(config, options);
  return before;
}

/**
 * The global config now; frozen (shallow).
 *
 * @example
 * ```ts
 * configure({ average: true });
 * getConfig().average; // → true
 * ```
 * @category Configuration
 */
export function getConfig(): Readonly<DiceConfig> {
  return current.config;
}

/**
 * Rolls `formula` with the global config and gives the `Outcome`. It throws a `DiceError` when it cannot.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * roll('2d6+3').text; // such as "2d6+3 = [4, 2]+3 = 9"
 * ```
 * @category Rolling
 */
export function roll(formula: string | readonly RollPart[], options?: RollOptions): Outcome {
  return current.roll(formula, options);
}

/**
 * Rolls `formula` with the global config and gives the number it is worth. It throws a `DiceError`, with the code
 * `notANumber` when the result is not one number.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * rollTotal('2d6+3'); // a number from 5 to 15
 * ```
 * @category Rolling
 */
export function rollTotal(formula: string | readonly RollPart[], options?: RollOptions): number {
  return current.rollTotal(formula, options);
}

/**
 * Rolls `formula` with the global config and gives the `Outcome`, or the `Failure` when it cannot be read or rolled.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const result = tryRoll('2d6+');
 * if (!result.ok) result.error.code; // → 'endsEarly'
 * ```
 * @category Rolling
 */
export function tryRoll(formula: string | readonly RollPart[], options?: RollOptions): TryRollResult {
  return current.tryRoll(formula, options);
}

/**
 * Rolls `formula` with the global config, waiting for the names and the tables that `resolve` and `table` give as a
 * `Promise`; see `DiceEngine.rollAsync`.
 *
 * @example
 * ```ts
 * import { myNotation } from './my-notation.ts'; // a notation with tables
 * 
 * configure({ notation: myNotation, table: async () => ({ pick: () => ({ text: '1d8' }) }) });
 * const outcome = await rollAsync('1d6+[[Weapons#Damage]]', { signal: AbortSignal.timeout(5000) });
 * outcome.dice.length; // → 2
 * ```
 * @category Rolling
 */
export function rollAsync(formula: string | readonly RollPart[], options?: AsyncRollOptions): Promise<Outcome> {
  return current.rollAsync(formula, options);
}

/**
 * Rolls `formula` like `rollAsync`, and gives the `Failure` where `rollAsync` rejects with a `DiceError`.
 *
 * @example
 * ```ts
 * import { myNotation } from './my-notation.ts'; // a notation with tables
 * 
 * configure({ notation: myNotation, table: async () => undefined });
 * const result = await tryRollAsync('[[Weapons#Damage]]');
 * if (!result.ok) result.error.code; // → 'tableNotLoaded'
 * ```
 * @category Rolling
 */
export function tryRollAsync(formula: string | readonly RollPart[], options?: AsyncRollOptions): Promise<TryRollResult> {
  return current.tryRollAsync(formula, options);
}

/**
 * Validates `formula` with the global config, without rolling it. What it gives is always an object, so look at `ok`:
 * `if (check(formula))` is always true.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * check('2d6+3').ok; // → true
 * const bad = check('2d6+');
 * if (!bad.ok) bad.error.code; // → 'endsEarly'
 * ```
 * @category Rolling
 */
export function check(formula: string | readonly RollPart[], options?: RollOptions): CheckResult {
  return current.check(formula, options);
}

/**
 * The parts of a result, to change the roll and keep its dice, with the global config; see `DiceEngine.edit`.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const parts = edit(roll('3d6+5'));
 * parts[1].text = '7';
 * parts.push({ text: '1d4' });
 * roll(parts).text; // the same 3d6, and a new d4
 * ```
 * @category Editing
 */
export function edit(outcome: Outcome): RollPart[] {
  return current.edit(outcome);
}

/**
 * What a list of parts will do with its dice, without rolling any, with the global config; see `DiceEngine.preview`.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const parts = edit(roll('3d6+5'));
 * parts[0].text = '2d6';
 * preview(parts)[0].dice.map((die) => die.state); // → ['kept', 'kept', 'discarded']
 * ```
 * @category Editing
 */
export function preview(parts: readonly RollPart[], options?: RollOptions): PartPreview[] {
  return current.preview(parts, options);
}
