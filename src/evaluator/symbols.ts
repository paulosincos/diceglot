/**
 * Rolls narrative dice: every die shows the symbols of one of its faces, and
 * the symbols are counted, with the pairs that cancel out. Nothing here knows
 * a game: the faces, the pairs and the order come from the tree.
 */
import { message } from '../messages.ts';
import type { Node, SymbolId } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { highlightFor } from './highlight.ts';
import { MAX_DICE } from './types.ts';
import type { Evaluated, Scope } from './types.ts';

type SymbolsNode = Extract<Node, { type: 'symbols' }>;

/** The names of the symbols in the breakdown when the request gives none. */
const ENGLISH: Readonly<Record<SymbolId, string>> = {
  success: 'Success',
  failure: 'Failure',
  advantage: 'Advantage',
  threat: 'Threat',
  triumph: 'Triumph',
  despair: 'Despair',
  light: 'Light',
  dark: 'Dark',
};

/** A blank face. */
const BLANK = '–';

/** A face as text: `Success + Advantage`, `2 Threat`, or a dash for a blank face. */
function faceText(face: readonly SymbolId[], order: readonly SymbolId[], name: (symbol: SymbolId) => string): string {
  const parts: string[] = [];
  for (const symbol of order) {
    const count = face.filter((shown) => shown === symbol).length;
    if (count > 0) parts.push(count === 1 ? name(symbol) : `${count} ${name(symbol)}`);
  }
  return parts.length === 0 ? BLANK : parts.join(' + ');
}

/** What is left after the symbols that count as others are added, and the pairs cancel out. */
function remaining(node: SymbolsNode, rolled: ReadonlyMap<SymbolId, number>): Map<SymbolId, number> {
  const left = new Map<SymbolId, number>(rolled);
  const amount = (symbol: SymbolId): number => left.get(symbol) ?? 0;
  for (const [from, to] of node.counts) left.set(to, amount(to) + (rolled.get(from) ?? 0));
  for (const [a, b] of node.cancels) {
    const net = amount(a) - amount(b);
    left.set(a, Math.max(net, 0));
    left.set(b, Math.max(-net, 0));
  }
  return left;
}

export function rollSymbols(node: SymbolsNode, scope: Scope): Evaluated {
  const { run } = scope;
  if (run.average) throw new DiceError(message('averageSymbols'));
  // The limit is checked before any die is drawn.
  const total = node.dice.reduce((sum, die) => sum + die.count, 0);
  if (run.rolled + total > MAX_DICE) throw new DiceError(message('tooManyDice', { max: MAX_DICE }));

  const given = run.request.symbolName;
  const name = (symbol: SymbolId): string => (given ? given(symbol) : ENGLISH[symbol]);
  const rolled = new Map<SymbolId, number>();
  for (const die of node.dice) {
    const shown: string[] = [];
    for (let k = 0; k < die.count; k++) {
      run.rolled++;
      const face = die.faces[Math.floor(run.random() * die.faces.length)];
      for (const symbol of face) rolled.set(symbol, (rolled.get(symbol) ?? 0) + 1);
      shown.push(faceText(face, node.order, name));
    }
    scope.snippets.push({ start: die.start, end: die.end, text: () => `[${shown.join(', ')}]` });
  }

  const left = remaining(node, rolled);
  const items = node.order.filter((symbol) => (left.get(symbol) ?? 0) > 0).map((symbol) => ({ symbol, count: left.get(symbol) ?? 0 }));
  // The highlight comes from what was rolled, before anything cancels out.
  const highlight = highlightFor((rolled.get(node.highlight.max) ?? 0) > 0, (rolled.get(node.highlight.min) ?? 0) > 0);
  return { items: [{ value: { kind: 'tally', items }, dice: [], highlight }], pool: null };
}
