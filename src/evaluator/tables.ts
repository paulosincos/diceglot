/**
 * Rolls a table, `[[Note#Heading]]`. The program has read the table
 * already (`RollRequest.table`); here a row is picked and its cell is read:
 *
 * 1. a cell that comes with a `formula` is that formula;
 * 2. a number is the number;
 * 3. a cell that reads as a formula, with every name known, is that formula;
 * 4. anything else is text.
 *
 * A formula of a cell is rolled like a saved formula. The evaluator reads no
 * notation: `Run.read` and `Run.readCell` do it.
 */
import { message, textMessage } from '../messages.ts';
import type { Formula, Node, Span, Step, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { formatNumber } from '../format.ts';
import type { TableCell } from '../types.ts';
import { rollSaved } from './saved.ts';
import { MAX_DICE, MAX_NAME_DEPTH, MAX_NAMES } from './types.ts';
import type { Evaluated, Scope } from './types.ts';
import { plainNumber } from './values.ts';

type TableNode = Extract<Node, { type: 'table' }>;

/** A number a cell can be: the same as a number of a formula, with a sign. Above the largest one, it is text. */
const NUMBER = /^[-+]?(?:\d{1,9}(?:\.\d+)?|\.\d+)$/;

const valuesOf = (targets: readonly Target[]): Node[] => targets.map((target) => target.value);

/** The nodes a step reads besides the dice: its targets. */
function stepNodes(step: Step): Node[] {
  switch (step.type) {
    case 'explode':
    case 'reroll':
      return valuesOf(step.targets);
    case 'count':
      return valuesOf([...step.hits, ...step.misses]);
    case 'match':
    case 'custom':
      return step.target ? [step.target.value] : [];
    default:
      return [];
  }
}

/** The targets of all the steps. */
const stepsValues = (steps: readonly Step[]): Node[] => steps.reduce<Node[]>((all, step) => all.concat(stepNodes(step)), []);

/** Every name written in a tree, the ones inside arguments, counts, faces and targets included. */
function namesIn(node: Node, found: string[] = []): string[] {
  const all = (nodes: readonly Node[]): void => {
    for (const inner of nodes) namesIn(inner, found);
  };
  switch (node.type) {
    case 'name':
      found.push(node.name);
      break;
    case 'paren':
    case 'negate':
    case 'inline':
      namesIn(node.expr, found);
      break;
    case 'binary':
      all([node.left, node.right]);
      break;
    case 'call':
      all(node.args.map((arg) => arg.expr));
      break;
    case 'group':
      all(node.args.map((arg) => arg.expr));
      all(stepsValues(node.steps));
      break;
    case 'dice': {
      if (node.count) namesIn(node.count, found);
      if (node.faces.kind === 'expr') namesIn(node.faces.expr, found);
      const { explode, rerolls } = node.draw;
      const targets = rerolls.map((reroll) => reroll.target);
      all(valuesOf([explode?.target ?? null, ...targets].filter((target): target is Target => target !== null)));
      all(valuesOf([...node.critical.success, ...node.critical.failure]));
      all(stepsValues(node.steps));
      break;
    }
    default:
      break;
  }
  return found;
}

/** The error of a formula of a cell, with the table it came from. An error that already names a cell keeps that one. */
function inCell(e: unknown, target: string, scope: Scope): unknown {
  if (!(e instanceof DiceError)) return e;
  // A table that is not loaded stops the roll as it is: it is never wrapped.
  if (scope.run.notLoaded) return scope.run.notLoaded;
  if (e.detail.code === 'tableCell') return e;
  return new DiceError(message('tableCell', { target, message: e.detail }));
}

/** Rolls the formula of a cell: read, and rolled as a saved formula in place of the table. */
function rollCell(read: () => Formula, source: string, node: TableNode, scope: Scope, alone: boolean): Evaluated {
  if (++scope.run.names > MAX_NAMES) throw new DiceError(message('tooManyNames', { max: MAX_NAMES }));
  try {
    return rollSaved(read(), source, node, scope, alone);
  } catch (e) {
    throw inCell(e, node.target, scope);
  }
}

/** A cell that is only text: a result that cannot be used in a calculation. */
function textOf(text: string, node: Span, scope: Scope): Evaluated {
  scope.snippets.push({ start: node.start, end: node.end, text: () => text });
  return { items: [{ value: { kind: 'text', text }, dice: [] }], pool: null };
}

/** The value of the cell that was picked. */
function valueOf(cell: TableCell, node: TableNode, scope: Scope, alone: boolean): Evaluated {
  const { run } = scope;
  const inline = cell.formula;
  if (inline) return rollCell(() => run.read(inline.formula, inline.notation), inline.formula, node, scope, alone);
  const text = cell.text.trim();
  if (NUMBER.test(text)) {
    const value = Number(text);
    scope.snippets.push({ start: node.start, end: node.end, text: () => formatNumber(value) });
    return plainNumber(value);
  }
  // A name that is not known makes the cell text, and so does a formula with only names.
  const read = run.readCell(text);
  if (read && namesIn(read.node).every((name) => run.request.resolve?.(name) !== undefined)) return rollCell(() => read, text, node, scope, alone);
  return textOf(text, node, scope);
}

export function rollTable(node: TableNode, scope: Scope, alone: boolean): Evaluated {
  const { run } = scope;
  if (run.average) throw new DiceError(message('averageTable'));
  const lookup = run.request.table;
  if (!lookup) throw new DiceError(message('noTables'));
  // A table in a cell of a table counts as one more name inside a name.
  if (run.nameDepth >= MAX_NAME_DEPTH) throw new DiceError(message('selfRef', { name: node.target }));
  const source = lookup(node.target);
  if (source === undefined) {
    run.notLoaded ??= new DiceError(message('tableNotLoaded', { target: node.target }));
    throw run.notLoaded;
  }
  if ('error' in source) throw new DiceError(textMessage(source.error));
  // Picking the row is one die.
  if (++run.rolled > MAX_DICE) throw new DiceError(message('tooManyDice', { max: MAX_DICE }));
  const cell = source.pick(run.random, node.column);
  if ('error' in cell) throw new DiceError(textMessage(cell.error));
  return valueOf(cell, node, scope, alone);
}
