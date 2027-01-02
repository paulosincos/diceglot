/**
 * Calls a function of the registry. A function on a number (`floor`, `abs`)
 * works on every result. Any other gets its arguments unrolled and decides
 * when, and how many times, to roll each one; what it gives back is checked,
 * and the dice it received and did not give back are discarded.
 */
import { isMessage, message, textMessage } from '../messages.ts';
import type { DiceMessage } from '../messages.ts';
import type { FormulaNode } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { FunctionArg, FunctionContext, RolledDie, RolledItem, RollingFunction, ValueFunction } from '../functions/types.ts';
import type { ItemValue } from '../types.ts';
import { resolveName } from './host.ts';
import { addCallSnippets } from './breakdown.ts';
import type { Shown } from './breakdown.ts';
import { asDiceError, refusePromise } from './custom.ts';
import { functionDice, withPlan } from './outside.ts';
import { nodeValue } from './result.ts';
import { discard } from './steps.ts';
import { branch, callTrace, deeper, IN_CALL, NOT_IN_TREE, nothingRead, omitted, refsOf, textIndex } from './trace.ts';
import type { ArgTrace, AskedName, Branch } from './trace.ts';
import type { Die, Evaluated, Pool, Run, Scope, Snippet, Unit } from './types.ts';
import { addNote, fixedTotal, numberValue, numeric, spendSteps, uniqueDice } from './values.ts';

type CallNode = Extract<FormulaNode, { type: 'call' }>;

/** The parts of an argument, each with a die that was written before the extras of its explosions: a notation may sort the dice. */
function partsOf(ev: Evaluated, items: RolledItem[]): RolledItem[] | null {
  const parts = opened(ev, items);
  if (parts === null) return null;
  return parts.map((part) => {
    const dice = part.dice as readonly Die[];
    const at = dice.findIndex((die) => die.from === null);
    return at <= 0 ? part : { ...part, dice: [dice[at], ...dice.slice(0, at), ...dice.slice(at + 1)] };
  });
}

/**
 * The argument opened in parts, for `each` and `wild`. The rules are in `docs/guides/what-the-engine-does.md`, under "The parts that each opens".
 * `items` are the results of `ev` with the label of the argument.
 */
function opened(ev: Evaluated, items: RolledItem[]): RolledItem[] | null {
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
      value: numberValue(chain.reduce((sum, die) => (die.kept ? sum + (die.minus ? -die.value : die.value) : sum), 0)),
      dice: chain,
    }));
}

/**
 * A text that a function gave. Safeguard S20 (docs/safeguards.md): it is as long as the breakdown may be, and no longer, as
 * the text of a cell is.
 */
function within(max: number, text: string): string {
  if (text.length > max) throw new DiceError(message('tooMuchOutput', { max }));
  return text;
}

/** The value of a result a function gave, or null when it is not one. */
function checkedValue(value: Partial<ItemValue> & { items?: unknown }, output: number): ItemValue | null {
  if (value.kind === 'number' && typeof value.value === 'number' && Number.isFinite(value.value)) return numberValue(value.value);
  if (value.kind === 'text' && typeof value.text === 'string') return { kind: 'text', text: within(output, value.text) };
  if (value.kind === 'tally' && Array.isArray(value.items)) {
    const tally: { symbol: string; count: number }[] = [];
    for (const entry of value.items as { symbol?: unknown; count?: unknown }[]) {
      if (typeof entry !== 'object' || entry === null || typeof entry.symbol !== 'string' || typeof entry.count !== 'number' || !Number.isFinite(entry.count)) return null;
      tally.push({ symbol: within(output, entry.symbol), count: entry.count });
    }
    return { kind: 'tally', items: tally };
  }
  return null;
}

