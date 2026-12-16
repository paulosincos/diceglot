/**
 * Rolls an inline roll, `[[2d6]]`. The formula inside is rolled on its own, with its own pieces of the
 * breakdown and its own dice, and what comes out is a finished number: to the outside it is a plain
 * number, in a calculation, in a group, as the quantity or the faces of dice and as a target. Its dice
 * only color the result it is a value of, as in Roll20: `[[1d20]]+1` with a 20 is a critical.
 */
import { message } from '../messages.ts';
import type { Node } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { RolledItem } from '../functions/types.ts';
import { render } from './breakdown.ts';
import type { Evaluated, Scope } from './types.ts';
import { numberValue, numeric, plainNumber } from './values.ts';

type InlineNode = Extract<Node, { type: 'inline' }>;

export function rollInline(node: InlineNode, scope: Scope): Evaluated {
  const { run } = scope;
  const inner: Scope = { run, text: scope.text, snippets: [], rules: scope.rules, terms: [] };
  const evaluated = run.evaluate(node.expr, inner, true);
  if (evaluated.items.length !== 1) throw new DiceError(message('listHere'));
  // Shown in parentheses, with what was rolled inside; the text between the brackets keeps its labels.
  scope.snippets.push({ start: node.start, end: node.end, text: () => `(${render(scope.text, inner.snippets, node.start + 2, node.end - 2).trim()})` });
  const [result] = evaluated.items;
  const value = numeric(result);
  // Copies: a group or a function around it may discard or mark them, and the breakdown inside is already finished.
  const item: RolledItem = { value: numberValue(value), dice: result.dice.map((die) => ({ ...die })) };
  if (result.highlight !== undefined) item.highlight = result.highlight;
  return { ...plainNumber(value), items: [item] };
}
