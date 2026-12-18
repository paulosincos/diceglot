/**
 * Rolls a formula: the tree from a parser becomes an `Outcome`. The random
 * source is injected, every draw counts toward a global limit, and the
 * breakdown is only put together at the end, because a group or a function may
 * still discard a die after it was rolled. The tree already says everything
 * that differs between notations, so nothing here asks where it came from.
 *
 * This file is the door of the evaluator: it reads the nodes that are plain
 * calculations (numbers, signs, operations and names), and hands the dice,
 * the groups and the functions to the parts that know them. Those parts call
 * back through `Run.evaluate`, so none of them imports this file.
 */
import { message, textMessage } from '../messages.ts';
import type { Formula, Node } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { RolledItem } from '../functions/types.ts';
import type { Highlight, ItemValue, Outcome, ResultItem } from '../types.ts';
import { addNumberSnippet, render } from './breakdown.ts';
import { call } from './calls.ts';
import { rollDice } from './dice.ts';
import { rollGroup } from './groups.ts';
import { commonHighlight, highlightAll, highlightOf, joinHighlights } from './highlight.ts';
import { rollInline } from './inline.ts';
import { rollSaved } from './saved.ts';
import { rollSymbols } from './symbols.ts';
import { rollTable } from './tables.ts';
import { MAX_DICE, MAX_NAME_DEPTH, MAX_NAMES, MAX_RESULTS } from './types.ts';
import type { EvalRequest, Evaluated, Pool, ReadCell, ReadFormula, Run, Scope } from './types.ts';
import { arith, numberValue, numeric, plainNumber } from './values.ts';

export { functionsOf } from './calls.ts';
export { MAX_DICE, MAX_NAME_DEPTH, MAX_NAMES, MAX_RESULTS } from './types.ts';
export type { EvalRequest, ReadCell, ReadFormula } from './types.ts';

/** `alone`: nothing around the node needs it to be a single value, so a saved formula needs no parentheses. */
function evaluate(node: Node, scope: Scope, alone = false): Evaluated {
  switch (node.type) {
    case 'number':
      return plainNumber(node.value);
    case 'paren':
      return { ...evaluate(node.expr, scope, true), compound: false };
    case 'negate':
      return negate(node, scope);
    case 'binary':
      return binary(node, scope);
    case 'dice':
      return rollDice(node, scope);
    case 'group':
      return rollGroup(node, scope);
    case 'symbols':
      return rollSymbols(node, scope);
    case 'table':
      return rollTable(node, scope, alone);
    case 'inline':
      return rollInline(node, scope);
    case 'name':
      return rollName(node, scope, alone);
    default:
      return call(node, scope);
  }
}

// Calculations

function negate(node: Extract<Node, { type: 'negate' }>, scope: Scope): Evaluated {
  const inner = evaluate(node.expr, scope);
  if (node.sign === '+') return inner;
  const pool = inner.pool;
  return {
    compound: true,
    items: inner.items.map((item) => ({ ...item, value: numberValue(-numeric(item)) })),
    pool: pool && { terms: pool.terms, total: (one) => -pool.total(one), parts: pool.parts === 'value' ? 'value' : null },
  };
}

function binary(node: Extract<Node, { type: 'binary' }>, scope: Scope): Evaluated {
  const left = evaluate(node.left, scope);
  const right = evaluate(node.right, scope);
  const { op } = node;
  const a = left.items;
  const b = right.items;
  if (a.length !== b.length && a.length !== 1 && b.length !== 1) {
    throw new DiceError(message('listSizes', { a: a.length, b: b.length }));
  }
  // A list with a number (a list of one) pairs the number with every result; two lists pair one by one.
  const items: RolledItem[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[a.length === 1 ? 0 : i];
    const y = b[b.length === 1 ? 0 : i];
    const item: RolledItem = { value: numberValue(arith(op, numeric(x), numeric(y))), dice: [...x.dice, ...y.dice] };
    const label = x.label ?? y.label;
    if (label !== undefined) item.label = label;
    // A function may set the highlight; then only those marks count, and not the dice.
    if (x.highlight !== undefined || y.highlight !== undefined) item.highlight = joinHighlights(x.highlight ?? null, y.highlight ?? null);
    items.push(item);
  }
  const l = left.pool;
  const r = right.pool;
  if (!l || !r) return { items, pool: null, compound: true };
  let parts: Pool['parts'] = null;
  if (l.parts === 'value' && r.parts === 'value') parts = 'value';
  else if (op === '+' && l.parts === 'dice' && r.parts === 'dice') parts = 'dice';
  return { items, pool: { terms: [...l.terms, ...r.terms], total: (one) => arith(op, l.total(one), r.total(one)), parts }, compound: true };
}

