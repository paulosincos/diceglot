/**
 * Rolls a formula that was read from somewhere else than the formula being
 * rolled: a saved formula used by name, or a table cell that is a formula.
 * It is rolled with its own text and its own rules, and shown in the
 * breakdown in place of the node that asked for it.
 */
import type { Formula, Span } from '../ast.ts';
import { addFormulaSnippet, addNumberSnippet } from './breakdown.ts';
import type { Evaluated, Scope } from './types.ts';
import { numeric } from './values.ts';

/**
 * `source` is the text `parsed` was read from, and `node` the place it takes in the breakdown of
 * `scope`. `alone`: nothing around the node needs it to be a single value, so it needs no parentheses.
 */
export function rollSaved(parsed: Formula, source: string, node: Span, scope: Scope, alone: boolean): Evaluated {
  const { run, rules } = scope;
  // Only the formula is shown: the free text after it is dropped.
  const inner: Scope = { run, text: source.slice(0, parsed.end), snippets: [], rules: parsed.rules, terms: [] };
  run.nameDepth++;
  let evaluated: Evaluated;
  try {
    evaluated = run.evaluate(parsed.node, inner, true);
  } finally {
    run.nameDepth--;
  }
  if (rules.constantNames) {
    if (inner.snippets.length === 0) {
      addNumberSnippet(scope, node, numeric(evaluated.items[0]));
      return evaluated;
    }
    // Only a calculation that is not the whole formula needs parentheses.
    const whole = scope.text.trim();
    const first = scope.text.indexOf(whole);
    const root = node.start <= first && node.end >= first + whole.length;
    addFormulaSnippet(scope, node, inner, parsed.node.type !== 'dice' && !root, true);
    return evaluated;
  }
  const compound = evaluated.compound === true;
  addFormulaSnippet(scope, node, inner, compound && !alone, false);
  return { ...evaluated, compound };
}
