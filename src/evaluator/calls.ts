/**
 * Calls a function of the registry. A function on a number (`floor`, `abs`)
 * works on every result. Any other gets its arguments unrolled and decides
 * when, and how many times, to roll each one; what it gives back is checked,
 * and the dice it received and did not give back are discarded.
 */
import { isMessage, message, textMessage } from '../messages.ts';
import type { DiceMessage } from '../messages.ts';
import type { Node } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { BUILT_IN } from '../functions/registry.ts';
import type { FunctionArg, FunctionContext, RollFunction, RolledDie, RolledItem, RollingFunction, ValueFunction } from '../functions/types.ts';
import type { ItemValue } from '../types.ts';
import { addCallSnippets } from './breakdown.ts';
import { discard } from './steps.ts';
import { MAX_DICE, MAX_RESULTS } from './types.ts';
import type { Die, EvalRequest, Evaluated, Run, Scope, Snippet } from './types.ts';
import { numberValue, numeric, uniqueDice } from './values.ts';

type CallNode = Extract<Node, { type: 'call' }>;

export const functionsOf = (request: EvalRequest): ReadonlyMap<string, RollFunction> => request.functions ?? BUILT_IN;

/**
 * The argument opened in parts, for `each` and `wild`. The rules are in `docs/syntax.md`, under `each(x)`.
 * `items` are the results of `ev` with the label of the argument.
 */
function partsOf(ev: Evaluated, items: RolledItem[]): RolledItem[] | null {
  if (items.length >= 2) return items;
  if (ev.elements) return ev.elements;
  const pool = ev.pool;
  if (!pool) return null;
  if (pool.parts === 'value') return items;
  if (pool.parts !== 'dice') return null;
  // One part per written die, with the extras of its explosions; it is worth the sum of the kept ones.
  const chains = new Map<Die, Die[]>();
  for (const die of ev.items[0].dice as readonly Die[]) {
    const head = die.from ?? die;
    const chain = chains.get(head);
    if (chain) chain.push(die);
    else chains.set(head, [die]);
  }
  return [...chains.values()]
    .filter((chain) => chain.some((die) => die.kept))
    .map((chain) => ({
      value: numberValue(chain.reduce((sum, die) => (die.kept ? sum + die.value : sum), 0)),
      dice: chain,
    }));
}

/** The value of a result a function gave, or null when it is not one. */
function checkedValue(value: Partial<ItemValue> & { items?: unknown }): ItemValue | null {
  if (value.kind === 'number' && typeof value.value === 'number' && Number.isFinite(value.value)) return numberValue(value.value);
  if (value.kind === 'text' && typeof value.text === 'string') return { kind: 'text', text: value.text };
  if (value.kind === 'tally' && Array.isArray(value.items)) {
    const tally: { symbol: string; count: number }[] = [];
    for (const entry of value.items as { symbol?: unknown; count?: unknown }[]) {
      if (typeof entry !== 'object' || entry === null || typeof entry.symbol !== 'string' || typeof entry.count !== 'number' || !Number.isFinite(entry.count)) return null;
      tally.push({ symbol: entry.symbol, count: entry.count });
    }
    return { kind: 'tally', items: tally };
  }
  return null;
}

/** What a function may return: one number, or one to MAX_RESULTS results made of the dice it received. */
function checked(result: unknown, received: ReadonlySet<RolledDie>): { items: RolledItem[]; notes: DiceMessage[] } | null {
  if (typeof result === 'number') {
    return Number.isFinite(result) ? { items: [{ value: numberValue(result), dice: [...received] }], notes: [] } : null;
  }
  if (typeof result !== 'object' || result === null) return null;
  const { items, notes = [] } = result as { items?: unknown; notes?: unknown };
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_RESULTS) return null;
  if (!Array.isArray(notes) || notes.some((note) => typeof note !== 'string' && !isMessage(note))) return null;
  const clean: RolledItem[] = [];
  for (const raw of items as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { value, dice, label, highlight } = raw as Partial<RolledItem> & { value?: Partial<ItemValue> & { items?: unknown } };
    if (typeof value !== 'object' || value === null) return null;
    const okValue = checkedValue(value);
    if (!okValue) return null;
    if (!Array.isArray(dice) || (dice as unknown[]).some((die) => !received.has(die as RolledDie))) return null;
    if (label !== undefined && typeof label !== 'string') return null;
    if (highlight !== undefined && highlight !== null && highlight !== 'max' && highlight !== 'min' && highlight !== 'mixed') return null;
    const item: RolledItem = { value: okValue, dice: [...(dice as RolledDie[])] };
    if (label !== undefined) item.label = label;
    if (highlight !== undefined) item.highlight = highlight;
    clean.push(item);
  }
  return { items: clean, notes: (notes as (string | DiceMessage)[]).map((note) => (typeof note === 'string' ? textMessage(note) : note)) };
}

/** A calculation on a number: it goes on working for every result, and inside a group. */
function callMapped(fn: ValueFunction, node: CallNode, scope: Scope): Evaluated {
  const map = (value: number): number => {
    const mapped = fn.map(value);
    if (!Number.isFinite(mapped)) throw new DiceError(message('notFinite'));
    return mapped;
  };
  const arg = node.args[0];
  const inner = scope.run.evaluate(arg.expr, scope);
  const pool = inner.pool;
  return {
    items: inner.items.map((item) => {
      const mapped: RolledItem = { ...item, value: numberValue(map(numeric(item))) };
      const label = arg.label ?? item.label;
      if (label !== undefined) mapped.label = label;
      return mapped;
    }),
    pool: pool && { terms: pool.terms, total: (one) => map(pool.total(one)), parts: pool.parts === 'value' ? 'value' : null },
  };
}

