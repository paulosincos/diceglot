/**
 * Rolls a table, such as `[[Weapons]]`. The program has read the table
 * already (`DiceConfig.table`); here a row is picked and its cell is read:
 *
 * 1. a cell that comes with a `formula` is that formula;
 * 2. a number is the number;
 * 3. a cell that reads as a formula, with every name known, is that formula, in the
 *    notation of the formula that asked for the table;
 * 4. anything else is text.
 *
 * A formula of a cell is rolled like a saved formula. The evaluator reads no
 * notation: `Run.read` and `Run.readCell` do it.
 */
import { message, textMessage } from '../messages.ts';
import { childrenOf } from '../ast.ts';
import type { Formula, FormulaNode, Span } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { formatNumber } from '../format.ts';
import type { TableCell } from '../types.ts';
import { lookupTable, pickCell, resolveName } from './host.ts';
import { drawOther } from './outside.ts';
import { insideKey, rollSaved, tooDeepIn } from './saved.ts';
import { nodeValue } from './result.ts';
import { branch, formulaTrace, noCell, tableTrace, textIndex } from './trace.ts';
import type { Evaluated, Scope } from './types.ts';
import { chargeRead, plainNumber } from './values.ts';

type TableNode = Extract<FormulaNode, { type: 'table' }>;

/** A number a cell can be: the same as a number of a formula, with a sign. Above the largest one, it is text. */
const NUMBER = /^[-+]?(?:\d{1,9}(?:\.\d+)?|\.\d+)$/;

/**
 * Every name written in a tree, the ones inside arguments, counts, faces and targets included, in the order the
 * tree is read. Safeguard S22 (docs/safeguards.md): a list of what is left, not a call for each level, so a chain
 * of thousands of operators in a cell cannot overflow the stack.
 */
function namesIn(root: FormulaNode): string[] {
  const found: string[] = [];
  const todo: FormulaNode[] = [root];
  for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
    if (node.type === 'name') found.push(node.name);
    // The first child is read first, so it goes on the list last.
    const inside = childrenOf(node);
    for (let i = inside.length - 1; i >= 0; i--) todo.push(inside[i]);
  }
  return found;
}

/** The error of a formula of a cell, with the table it came from. An error that already names a cell keeps that one. */
function inCell(e: unknown, target: string, scope: Scope): unknown {
  if (!(e instanceof DiceError)) return e;
  // An error of the host goes on as it is (Safeguard S14, docs/safeguards.md).
  if (scope.run.hostError?.error === e) return e;
  // A table that is not loaded stops the roll as it is: it is never wrapped.
  if (scope.run.notLoaded) return scope.run.notLoaded;
  if (e.detail.code === 'tableCell') return e;
  return new DiceError(message('tableCell', { target, message: e.detail }));
}

/** Rolls the formula of a cell: read, and rolled as a saved formula in place of the table. */
function rollCell(read: () => Formula, source: string, node: TableNode, scope: Scope, alone: boolean, level: number): Evaluated {
  // Safeguard S3 (docs/safeguards.md): a table cell that is a formula counts as a use of a saved formula.
  if (++scope.run.names > scope.run.limits.names) throw new DiceError(message('tooManyNames', { max: scope.run.limits.names }));
  try {
    const parsed = read();
    // Safeguard S19 (docs/safeguards.md): reading a cell is work too.
    chargeRead(scope.run, parsed);
    return rollSaved(parsed, source, node, scope, alone, level, insideKey('table', node.name));
  } catch (e) {
    throw inCell(e, node.name, scope);
  }
}

/** A cell that is only text: a result that cannot be used in a calculation. */
function plainEvaluated(text: string, node: Span, scope: Scope): Evaluated {
  // Safeguard S20 (docs/safeguards.md): the text of a cell is as long as the breakdown may be, and no longer.
  const { output } = scope.run.limits;
  if (text.length > output) throw new DiceError(message('tooMuchOutput', { max: output }));
  scope.snippets.push({ start: node.start, end: node.end, text: () => text });
  return { items: [{ value: { kind: 'text', text }, dice: [] }], pool: null, trace: null, nodes: 1 };
}

