/**
 * Looks at the tree a notation gave, before anything uses it.
 *
 * Safeguard S68 (docs/safeguards.md): a node has one place in the tree, was made by `build`, and is inside the text. A
 * node in two places would be walked twice at each level above it, so a small tree could cost more than any limit.
 */
import { childrenOf } from './ast.ts';
import type { FormulaNode, Rules } from './ast.ts';
import type { Builder } from './build.ts';
import { DiceError } from './errors.ts';
import { isMessage, message } from './messages.ts';
import type { NotedReading } from './notation.ts';

/** Does this node count a level for what is in it, by itself? */
const opens = ({ type }: FormulaNode): boolean => type === 'paren' || type === 'inline' || type === 'call' || type === 'group';

/** Does what is written in a count, in faces or in a target count a level? A number does not, nor a die with nothing calculated in it (`>1d6`). */
const calculated = (node: FormulaNode): boolean => !opens(node) && node.type !== 'number' && (node.type !== 'dice' || childrenOf(node).some((child) => child.type !== 'number'));

/**
 * How many levels deeper than `node` its child is. A chain of operators is one level, as long as it is. A sign counts only when it is
 * right before another one, because a notation may read one sign with its number.
 */
function deeper(node: FormulaNode, child: FormulaNode): number {
  if (opens(node)) return 1;
  if (node.type === 'sign') return child.type === 'sign' ? 1 : 0;
  return node.type === 'dice' && calculated(child) ? 1 : 0;
}

/** Is `found` the first node that is in two places of the tree? It goes in the order of `checkReading`, and stops there, because a tree with such a node can be very large. */
function isTwice(root: FormulaNode, found: FormulaNode): boolean {
  const seen = new Set<FormulaNode>();
  const todo = [root];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (seen.has(next)) return next === found;
    seen.add(next);
    for (const child of childrenOf(next)) if (child) todo.push(child);
  }
  return false;
}

/**
 * Checks what a notation with these rules read with `builder` in a text of this length, and gives how many nodes the tree has. Throws a
 * `TypeError`: a mistake here is of the notation. Each node leaves `builder.made` when it is found, so the second time it is not there.
 *
 * Safeguard S6 (docs/safeguards.md): a tree with more than `depth` levels is a `DiceError`, so the limit holds for a notation that does not
 * look at it. The levels are never more than the ones the notations of the package count while they read.
 */
export function checkReading(reading: NotedReading, builder: Builder, length: number, { notation, symbols }: Pick<Rules, 'notation' | 'symbols'>, depth: number): number {
  const wrong = (what: string): never => {
    throw new TypeError(`The notation "${notation}" gave a wrong tree: ${what}.`);
  };
  if (typeof reading !== 'object' || reading === null || typeof reading.tree !== 'object' || reading.tree === null) {
    throw new TypeError(`The notation "${notation}" must give an object with a \`tree\` from \`read\`. What it gave has none.`);
  }
  const { tree: node, end = length } = reading;
  if (!Number.isInteger(end) || end < 0 || end > length) wrong(`the formula ends at ${end}, and the text has ${length} characters`);
  if (reading.notes !== undefined && !(Array.isArray(reading.notes) && reading.notes.every(isMessage))) wrong('its `notes` are not a list of messages');
  if (reading.closed !== undefined && typeof reading.closed !== 'boolean') wrong('its `closed` is not true or false');
  let count = 0;
  let tooDeep = false;
  // Safeguard S22 (docs/safeguards.md): a list of what is left, so a long chain cannot overflow the stack. The levels are in a list beside it, and not in an object for each node.
  const todo: FormulaNode[] = [node];
  const levels: number[] = [1];
  while (todo.length > 0) {
    const next = todo.pop() as FormulaNode;
    const level = levels.pop() as number;
    if (!builder.made.delete(next)) wrong(next ? `the node "${next.type}" at ${next.start} ${isTwice(node, next) ? 'is in two places: read the piece again to use it twice' : 'was not made by `build` in this reading'}` : 'a node is missing');
    if (next.end > length) wrong(`the node "${next.type}" ends at ${next.end}, and the text has ${length} characters`);
    if (level > depth) tooDeep = true;
    count++;
    // The two that a long formula is made of, without a list for each one.
    if (next.type === 'binary') {
      todo.push(next.left, next.right);
      levels.push(level, level);
    } else if (next.type === 'symbols') {
      for (const { name } of next.dice) if (!symbols || !Object.prototype.hasOwnProperty.call(symbols.dice, name)) wrong(`there is no die ${JSON.stringify(name)} in its \`symbols\``);
    } else if (next.type !== 'number') {
      for (const child of childrenOf(next)) {
        todo.push(child);
        levels.push(child ? level + deeper(next, child) : level);
      }
    }
  }
  if (tooDeep) throw new DiceError(message('tooDeep'));
  return count;
}