/** What a call collects while its function rolls the arguments. */
interface Rolling {
  /** The dice of every roll of an argument, which the function must give back or lose. */
  readonly received: Set<RolledDie>;
  /** The snippets of each roll of each argument. */
  readonly rollings: Snippet[][][];
}

/** The arguments as the function sees them: each one is rolled when the function asks, and every roll counts as a die. */
function functionArgs(node: CallNode, scope: Scope, rolling: Rolling): FunctionArg[] {
  const { run } = scope;
  const { name } = node;
  /** One more roll of the argument at `index`, with a list of snippets of its own. */
  const rollArg = (index: number): Evaluated => {
    if (++run.rolled > MAX_DICE) throw new DiceError(message('tooManyDice', { max: MAX_DICE }));
    const snippets: Snippet[] = [];
    rolling.rollings[index].push(snippets);
    return run.evaluate(node.args[index].expr, { ...scope, snippets }, true);
  };
  return node.args.map((arg, index) => {
    const given: FunctionArg = {
      text: scope.text.slice(arg.start, arg.end),
      roll: () => {
        const ev = rollArg(index);
        const items = ev.items.map((item) => {
          const label = arg.label ?? item.label;
          return label === undefined ? item : { ...item, label };
        });
        for (const die of uniqueDice(items.map((item) => item.dice))) rolling.received.add(die);
        return { items, parts: partsOf(ev, items) };
      },
      integer: (min, max) => {
        const ev = rollArg(index);
        if (ev.items.length !== 1) throw new DiceError(message('listHere'));
        const value = run.average ? Math.round(numeric(ev.items[0])) : numeric(ev.items[0]);
        if (!Number.isInteger(value) || value < min || value > max) {
          throw new DiceError(message('argInteger', { index: index + 1, name, min, max }));
        }
        return value;
      },
    };
    if (arg.label !== undefined) given.label = arg.label;
    return given;
  });
}

/** What the function may do besides its arguments. The faces it rolls by itself go to `thrown`. */
function functionContext(scope: Scope, thrown: number[]): FunctionContext {
  const { run } = scope;
  return {
    average: run.average,
    rollDie: (faces) => {
      if (!Number.isInteger(faces) || faces < 1) throw new DiceError(message('noFaces'));
      if (++run.rolled > MAX_DICE) throw new DiceError(message('tooManyDice', { max: MAX_DICE }));
      const face = 1 + Math.floor(run.random() * faces);
      thrown.push(face);
      return face;
    },
    fail: (given) => {
      throw new DiceError(given);
    },
  };
}

/** Runs the function and checks what it gave back. */
function runFunction(fn: RollingFunction, node: CallNode, run: Run, args: FunctionArg[], ctx: FunctionContext, received: ReadonlySet<RolledDie>): { items: RolledItem[]; notes: DiceMessage[] } {
  const { name } = node;
  let result: unknown;
  try {
    result = fn.evaluate(args, ctx);
  } catch (e) {
    // A bad random number is a mistake of the program, not of the function.
    if (run.badRandom) throw run.badRandom;
    // A table that is not loaded stops the roll, even if the function turned its error into another one.
    if (run.notLoaded) throw run.notLoaded;
    // Our own errors, and the ones of ctx.fail, are already readable; anything else is a defect of the function.
    if (e instanceof DiceError) throw e;
    throw new DiceError(message('functionFailed', { name, message: e instanceof Error ? e.message : String(e) }));
  }
  if (run.badRandom) throw run.badRandom;
  // A function may catch the error of a table that is not loaded, and give a result anyway.
  if (run.notLoaded) throw run.notLoaded;
  const invalid = new DiceError(message('functionResult', { name }));
  // An async function gives a Promise: it is refused, and its failure must not go unhandled.
  if (typeof (result as { then?: unknown } | null)?.then === 'function') {
    (result as Promise<unknown>).then(undefined, () => undefined);
    throw invalid;
  }
  const returned = checked(result, received);
  if (!returned) throw invalid;
  return returned;
}

export function call(node: CallNode, scope: Scope): Evaluated {
  const { run } = scope;
  const fn = functionsOf(run.request).get(node.name);
  if (!fn) throw new DiceError(message('unknownFunction', { name: node.name, pos: node.start + 1 }));
  if ('map' in fn) return callMapped(fn, node, scope);

  // The arguments are not rolled yet: the function decides when, and how many times.
  const rolling: Rolling = { received: new Set<RolledDie>(), rollings: node.args.map(() => []) };
  const thrown: number[] = [];
  const args = functionArgs(node, scope, rolling);
  const returned = runFunction(fn, node, run, args, functionContext(scope, thrown), rolling.received);

  // A die the function rolled and did not give back is a die it did not use.
  const used = new Set<RolledDie>();
  for (const item of returned.items) for (const die of item.dice) used.add(die);
  discard([...rolling.received].filter((die) => !used.has(die)) as Die[]);
  for (const note of returned.notes) if (!run.notes.some((known) => known.text === note.text)) run.notes.push(note);

  addCallSnippets(scope, node, rolling.rollings, thrown);

  const [first] = returned.items;
  const single = returned.items.length === 1 && first.value.kind === 'number' ? first.value.value : null;
  return {
    items: returned.items,
    pool: single === null ? null : { terms: [], total: () => single, parts: 'value' },
  };
}