// Safeguard S59 (docs/safeguards.md): the return of a function is checked: a number or one to 100 results made of the dice it received.
// Safeguard S2 (docs/safeguards.md): a function gives at most 100 results by default (`limits.results`).
/** What a function may return: one number, or one to `limits.results` results made of the dice it received, which it may not change. */
function checked(result: unknown, received: Received, { results: maxResults, output }: Run['limits']): { items: RolledItem[]; notes: DiceMessage[] } | null {
  for (const [die, { value, kept }] of received) if (die.value !== value || die.kept !== kept) return null;
  if (typeof result === 'number') {
    return Number.isFinite(result) ? { items: [{ value: numberValue(result), dice: [...received.keys()] }], notes: [] } : null;
  }
  if (typeof result !== 'object' || result === null) return null;
  const { items, notes = [] } = result as { items?: unknown; notes?: unknown };
  if (!Array.isArray(items) || items.length < 1) return null;
  if (items.length > maxResults) throw new DiceError(message('tooManyResults', { max: maxResults }));
  if (!Array.isArray(notes) || notes.some((note) => typeof note !== 'string' && !isMessage(note))) return null;
  const clean: RolledItem[] = [];
  for (const raw of items as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { value, dice, label, highlight } = raw as Partial<RolledItem> & { value?: Partial<ItemValue> & { items?: unknown } };
    if (typeof value !== 'object' || value === null) return null;
    const okValue = checkedValue(value, output);
    if (!okValue) return null;
    if (!Array.isArray(dice) || (dice as unknown[]).some((die) => !received.has(die as RolledDie))) return null;
    if (label !== undefined && typeof label !== 'string') return null;
    if (highlight !== undefined && highlight !== null && highlight !== 'max' && highlight !== 'min' && highlight !== 'mixed') return null;
    const item: RolledItem = { value: okValue, dice: [...(dice as RolledDie[])] };
    if (label !== undefined) item.label = within(output, label);
    if (highlight !== undefined) item.highlight = highlight;
    clean.push(item);
  }
  return { items: clean, notes: (notes as (string | DiceMessage)[]).map((note) => (typeof note === 'string' ? textMessage(within(output, note)) : (within(output, note.text), note))) };
}

/**
 * The calculation of a function, checked. What it throws and what it gives have the rules of any other function:
 * Safeguard S9, Safeguard S14 and Safeguard S59 (docs/safeguards.md). Outside `callMapped`, so it holds no tree (Safeguard S23).
 */
function checkedMap(fn: ValueFunction, name: string, run: Run): (value: number) => number {
  return (value) => {
    let mapped: unknown;
    try {
      mapped = fn.map(value);
      refusePromise(name, mapped);
    } catch (e) {
      throw asDiceError(run, name, e);
    }
    if (typeof mapped !== 'number') throw new DiceError(message('functionResult', { name }));
    if (!Number.isFinite(mapped)) throw new DiceError(message('notFinite'));
    return mapped;
  };
}

/** A calculation on a number: it goes on working for every result, and inside a group. */
function callMapped(fn: ValueFunction, node: CallNode, scope: Scope, level: number, traced: boolean): Evaluated {
  const map = checkedMap(fn, node.name, scope.run);
  const arg = node.args[0];
  const inner = scope.run.evaluate(arg.expr, withPlan(scope, arg.expr), false, deeper(level, IN_CALL));
  const pool = inner.pool;
  const items = inner.items.map((item) => {
    const mapped: RolledItem = { ...item, value: numberValue(map(numeric(item))) };
    const label = arg.label ?? item.label;
    if (label !== undefined) mapped.label = label;
    return mapped;
  });
  const nodes = 1 + inner.nodes;
  const trace = traced ? callTrace(node.start, node.end, nodeValue(items), node.name, [{ start: arg.start, end: arg.end, label: arg.label, evaluations: [branch(inner)], omitted: 0 }], []) : null;
  if (!pool) return { items, pool: null, trace, nodes };
  // Safeguard S23 (docs/safeguards.md): with no unit a group could discard, the total is a fixed value, and no closure holds the tree.
  return { items, pool: { terms: pool.terms, total: pool.terms.length === 0 ? fixedTotal(numeric(items[0])) : mappedTotal(map, pool), parts: pool.parts === 'value' ? 'value' : null }, trace, nodes };
}

/** The total of a calculation on a number that a group may still change. Outside `callMapped`, so it holds only the pool (Safeguard S23, docs/safeguards.md). */
function mappedTotal(map: (value: number) => number, pool: Pool): (one?: Unit) => number {
  return (one) => map(pool.total(one));
}

