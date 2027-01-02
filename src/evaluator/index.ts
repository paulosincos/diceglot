import { calculate } from '../arith.ts';
import { message, textMessage } from '../messages.ts';
import type { Formula, FormulaNode } from '../ast.ts';
import { DiceError, isStackOverflow } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import { NOT_LOADED } from '../types.ts';
import type { DieTrace, Highlight, Outcome, Settings } from '../types.ts';
import { addNumberSnippet, render } from './breakdown.ts';
import { call } from './calls.ts';
import { rollDice } from './dice.ts';
import { fromProgram, keepHostError, resolveName, stopForLoad } from './host.ts';
import { rollGroup } from './groups.ts';
import { commonHighlight, highlightAll, joinHighlights } from './highlight.ts';
import { rollInline } from './inline.ts';
import { withPlan } from './outside.ts';
import type { Outside } from './outside.ts';
import { nodeValue, resultItems, valueOfItems } from './result.ts';
import { insideKey, rollSaved, tooDeepIn } from './saved.ts';
import { commentOf, lineOf, totalOf, totalsOf, valueText } from './summary.ts';
import { rollSymbols } from './symbols.ts';
import { rollTable } from './tables.ts';
import { branch, chainTrace, deeper, enter, REACH, formulaTrace, nameTrace, nothingRead, numberTrace, omitted, parenTrace, textIndex, unaryTrace } from './trace.ts';
import type { Branch, Link } from './trace.ts';
import type { Die, Evaluated, Pool, ReadCell, ReadFormula, Run, Scope, Unit } from './types.ts';
import { addNote, chargeRead, fixedTotal, numberValue, numeric, plainNumber, spendSteps } from './values.ts';

export type { Outside, Work } from './outside.ts';
export type { ReadCell, ReadFormula } from './types.ts';

/**
 * `alone`: nothing around the node needs it to be a single value, so a saved formula needs no parentheses. `level` is
 * the level of the node in the trace (the root is 1), or 0 when the node is not part of the tree.
 */
function evaluate(node: FormulaNode, scope: Scope, alone = false, level = 0): Evaluated {
  const { run } = scope;
  // Safeguard S19 (docs/safeguards.md): every node worked out is one step.
  spendSteps(run);
  if (run.outside !== null) run.outside.enter(node, run.nextDie);
  // Safeguard S28 (docs/safeguards.md): the node is part of the tree, or it is left out, here and now.
  const traced = run.tracing && enter(run, level, REACH[node.type]);
  switch (node.type) {
    case 'number': {
      const evaluated = plainNumber(node.value);
      if (traced) evaluated.trace = numberTrace(node.start, node.end, numberValue(node.value));
      return evaluated;
    }
    case 'paren':
      return paren(node, scope, level, traced);
    case 'sign':
      return signed(node, scope, level, traced);
    case 'binary':
      return binary(node, scope, level, traced);
    case 'dice':
      return rollDice(node, scope, level, traced);
    case 'group':
      return rollGroup(node, scope, level, traced);
    case 'symbols':
      return rollSymbols(node, scope, traced);
    case 'table':
      return rollTable(node, scope, alone, level, traced);
    case 'inline':
      return rollInline(node, scope, level, traced);
    case 'name':
      return rollName(node, scope, alone, level, traced);
    default:
      return call(node, scope, level, traced);
  }
}

// Calculations

/** The total of a negation that a group may still change. Outside `negate`, so it holds only the pool (Safeguard S23, docs/safeguards.md). */
function negatedTotal(pool: Pool): (one?: Unit) => number {
  return (one) => -pool.total(one);
}

/** `(expr)`: the value is the one inside, and it is no longer a calculation that needs parentheses around it. */
function paren(node: Extract<FormulaNode, { type: 'paren' }>, scope: Scope, level: number, traced: boolean): Evaluated {
  const inner = evaluate(node.expr, scope, true, deeper(level, 1));
  return { ...inner, compound: false, trace: traced ? parenTrace(node.start, node.end, nodeValue(inner.items), branch(inner)) : null, nodes: 1 + inner.nodes };
}

/** The node of a sign. Outside `negate`, so it holds only what the node needs (Safeguard S30, docs/safeguards.md). */
function unaryNode(node: Extract<FormulaNode, { type: 'sign' }>, items: Evaluated['items'], inner: Evaluated): Branch {
  return unaryTrace(node.start, node.end, nodeValue(items), node.sign, branch(inner));
}

