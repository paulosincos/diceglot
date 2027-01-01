/**
 * Rolls a formula that was read from somewhere else than the formula being
 * rolled: a saved formula used by name, or a table cell that is a formula.
 * It is rolled with its own text and its own rules, and shown in the
 * breakdown in place of the node that asked for it.
 */
import type { Formula, Span } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { message } from '../messages.ts';
import { addFormulaSnippet, addNumberSnippet } from './breakdown.ts';
import { withPlan } from './outside.ts';
import { deeper, IN_LIST } from './trace.ts';
import type { Evaluated, Run, Scope } from './types.ts';
import { numeric } from './values.ts';

/** What names a saved formula or a table in `run.inside`: the two can have the same name. */
export const insideKey = (kind: 'name' | 'table', name: string): string => `${kind}:${name}`;

/** The error of a name or a table that is inside too many others (Safeguard S4, docs/safeguards.md): one that is inside itself would never end, and the others are only too many. */
export function tooDeepIn(run: Run, kind: 'name' | 'table', name: string): DiceError {
  return new DiceError(run.inside.includes(insideKey(kind, name)) ? message('selfRef', { name }) : message('namesTooDeep', { name, max: run.limits.nameDepth }));
}

/**
 * `source` is the text `parsed` was read from, and `node` the place it takes in the breakdown of
 * `scope`. `alone`: nothing around the node needs it to be a single value, so it needs no parentheses.
 * `level` is the level of that node in the trace. What comes back is what the formula gave, with its own
 * `trace` and `nodes`: the caller makes the node of the name or of the table around them.
 * `key` is the one of `insideKey`.
 */
export function rollSaved(parsed: Formula, source: string, node: Span, scope: Scope, alone: boolean, level: number, key: string): Evaluated {
  const { run, rules } = scope;
  // Only the formula is shown: the free text after it is dropped.
  const inner: Scope = { run, text: source.slice(0, parsed.end), snippets: [], rules: parsed.rules, terms: [] };
  run.inside.push(key);
  let evaluated: Evaluated;
  try {
    evaluated = run.evaluate(parsed.node, withPlan(inner, parsed.node), true, deeper(level, IN_LIST));
  } finally {
    run.inside.pop();
  }
  if (rules.savedConstantAs === 'total') {
    if (inner.snippets.length === 0) {
      addNumberSnippet(scope, node, numeric(evaluated.items[0]));
      return evaluated;
    }
    // Only a calculation that is not the whole formula needs parentheses.
    // Safeguard S24 (docs/safeguards.md): the text of the scope is trimmed and searched once, not at every use of a name.
    if (!scope.root) {
      const whole = scope.text.trim();
      const first = scope.text.indexOf(whole);
      scope.root = { first, end: first + whole.length };
    }
    const { first, end } = scope.root;
    const root = node.start <= first && node.end >= end;
    addFormulaSnippet(scope, node, inner, parsed.node.type !== 'dice' && !root, true);
    return evaluated;
  }
  const compound = evaluated.compound === true;
  addFormulaSnippet(scope, node, inner, compound && !alone, false);
  return { ...evaluated, compound };
}