/** The value of the cell that was picked, and the formula it was rolled as (its text and notation), or null when it is a number or a text. */
function valueOf(cell: TableCell, node: TableNode, scope: Scope, alone: boolean, level: number, traced: boolean): { evaluated: Evaluated; formula: { text: string; notation: string } | null } {
  const { run } = scope;
  // Safeguard S66 (docs/safeguards.md): an edit has to know what the cell is rolled as, before it is rolled. The same text may
  // have another formula, or be a formula only while its names are known.
  const saw = (formula: string | null, notation?: string): void => run.outside?.saw('table', [node.name, cell.text, formula, notation]);
  const inline = cell.formula;
  if (inline) {
    saw(inline.formula, inline.notation);
    // The text goes into `texts` before the formula is rolled, so the texts come in the order they were first read.
    const formula = { text: inline.formula, notation: inline.notation };
    if (traced) textIndex(run, formula.text);
    return { evaluated: rollCell(() => run.read(inline.formula, inline.notation), inline.formula, node, scope, alone, level), formula };
  }
  const text = cell.text.trim();
  if (NUMBER.test(text)) {
    saw(null);
    const value = Number(text);
    scope.snippets.push({ start: node.start, end: node.end, text: () => formatNumber(value) });
    return { evaluated: plainNumber(value), formula: null };
  }
  // A name that is not known makes the cell text, and so does a formula with only names.
  const { notation } = scope.rules;
  const read = run.readCell(text, notation);
  if (read && namesIn(read.node).every((name) => resolveName(run, name) !== undefined)) {
    saw(text, notation);
    if (traced) textIndex(run, text);
    return { evaluated: rollCell(() => read, text, node, scope, alone, level), formula: { text, notation } };
  }
  saw(null);
  return { evaluated: plainEvaluated(text, node, scope), formula: null };
}

/** Makes the node of the trace of a table: the cell that was picked and, when it was a formula, how it was rolled. Outside `rollTable`, so it holds only what the node needs (Safeguard S30, docs/safeguards.md). */
function tableNode(node: TableNode, items: Evaluated['items'], cell: number, rolled: Evaluated, formula: { text: number; notation: string } | null): Evaluated['trace'] {
  return tableTrace(node.start, node.end, nodeValue(items), node.name, node.column, cell, formula && formulaTrace(formula.text, formula.notation, branch(rolled)));
}

export function rollTable(node: TableNode, scope: Scope, alone: boolean, level: number, traced: boolean): Evaluated {
  const { run } = scope;
  if (run.average) throw new DiceError(message('averageTable'));
  const lookup = run.settings.table;
  if (!lookup) throw new DiceError(message('noTables'));
  // A table in a cell of a table counts as one more name inside a name.
  // Safeguard S4 (docs/safeguards.md): a table inside a cell counts toward the depth of names.
  if (run.inside.length >= run.limits.nameDepth) throw tooDeepIn(run, 'table', node.name);
  const source = lookupTable(run, lookup, node.name);
  if (source === undefined) {
    // Safeguard S49 (docs/safeguards.md): remember the table that is not loaded: the roll stops with it.
    run.notLoaded ??= new DiceError(message('tableNotLoaded', { target: node.name }));
    throw run.notLoaded;
  }
  if ('error' in source) {
    // Safeguard S66 (docs/safeguards.md): a function may catch this error, and an edit has to know that the table changed.
    run.outside?.saw('table', noCell(node.name));
    throw new DiceError(textMessage(source.error));
  }
  // Picking the row is one die.
  // Safeguard S1 (docs/safeguards.md): a table drawn counts as a die.
  if (++run.rolled > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
  // Safeguard S66 (docs/safeguards.md): the number of a die does not pick a row.
  run.outside?.picks(node.name);
  const cell = pickCell(run, source, node.name, node.column, () => drawOther(run));
  if ('error' in cell) {
    run.outside?.saw('table', noCell(node.name));
    throw new DiceError(textMessage(cell.error));
  }
  // The text of the cell is read first, then the one of the formula in it.
  const cellText = traced ? textIndex(run, cell.text) : 0;
  const { evaluated, formula } = valueOf(cell, node, scope, alone, level, traced);
  const nodes = 1 + (formula ? evaluated.nodes : 0);
  if (!traced) return { ...evaluated, trace: null, nodes };
  // `texts` keeps each text once, so the index of the text of the formula is the one it was given when it was read.
  return { ...evaluated, trace: tableNode(node, evaluated.items, cellText, evaluated, formula && { text: textIndex(run, formula.text), notation: formula.notation }), nodes };
}