function signed(node: Extract<FormulaNode, { type: 'sign' }>, scope: Scope, level: number, traced: boolean): Evaluated {
  const inner = evaluate(node.expr, scope, false, deeper(level, 1));
  const nodes = 1 + inner.nodes;
  if (node.sign === '+') return { ...inner, trace: traced ? unaryNode(node, inner.items, inner) : null, nodes };
  const pool = inner.pool;
  const items = inner.items.map((item) => ({ ...item, value: numberValue(-numeric(item)) }));
  const trace = traced ? unaryNode(node, items, inner) : null;
  if (!pool) return { compound: true, items, pool: null, trace, nodes };
  // Safeguard S23 (docs/safeguards.md): with no unit a group could discard, the total is a fixed value, and no closure holds the tree.
  const total = pool.terms.length === 0 ? fixedTotal(numeric(items[0])) : negatedTotal(pool);
  return { compound: true, items, pool: { terms: pool.terms, total, parts: pool.parts === 'value' ? 'value' : null }, trace, nodes };
}

type BinaryNode = Extract<FormulaNode, { type: 'binary' }>;

/** The total of a chain of operations that a group may still change: the first value, then each operator with its right side. */
function chainTotal(first: Pool, ops: readonly BinaryNode['op'][], rights: readonly Pool[], remainderSign: Scope['rules']['remainderSign']): (one?: Unit) => number {
  return (one) => {
    let total = first.total(one);
    for (let i = 0; i < ops.length; i++) total = calculate(ops[i], total, rights[i].total(one), remainderSign);
    return total;
  };
}

/**
 * `a + b + c...` leans to the left: the tree is a binary node whose left is another one, as deep as the chain is
 * long. Safeguard S22 (docs/safeguards.md): it is walked with a loop and rolled from the bottom up, in the same
 * order as before (the deepest left side first, then each right side), so the same numbers give the same result,
 * and a chain of thousands of terms cannot overflow the stack.
 */
function binary(node: BinaryNode, scope: Scope, level: number, traced: boolean): Evaluated {
  const { run } = scope;
  const { remainderSign } = scope.rules;
  const spine: BinaryNode[] = [];
  let bottom: FormulaNode = node;
  while (bottom.type === 'binary') {
    spine.push(bottom);
    bottom = bottom.left;
  }
  // `evaluate` counted the top node.
  spendSteps(run, spine.length - 1);
  // Safeguard S28 and Safeguard S29 (docs/safeguards.md): the operators of the chain enter the tree one after the other from the top, as long as the count of nodes and the depth allow, and always before the nodes below them.
  let linked = traced ? 1 : 0;
  while (traced && linked < spine.length && enter(run, level + linked, 1)) linked++;
  const links: Link[] = new Array<Link>(linked);
  // The nodes of the operators that are left out, and of their right sides.
  let leftOut = 0;
  let nodes = spine.length;
  const first = evaluate(bottom, scope, false, deeper(level, spine.length));
  let items = first.items;
  // While every part has a pool, the chain has one too: the parts and the terms are built as the chain grows.
  let valid = first.pool !== null;
  let parts: Pool['parts'] = first.pool ? first.pool.parts : null;
  // Safeguard S24 (docs/safeguards.md): the dice and the terms of the chain go into one array each, with `push`. A copy at each operator would make a chain of n terms cost n squared.
  let dice: RolledDie[] | null = null;
  let terms: Unit[][] | null = null;
  const ops: BinaryNode['op'][] = [];
  const rights: Pool[] = [];
  for (let k = spine.length - 1; k >= 0; k--) {
    const { op } = spine[k];
    const right = evaluate(spine[k].right, scope, false, deeper(level, k + 1));
    nodes += right.nodes;
    if (k >= linked) leftOut += 1 + right.nodes;
    const a = items;
    const b = right.items;
    if (a.length !== b.length && a.length !== 1 && b.length !== 1) {
      throw new DiceError(message('listSizes', { a: a.length, b: b.length }));
    }
    // A list with a number (a list of one) pairs the number with every result; two lists pair one by one.
    const next: RolledItem[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[a.length === 1 ? 0 : i];
      const y = b[b.length === 1 ? 0 : i];
      let joined: RolledDie[];
      if (a.length === 1 && b.length === 1) {
        // The first copy is made once; after it, the chain adds to its own array.
        joined = dice !== null && x.dice === dice ? dice : (dice = [...x.dice]);
        for (const die of y.dice) joined.push(die);
      } else {
        // The same `x` serves many items of a list, so each item needs its own copy.
        joined = [...x.dice, ...y.dice];
      }
      const item: RolledItem = { value: numberValue(calculate(op, numeric(x), numeric(y), remainderSign)), dice: joined };
      const label = x.label ?? y.label;
      if (label !== undefined) item.label = label;
      // A function may set the highlight; then only those marks count, and not the dice.
      if (x.highlight !== undefined || y.highlight !== undefined) item.highlight = joinHighlights(x.highlight ?? null, y.highlight ?? null);
      next.push(item);
    }
    items = next;
    if (k < linked) links[k] = { start: spine[k].start, end: spine[k].end, op, value: nodeValue(next), right: branch(right) };
    const r = right.pool;
    if (!valid || !r) {
      valid = false;
      continue;
    }
    if (parts === 'value' && r.parts === 'value') parts = 'value';
    else if (op === '+' && parts === 'dice' && r.parts === 'dice') parts = 'dice';
    else parts = null;
    terms ??= [...(first.pool as Pool).terms];
    for (const term of r.terms) terms.push(term);
    ops.push(op);
    rights.push(r);
  }
  nodes += first.nodes;
  // Below the last operator that is part of the tree: the bottom, or a node that stands for everything that was left out.
  const trace = linked > 0 ? chainTrace(links, linked < spine.length ? omitted(leftOut + first.nodes) : branch(first)) : null;
  if (!valid || terms === null) return { items, pool: null, compound: true, trace, nodes };
  // Safeguard S23 (docs/safeguards.md): with no unit a group could discard, the total is a fixed value, and no closure holds the trees.
  const total = terms.length === 0 ? fixedTotal(numeric(items[0])) : chainTotal(first.pool as Pool, ops, rights, remainderSign);
  return { items, pool: { terms, total, parts }, compound: true, trace, nodes };
}

