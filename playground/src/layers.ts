// What the layers of the output show, decided without a page, so Node can test it: the limits of the screen, the
// children of a node of the trace, and what is put on the screen before anything is opened.
//
// Safeguard S40 (docs/safeguards.md): the screen shows at most 100 rows of dice, and at most 100 kB of each block of
// the Raw layer (`limitRows`, `clipBlock`).
// Safeguard S62 (docs/safeguards.md): the output only puts on the page what is open. The dice only when the section
// opens, the children of a node of the trace only when the node opens, and the tree opens by itself only down to
// depth 2 (`mountPlan`, `diceToMount`).
import type { DieTrace, TraceNode } from 'diceglot';

/** The rows of dice shown before "show all". */
export const MAX_ROWS = 100;
/** The longest block of the Raw layer shown on the screen, in characters. */
export const MAX_BLOCK_CHARS = 100_000;
/** The depth down to which the tree of the trace opens by itself. */
export const OPEN_DEPTH = 2;

/** The rows to show: the first `MAX_ROWS`, or all of them after "show all". */
export function limitRows<T>(rows: readonly T[], showAll: boolean, max: number = MAX_ROWS): { shown: readonly T[]; hidden: number } {
  if (showAll || rows.length <= max) return { shown: rows, hidden: 0 };
  return { shown: rows.slice(0, max), hidden: rows.length - max };
}

/** A block of text for the screen: the first `max` characters, and whether something was cut. */
export function clipBlock(text: string, max: number = MAX_BLOCK_CHARS): { text: string; clipped: boolean; length: number } {
  if (text.length <= max) return { text, clipped: false, length: text.length };
  return { text: text.slice(0, max), clipped: true, length: text.length };
}

/** A node of the trace with the text of the formula it belongs to (`outcome.formula`, or a saved formula of `outcome.texts`). */
export interface TraceItem {
  node: TraceNode;
  formula: string;
}

/**
 * The nodes under a node, in the order of the formula. A `name` or a `table` that has a formula opens the tree of that
 * formula, which has its own text. The `omitted` count of a call is a node of its own: "N more steps not shown".
 */
export function childrenOf(item: TraceItem, texts: readonly string[]): TraceItem[] {
  const { node, formula } = item;
  const same = (nodes: readonly (TraceNode | null)[]): TraceItem[] => nodes.filter((child): child is TraceNode => child !== null).map((child) => ({ node: child, formula }));
  switch (node.kind) {
    case 'paren':
    case 'unary':
    case 'inline':
      return same([node.expr]);
    case 'binary':
      return same([node.left, node.right]);
    case 'dice':
      return same([node.count, node.faces, ...node.targets]);
    case 'group':
      return same([...node.args, ...node.targets]);
    case 'call':
      return same(node.args.flatMap((arg) => [...arg.evaluations, ...(arg.omitted > 0 ? [{ kind: 'omitted' as const, count: arg.omitted }] : [])]));
    case 'name':
    case 'table':
      return node.formula ? [{ node: node.formula.root, formula: texts[node.formula.text] ?? '' }] : [];
    default:
      return [];
  }
}

/** Whether a node at this depth shows its children as soon as it is made (the tree opens down to `OPEN_DEPTH`). */
export function opensItself(depth: number): boolean {
  return depth < OPEN_DEPTH;
}

/**
 * The nodes that are put on the page for a trace: the root, the children of every node that opens by itself, and the
 * children of the nodes in `opened` (the ones a person opened). A tree of 10 000 nodes gives a few lines.
 */
export function mountPlan(root: TraceItem, texts: readonly string[], opened: ReadonlySet<TraceNode> = new Set()): { item: TraceItem; depth: number }[] {
  const plan: { item: TraceItem; depth: number }[] = [];
  const stack = [{ item: root, depth: 0 }];
  while (stack.length > 0) {
    const next = stack.pop()!;
    plan.push(next);
    if (!opensItself(next.depth) && !opened.has(next.item.node)) continue;
    const children = childrenOf(next.item, texts);
    for (let i = children.length - 1; i >= 0; i--) stack.push({ item: children[i], depth: next.depth + 1 });
  }
  return plan;
}

/** The dice to put in the table of the Dice section: none while the section is closed. */
export function diceToMount(open: boolean, dice: readonly DieTrace[]): readonly DieTrace[] {
  return open ? dice : [];
}

/** The nodes `symbols` of a trace (narrative dice), with the formula text they belong to. A walk with a stack, never recursion. */
export function symbolNodes(root: TraceItem, texts: readonly string[]): { start: number; end: number; faces: string[][]; formula: string }[] {
  const found: { start: number; end: number; faces: string[][]; formula: string }[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (item.node.kind === 'symbols') {
      for (const die of item.node.dice) found.push({ start: die.start, end: die.end, faces: die.faces, formula: item.formula });
      continue;
    }
    const children = childrenOf(item, texts);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return found;
}

/** A piece of the formula around a position, and a line with a mark under that position, for an error with `pos`. */
export function excerpt(formula: string, pos: number, width = 40): { text: string; mark: string } {
  const at = Math.max(0, Math.min(pos, formula.length));
  const from = Math.max(0, at - width);
  const to = Math.min(formula.length, at + width);
  const before = from > 0 ? '…' : '';
  const text = before + formula.slice(from, to) + (to < formula.length ? '…' : '');
  return { text, mark: `${' '.repeat(before.length + at - from)}^` };
}