/** What a call collects for the trace of one argument: the evaluations that are part of the tree, how many others there were, and the nodes of them. */
interface ArgSlot extends ArgTrace {
  /** The evaluations that are part of the tree so far. */
  seen: number;
  nodes: number;
}

/** The dice that a function received, with what each one counted then. */
type Received = Map<RolledDie, Pick<RolledDie, 'value' | 'kept'>>;

const receiveDie = (received: Received, die: RolledDie): void => void received.set(die, { value: die.value, kept: die.kept });

/** What a call collects while its function rolls the arguments. */
interface Rolling {
  /** The dice of every roll of an argument, which the function must give back or lose. */
  readonly received: Received;
  /** The snippets of each roll of each argument. */
  readonly rollings: Snippet[][][];
  /** The trace of each argument; null when the roll keeps none of this call. */
  readonly traces: ArgSlot[] | null;
  /** The dice the function rolled by itself, for the trace. */
  readonly made: Die[];
  /** The names the function asked for, for the trace; null when the roll keeps none of this call. */
  readonly names: Map<string, AskedName> | null;
  /** Did it ask for more names than the trace has room for? Then the trace leaves the call out. */
  tooManyNames: boolean;
}

/** The arguments as the function sees them: each one is rolled when the function asks, and every roll counts as a die. */
function functionArgs(node: CallNode, scope: Scope, rolling: Rolling, level: number, traced: boolean): FunctionArg[] {
  const { run } = scope;
  const { name } = node;
  /** One more roll of the argument at `index`, with a list of snippets of its own. */
  const rollArg = (index: number): Evaluated => {
    // Safeguard S1 (docs/safeguards.md): each argument rolled counts as a die.
    if (++run.rolled > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
    const snippets: Snippet[] = [];
    rolling.rollings[index].push(snippets);
    // Safeguard S52 (docs/safeguards.md): only the first `limits.results` evaluations of an argument are part of the tree; the others are only counted.
    const trace = rolling.traces?.[index];
    const inTree = trace !== undefined && trace.seen < run.limits.results;
    const first = run.nextThrown;
    let evaluated: Evaluated;
    try {
      evaluated = run.evaluate(node.args[index].expr, withPlan({ ...scope, snippets }, node.args[index].expr), true, inTree ? deeper(level, IN_CALL) : NOT_IN_TREE);
    } catch (e) {
      // Safeguard S66 (docs/safeguards.md): the dice that were asked for ahead and are not rolled keep no number of another one.
      run.outside?.failed(first, run.nextThrown);
      throw e;
    }
    if (trace) {
      if (!inTree) {
        trace.omitted++;
      } else {
        trace.seen++;
        trace.nodes += evaluated.nodes;
        if (traced) trace.evaluations.push(branch(evaluated));
      }
    }
    return evaluated;
  };
  return node.args.map((arg, index) => {
    /** Rolls the argument, and the function has its dice from here on. */
    const receive = (): { ev: Evaluated; items: RolledItem[] } => {
      const ev = rollArg(index);
      const items = ev.items.map((item) => {
        const label = arg.label ?? item.label;
        return label === undefined ? item : { ...item, label };
      });
      for (const die of uniqueDice(items.map((item) => item.dice))) receiveDie(rolling.received, die);
      return { ev, items };
    };
    const given: FunctionArg = {
      text: scope.text.slice(arg.start, arg.end),
      roll: () => {
        const { ev, items } = receive();
        return { items, parts: partsOf(ev, items) };
      },
      number: () => {
        const { items } = receive();
        if (items.length !== 1) throw new DiceError(message('listHere'));
        return { value: numeric(items[0]), item: items[0] };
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

/** The numbers on the faces of a die that a function throws, or how many it has; checked. */
function facesOf(faces: unknown): number | readonly number[] {
  const list = Array.isArray(faces);
  if (list ? faces.length < 1 || !(faces as unknown[]).every(Number.isFinite) : !Number.isInteger(faces) || (faces as number) < 1) throw new DiceError(message('noFaces'));
  return list ? Object.freeze([...(faces as number[])]) : (faces as number);
}

/**
 * Keeps a name that the function asked for, for the trace. Safeguard S28 (docs/safeguards.md): each one counts as a node.
 * Safeguard S31 (docs/safeguards.md): the names, their formulas and their errors have, in the whole roll, as many characters as a
 * breakdown may have. A formula counts each time, because an edit writes it for each name.
 */
function askedFor(run: Run, rolling: Rolling, { name, value, error }: Omit<AskedName, 'formula'>, saved: { formula: string; notation: string } | null): void {
  const { names } = rolling;
  if (!names || rolling.tooManyNames || names.has(name)) return;
  const size = name.length + (saved?.formula.length ?? 0) + (error?.length ?? 0);
  if (run.traceCount >= run.limits.traceNodes || run.asked + size > run.limits.output) {
    rolling.tooManyNames = true;
    return;
  }
  run.traceCount++;
  run.asked += size;
  names.set(name, { name, value, formula: saved && { text: textIndex(run, saved.formula), notation: saved.notation }, error });
}

/** What the function may do besides its arguments. The dice it rolls by itself go to `thrown`, and the ones that it can drop to `received` too. */
function functionContext(scope: Scope, thrown: Shown[], rolling: Rolling): FunctionContext {
  const { run } = scope;
  const { made, received } = rolling;
  /** Dice that count in the limits, thrown together. */
  const throwAll = (dice: readonly (number | readonly number[])[]): { face: number; thrownId: number | null }[] => {
    for (let i = 0; i < dice.length; i++) {
      // Safeguard S1 (docs/safeguards.md): each argument rolled counts as a die.
      if (++run.rolled > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
      // Safeguard S19 (docs/safeguards.md): each repeat is a step of work.
      spendSteps(run);
    }
    return functionDice(run, dice).map(({ number, thrownId }, i) => {
      const faces = dice[i];
      return { face: typeof faces === 'number' ? 1 + Math.floor(number * faces) : faces[Math.floor(number * faces.length)], thrownId };
    });
  };
  const dieOf = (faces: number | readonly number[], face: number, thrownId: number | null): Die => {
    const [min, max] = typeof faces === 'number' ? [1, faces] : [Math.min(...faces), Math.max(...faces)];
    const die: Die = { id: 0, rolls: [], min, max, value: face, natural: face, kept: true, counted: false, minus: false, from: null, thrownIds: null, marks: '', good: false, bad: false };
    if (typeof faces !== 'number') die.faces = faces;
    if (run.tracking) {
      die.id = run.nextDie++;
      die.rolls = [face];
      die.thrownIds = thrownId === null ? [] : [thrownId];
      run.functionDice.push(die);
      made.push(die);
    }
    return die;
  };
  return {
    average: run.average,
    limits: run.limits,
    rollDie: (faces) => {
      if (!Number.isInteger(faces) || faces < 1) throw new DiceError(message('noFaces'));
      const [{ face, thrownId }] = throwAll([faces]);
      thrown.push({ value: face, marks: '' });
      if (run.tracking) dieOf(faces, face, thrownId);
      return face;
    },
    throwDice: (given) => {
      if (given.length > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
      const faces = given.map(facesOf);
      return throwAll(faces).map(({ face, thrownId }, i) => {
        const die = dieOf(faces[i], face, thrownId);
        thrown.push(die);
        receiveDie(received, die);
        return die;
      });
    },
    resolve: (name) => {
      // Safeguard S19 (docs/safeguards.md): each name asked for is a step of work.
      spendSteps(run);
      const found = resolveName(run, name, true);
      const value = typeof found === 'number' ? (found === 0 ? 0 : found) : null;
      const error = typeof found === 'object' && 'error' in found ? found.error : null;
      const saved = typeof found === 'object' && !('error' in found) ? found : null;
      let wrong: DiceMessage | null = null;
      if (value !== null && !Number.isFinite(value)) wrong = message('notFinite');
      // Safeguard S5 (docs/safeguards.md): the function is going to read it, so it has the length of any other formula.
      if (saved && saved.formula.length > run.limits.length) wrong = message('savedFormula', { name, message: message('tooLong', { max: run.limits.length }) });
      // Safeguard S66 (docs/safeguards.md): an edit has to know when a name is not what it was, also when it had nothing, and
      // before an error that the function may catch. The trace does not have a name with such an error.
      run.outside?.saw('name', wrong ? [name, wrong.code, null] : value !== null ? [name, value] : saved ? [name, saved.formula, saved.notation] : nothingRead(name, error));
      if (wrong) throw new DiceError(wrong);
      askedFor(run, rolling, { name, value, error }, saved);
      return found;
    },
    fail: (given) => {
      throw new DiceError(given);
    },
  };
}

/** Runs the function and checks what it gave back. */
function runFunction(fn: RollingFunction, node: CallNode, run: Run, args: FunctionArg[], ctx: FunctionContext, received: Received): { items: RolledItem[]; notes: DiceMessage[] } {
  const { name } = node;
  let returned: ReturnType<typeof checked>;
  try {
    const result: unknown = fn.evaluate(args, ctx);
    refusePromise(name, result);
    returned = checked(result, received, run.limits);
  } catch (e) {
    // Safeguard S12 (docs/safeguards.md): a bad random number is an error of the host, and it reaches the user too.
    throw asDiceError(run, name, e);
  }
  // A function may catch the error of the host and give a result anyway.
  // Safeguard S14 (docs/safeguards.md): the error of the host reaches the caller as it is, even through a function.
  if (run.hostError) throw run.hostError.error;
  // A function may catch the error of a table that is not loaded, and give a result anyway.
  // Safeguard S49 (docs/safeguards.md): a table that is not loaded stops the roll even inside a function.
  if (run.notLoaded) throw run.notLoaded;
  if (!returned) throw new DiceError(message('functionResult', { name }));
  return returned;
}

/** The slot of an argument of a call, for the trace. */
function argSlot(arg: CallNode['args'][number]): ArgSlot {
  return { start: arg.start, end: arg.end, label: arg.label, evaluations: [], omitted: 0, seen: 0, nodes: 0 };
}

/** Makes the node of the trace of a call. Outside `call`, so it holds only what the node needs (Safeguard S30, docs/safeguards.md). */
function callNode(node: CallNode, items: readonly RolledItem[], traces: readonly ArgSlot[], made: readonly Die[], names: readonly AskedName[]): Branch {
  return callTrace(node.start, node.end, nodeValue(items), node.name, traces, refsOf(made), names);
}

export function call(node: CallNode, scope: Scope, level: number, traced: boolean): Evaluated {
  const { run } = scope;
  const fn = (scope.rules.functions ?? run.settings.functions).get(node.name);
  if (!fn) throw new DiceError(message('unknownFunction', { name: node.name, pos: node.start + 1 }));
  if ('map' in fn) return callMapped(fn, node, scope, level, traced);

  // The arguments are not rolled yet: the function decides when, and how many times.
  const traces = run.tracing && level !== NOT_IN_TREE ? node.args.map(argSlot) : null;
  const rolling: Rolling = { received: new Map(), rollings: node.args.map(() => []), traces, made: [], names: traced && traces ? new Map() : null, tooManyNames: false };
  const thrown: Shown[] = [];
  const args = functionArgs(node, scope, rolling, level, traced);
  const returned = runFunction(fn, node, run, args, functionContext(scope, thrown, rolling), rolling.received);

  // A die the function rolled and did not give back is a die it did not use.
  const used = new Set<RolledDie>();
  for (const item of returned.items) for (const die of item.dice) used.add(die);
  discard([...rolling.received.keys()].filter((die) => !used.has(die)) as Die[]);
  for (const note of returned.notes) addNote(run, note);

  addCallSnippets(scope, node, rolling.rollings, thrown);

  const [first] = returned.items;
  const single = returned.items.length === 1 && first.value.kind === 'number' ? first.value.value : null;
  const nodes = 1 + (traces ? traces.reduce((sum, slot) => sum + slot.nodes, 0) : 0);
  return {
    items: returned.items,
    pool: single === null ? null : { terms: [], total: () => single, parts: 'value' },
    trace: !traces || !rolling.names ? null : rolling.tooManyNames ? omitted(nodes) : callNode(node, returned.items, traces, rolling.made, [...rolling.names.values()]),
    nodes,
  };
}