// Names

/** A name: a number, or a saved formula, read and rolled by its own rules. */
function rollName(node: Extract<FormulaNode, { type: 'name' }>, scope: Scope, alone: boolean, level: number, traced: boolean): Evaluated {
  const { run, rules } = scope;
  const found = resolveName(run, node.name);
  if (found === undefined) {
    // Safeguard S66 (docs/safeguards.md): a function may catch this error, and an edit has to know that the name changed.
    run.outside?.saw('name', nothingRead(node.name, null));
    throw new DiceError(message('unknownName', { name: node.name }));
  }
  if (typeof found === 'number') {
    run.outside?.saw('name', [node.name, found]);
    if (!Number.isFinite(found)) throw new DiceError(message('notFinite'));
    addNumberSnippet(scope, node, found);
    return { ...plainNumber(found), trace: traced ? nameTrace(node.start, node.end, numberValue(found === 0 ? 0 : found), node.name, null) : null };
  }
  if ('error' in found) {
    // A program in JavaScript may give an error that is not a text, and that JSON may not take.
    run.outside?.saw('name', nothingRead(node.name, typeof (found.error as unknown) === 'string' ? found.error : null));
    throw new DiceError(message('savedFormula', { name: node.name, message: textMessage(found.error) }));
  }
  run.outside?.saw('name', [node.name, found.formula, found.notation]);

  // Safeguard S4 (docs/safeguards.md): saved formulas nest at most 10 deep, which also stops a cycle.
  // Safeguard S3 (docs/safeguards.md): count each use of a saved formula.
  // Safeguard S1 (docs/safeguards.md): a saved formula counts as a die, when the notation of the formula says so.
  const { limits } = run;
  if (run.inside.length >= limits.nameDepth) throw tooDeepIn(run, 'name', node.name);
  if (++run.names > limits.names) throw new DiceError(message('tooManyNames', { max: limits.names }));
  // Where the rules say so, each saved formula used counts as one die.
  if (rules.countsSavedFormulas && ++run.rolled > limits.dice) throw new DiceError(message('tooManyDice', { max: limits.dice }));

  let parsed: Formula;
  try {
    parsed = run.read(found.formula, found.notation);
  } catch (e) {
    if (e instanceof DiceError) throw new DiceError(message('savedFormula', { name: node.name, message: e.detail }));
    throw e;
  }
  // Safeguard S19 (docs/safeguards.md): what was read is counted in steps.
  chargeRead(run, parsed);
  for (const note of parsed.notes ?? []) addNote(run, message('savedFormula', { name: node.name, message: note }));
  // The text is read before the formula is rolled, so `texts` keeps the order the texts were first read.
  const text = traced ? textIndex(run, found.formula) : 0;
  const saved = rollSaved(parsed, found.formula, node, scope, alone, level, insideKey('name', node.name));
  return { ...saved, trace: traced ? nameNode(node, saved, text, found.notation) : null, nodes: 1 + saved.nodes };
}