// Names

/** A name: a number, or a saved formula, read and rolled by its own rules. */
function rollName(node: Extract<Node, { type: 'name' }>, scope: Scope, alone: boolean): Evaluated {
  const { run, rules } = scope;
  const found = run.request.resolve?.(node.name);
  if (found === undefined) throw new DiceError(message('unknownName', { name: node.name }));
  if (typeof found === 'number') {
    if (!Number.isFinite(found)) throw new DiceError(message('notFinite'));
    addNumberSnippet(scope, node, found);
    return plainNumber(found);
  }
  if ('error' in found) throw new DiceError(message('savedFormula', { name: node.name, message: textMessage(found.error) }));

  if (run.nameDepth >= MAX_NAME_DEPTH) throw new DiceError(message('selfRef', { name: node.name }));
  if (++run.names > MAX_NAMES) throw new DiceError(message('tooManyNames', { max: MAX_NAMES }));
  // Where the rules say so, each saved formula used counts as one die.
  if (rules.countsNames && ++run.rolled > MAX_DICE) throw new DiceError(message('tooManyDice', { max: MAX_DICE }));

  let parsed: Formula;
  try {
    parsed = run.read(found.formula, found.notation);
  } catch (e) {
    if (e instanceof DiceError) throw new DiceError(message('savedFormula', { name: node.name, message: e.detail }));
    throw e;
  }
  return rollSaved(parsed, found.formula, node, scope, alone);
}

// The result

/** A finite number, and never -0. */
function cleanValue(value: ItemValue): ItemValue {
  if (value.kind !== 'number') return value;
  if (!Number.isFinite(value.value)) throw new DiceError(message('notFinite'));
  return numberValue(value.value === 0 ? 0 : value.value);
}

/**
 * Rolls a formula already read into a tree. Throws a `DiceError`; `request.random` is the only source of chance.
 * `text` is what the positions of the tree refer to, `read` reads the
 * saved formulas it uses, and `readCell` reads the cell of a table. Without it, no cell is a formula.
 */
export function evaluateFormula(formula: Formula, text: string, request: EvalRequest, read: ReadFormula, readCell: ReadCell = () => null): Outcome {
  const source = request.random ?? Math.random;
  // Every draw goes through here, so a bad source is never read as a face.
  const random = (): number => {
    const value = source();
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value >= 1) {
      run.badRandom = new RangeError(`random() must return a number from 0 up to, but not including, 1; it returned ${String(value)}.`);
      throw run.badRandom;
    }
    return value;
  };
  const run: Run = {
    random,
    average: request.average ?? false,
    request,
    read,
    readCell,
    evaluate,
    rolled: 0,
    names: 0,
    notes: [],
    nameDepth: 0,
    notLoaded: null,
    badRandom: null,
  };
  const { rules } = formula;
  const scope: Scope = { run, text, snippets: [], rules, terms: [] };
  const evaluated = evaluate(formula.node, scope, true);
  // A bad random number, and a table that was not loaded, never give a result, whatever a function or a table did with the error.
  if (run.badRandom) throw run.badRandom;
  if (run.notLoaded) throw run.notLoaded;
  if (evaluated.items.length > MAX_RESULTS) throw new DiceError(message('tooManyResults', { max: MAX_RESULTS }));

  const items: ResultItem[] = evaluated.items.map((item) => {
    const result: ResultItem = {
      value: cleanValue(item.value),
      highlight: item.highlight !== undefined ? item.highlight : highlightOf(item.dice),
    };
    if (item.label !== undefined) result.label = item.label;
    return result;
  });
  if (rules.highlight === 'all') {
    const all = highlightAll(scope.terms, run.average);
    for (const item of items) item.highlight = all;
  }
  const highlight: Highlight = items.length === 1 ? items[0].highlight : commonHighlight(items.map((item) => item.highlight));
  return {
    value: items.length === 1 ? items[0].value : { kind: 'list', items },
    breakdown: render(text, scope.snippets).trim(),
    highlight,
    notes: run.notes,
    average: run.average,
  };
}
