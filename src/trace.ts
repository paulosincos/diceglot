import type { TraceNode } from './types.ts';

/**
 * The text of a node of the trace, as written: `formula.slice(node.start, node.end)`. Pass `outcome.formula`, or
 * `outcome.texts[f.text]` for the `TraceFormula` `f` the node is in. Gives '' for an `omitted` node.
 *
 * @category Notation helpers
 */
export function nodeText(node: TraceNode, formula: string): string {
  return node.kind === 'omitted' ? '' : formula.slice(node.start, node.end);
}

/**
 * The nodes right under a node of the trace, in the order of the formula, so a program can walk the tree without a
 * `switch` on `kind`. A `call` gives every time each argument was worked out, and, after an argument that left some
 * out, an `omitted` node with how many. A `name` or a `table` that was rolled as a formula gives the root of that
 * formula, whose text is `outcome.texts[node.formula.text]`. The other kinds give an empty list.
 *
 * It gives only one level: walk the tree with a list of what is left, not with a call for each level, because a trace
 * can be 1 000 levels deep (Safeguard S22, docs/safeguards.md).
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const result = roll('2d6+3');
 * const left = result.trace ? [result.trace] : [];
 * let count = 0;
 * while (left.length > 0) {
 *   count++;
 *   for (const child of traceChildren(left.pop()!)) left.push(child);
 * }
 * count; // → 3
 * ```
 *
 * @category Notation helpers
 */
export function traceChildren(node: TraceNode): TraceNode[] {
  switch (node.kind) {
    case 'paren':
    case 'unary':
    case 'inline':
      return [node.expr];
    case 'binary':
      return [node.left, node.right];
    case 'dice':
      return [...(node.count ? [node.count] : []), ...(node.faces ? [node.faces] : []), ...node.targets];
    case 'group':
      return [...node.args, ...node.targets];
    case 'call': {
      const children: TraceNode[] = [];
      for (const arg of node.args) {
        for (const evaluation of arg.evaluations) children.push(evaluation);
        if (arg.omitted > 0) children.push({ kind: 'omitted', count: arg.omitted });
      }
      return children;
    }
    case 'name':
    case 'table':
      return node.formula ? [node.formula.root] : [];
    default:
      return [];
  }
}