/** The node of a name that is a saved formula. Outside `rollName`, so it holds only what the node needs (Safeguard S30, docs/safeguards.md). */
function nameNode(node: Extract<FormulaNode, { type: 'name' }>, saved: Evaluated, text: number, notation: string): Branch {
  return nameTrace(node.start, node.end, nodeValue(saved.items), node.name, formulaTrace(text, notation, branch(saved)));
}

// The result

/**
 * The function that gives the random numbers. A function is used as it is, and a source is called as a method (it may
 * need its `this`). Without one (`undefined` or `null`), `Math.random`.
 */
export function sourceOf(input: Settings['random'] | null): () => number {
  // Safeguard S16 (docs/safeguards.md): the config refused what is not a function or a source (`checkSource`).
  if (input === undefined || input === null) return Math.random;
  return typeof input === 'function' ? input : () => input.next();
}

/**
 * What the last roll worked out, for the tests (`index.ts` does not export it): the steps it spent and the nodes it
 * put in the trace. `rollAsync` reads it after each attempt, which is synchronous, so nothing else can change it between.
 */
export const evalCounts = { steps: 0, traceNodes: 0 };

/** A number of the result that is never -0. */
const clean = (n: number): number => (n === 0 ? 0 : n);

/** A die as the result shows it: a copy, so the result does not point to the inside of the roll. */
function traceOf(die: Die, origin: DieTrace['origin']): DieTrace {
  const { marks } = die;
  const trace: DieTrace = {
    id: die.id,
    from: die.from === null ? null : die.from.id,
    origin,
    min: clean(die.min),
    max: clean(die.max),
    value: clean(die.value),
    natural: clean(die.natural),
    rolls: die.rolls.map(clean),
    kept: die.kept,
    rerolled: marks.includes('r'),
    exploded: marks.includes('!'),
    unique: marks.includes('u'),
    matched: marks.includes('m'),
    success: marks.includes('*'),
    failure: marks.includes('-'),
    criticalSuccess: die.good,
    criticalFailure: die.bad,
    thrownIds: [...(die.thrownIds as number[])],
  };
  if (die.faces) trace.faces = [...die.faces];
  return trace;
}

/** Every die of the roll in the order of its `id`: the dice of the terms and the ones a function rolled. */
function dieTraces(run: Run): DieTrace[] {
  const out: DieTrace[] = [];
  const { dice, functionDice } = run;
  let f = 0;
  for (const die of dice) {
    while (f < functionDice.length && functionDice[f].id < die.id) out.push(traceOf(functionDice[f++], 'function'));
    out.push(traceOf(die, 'dice'));
  }
  while (f < functionDice.length) out.push(traceOf(functionDice[f++], 'function'));
  return out;
}

/**
 * The breakdown up to `end`, where the formula stops and the free text begins, put together within `limits.output`
 * counting the free text (Safeguard S20, docs/safeguards.md). It is the only assembly of the detail of a roll (Safeguard S31, docs/safeguards.md).
 */
function detailOf(text: string, end: number, scope: Scope, run: Run): string {
  const { output } = run.limits;
  return render(text, scope.snippets, output - (text.length - end), output, 0, end);
}

/**
 * Rolls a formula already read into a tree. Throws a `DiceError`; `settings.random` is the only source of chance.
 * `text` is what the positions of the tree refer to, `read` reads the
 * saved formulas it uses, and `readCell` reads the cell of a table. Without it, no cell is a formula.
 * `outside` gives the dice that come from outside; without it, every die comes from `settings.random`.
 * `rollId` goes to the result as it is: it belongs to the call, which may evaluate the formula many times.
 * `cut` says that `settings.limits.steps` is only what the attempts before this one left.
 */
export function evaluateFormula(formula: Formula, text: string, settings: Settings, read: ReadFormula, readCell: ReadCell = () => null, outside: Outside | null = null, rollId = '', cut = false): Outcome {
  const source = sourceOf(settings.random);
  const draws: number[] = [];
  // Every number of the source goes through here, so a bad source is never read as a face.
  const next = (): number => {
    let value: number;
    try {
      value = source();
    } catch (e) {
      // Safeguard S35 (docs/safeguards.md): the source of an attempt of `rollAsync` says with this that it waits for a load. It gives no number, and the roll stops as for a table that is not loaded.
      if (e === NOT_LOADED) throw stopForLoad(run, 'The random source');
      // Safeguard S14 (docs/safeguards.md): an exception of the source reaches the caller as it is.
      keepHostError(run, fromProgram(e));
      throw e;
    }
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value >= 1) {
      // Safeguard S12 (docs/safeguards.md): a random number outside 0 up to 1 stops the roll with a RangeError.
      const bad = new RangeError(`random() must return a number from 0 up to, but not including, 1; it returned ${String(value)}.`);
      keepHostError(run, bad);
      throw bad;
    }
    return value;
  };
  const record = (value: number): number => {
    // A -0 would not survive a trip through JSON.
    draws.push(value === 0 ? 0 : value);
    return value;
  };
  // Safeguard S30 (docs/safeguards.md): with `detail: 'none'` no die is listed, no die keeps its faces and no `DieTrace` is made.
  const tracking = settings.detail !== 'none';
  const run: Run = {
    random: () => record(next()),
    source: next,
    record,
    // An average throws nothing.
    outside: settings.average ? null : outside,
    average: settings.average,
    settings,
    limits: settings.limits,
    cut,
    read,
    readCell,
    evaluate,
    tracking,
    tracing: settings.detail === 'full',
    traceCount: 0,
    asked: 0,
    texts: [],
    textIndex: new Map(),
    nextDie: 0,
    nextThrown: 0,
    dice: [],
    functionDice: [],
    draws,
    rolled: 0,
    steps: 0,
    charged: new Set(),
    names: 0,
    notes: [...(formula.notes ?? [])],
    inside: [],
    symbolNames: new Map(),
    symbolWords: [],
    notLoaded: null,
    hostError: null,
  };
  const { rules } = formula;
  const scope: Scope = { run, text, snippets: [], rules, terms: [] };
  let evaluated: Evaluated;
  try {
    // Safeguard S19 (docs/safeguards.md): the formula of the roll is counted too.
    chargeRead(run, formula);
    evaluated = evaluate(formula.node, withPlan(scope, formula.node), true, 1);
  } catch (e) {
    // Safeguard S22 (docs/safeguards.md): a stack that overflows inside the engine is a formula that is too deep, and says so; the overflow of a callback of the program is not ours, and reaches the caller as it is.
    if (isStackOverflow(e) && !run.hostError) throw new DiceError(message('tooDeep'));
    throw e;
  } finally {
    evalCounts.steps = run.steps;
    evalCounts.traceNodes = run.traceCount;
  }
  // An error of the host (the source or a callback), and a table that was not loaded, never give a result, whatever a function or a table did with the error.
  // Safeguard S14 (docs/safeguards.md): the error of the host reaches the caller as it is.
  if (run.hostError) throw run.hostError.error;
  // Safeguard S49 (docs/safeguards.md): a table that is not loaded always stops the roll, even when a function caught the error.
  if (run.notLoaded) throw run.notLoaded;
  // Safeguard S2 (docs/safeguards.md): a list has at most 100 results by default (`limits.results`).
  if (evaluated.items.length > run.limits.results) throw new DiceError(message('tooManyResults', { max: run.limits.results }));

  const items = resultItems(evaluated.items);
  if (rules.highlight === 'all') {
    const all = highlightAll(scope.terms, run.average);
    for (const item of items) item.highlight = all;
  }
  const highlight: Highlight = items.length === 1 ? items[0].highlight : commonHighlight(items.map((item) => item.highlight));
  const value = valueOfItems(items);
  const { end } = formula;
  // The engine decides `'auto'` before it rolls.
  const notation = settings.notation;
  // Safeguard S31 (docs/safeguards.md): the detail is put together once; the breakdown is it plus the free text, which has no snippets.
  const detail = detailOf(text, end, scope, run);
  const comment = commentOf(text, end, rules.commentMark);
  return {
    ok: true,
    rollId,
    formula: text,
    notation,
    comment,
    total: totalOf(value),
    totals: totalsOf(value),
    text: lineOf(text.slice(0, end).trim(), detail.trim(), valueText(run, value), comment),
    value,
    breakdown: (detail + text.slice(end)).trim(),
    highlight,
    notes: run.notes,
    average: run.average,
    dice: tracking ? dieTraces(run) : [],
    // Safeguard S30 (docs/safeguards.md): the tree and the texts exist only with `detail: 'full'`; the tree is made now, from the functions the parts left.
    trace: run.tracing && evaluated.trace ? evaluated.trace() : null,
    texts: run.tracing ? run.texts : [],
    draws,
  };
}
