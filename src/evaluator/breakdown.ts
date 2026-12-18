/**
 * The breakdown: the formula as written, with each rolled part replaced by
 * what it gave. A part only leaves a snippet, with the place it replaces and
 * a function for its text. The text is put together at the end, because a
 * group or a function may still discard a die after it was rolled.
 */
import { formatNumber } from '../format.ts';
import type { Node, Span } from '../ast.ts';
import type { Die, Scope, Snippet } from './types.ts';

/** The part of the text from `from` to `to`, with each rolled part replaced by what it gave. */
export function render(text: string, snippets: readonly Snippet[], from = 0, to = text.length): string {
  let out = '';
  let pos = from;
  for (const snippet of [...snippets].sort((a, b) => a.start - b.start)) {
    if (snippet.start < pos || snippet.end > to) continue;
    out += text.slice(pos, snippet.start) + snippet.text();
    pos = snippet.end;
  }
  return out + text.slice(pos, to);
}

/** The dice of a term as `[3, 5d]`, or the text the faces give for themselves (`d66%`, `dS`). */
export function addDiceSnippet(scope: Scope, node: Span, dice: readonly Die[], negative: boolean, shownText: string | null): void {
  scope.snippets.push({
    start: node.start,
    end: node.end,
    text: () => (negative ? '-' : '') + (shownText ?? `[${dice.map((die) => `${formatNumber(die.value)}${die.marks}`).join(', ')}]`),
  });
}

/** The text from `start` to `end` leaves the breakdown: the modifiers of a group. */
export function addHiddenSnippet(scope: Scope, start: number, end: number): void {
  scope.snippets.push({ start, end, text: () => '' });
}

/** A node shown as a number: the number of a name, or a saved formula with nothing rolled in it. */
export function addNumberSnippet(scope: Scope, node: Span, value: number): void {
  scope.snippets.push({ start: node.start, end: node.end, text: () => formatNumber(value) });
}

/**
 * A saved formula shown with what was rolled in it: `inner` holds its text
 * and its own snippets. `trim` takes the spaces off the ends of the text.
 */
export function addFormulaSnippet(scope: Scope, node: Span, inner: Scope, parenthesized: boolean, trim: boolean): void {
  const shown = (): string => {
    const text = render(inner.text, inner.snippets);
    return trim ? text.trim() : text;
  };
  scope.snippets.push({ start: node.start, end: node.end, text: () => (parenthesized ? `(${shown()})` : shown()) });
}

/**
 * The breakdown of a function call: every roll of an argument, apart by "; ",
 * and the dice the function rolled by itself after the ")".
 * `rollings[i]` are the snippets of each roll of argument `i`.
 */
export function addCallSnippets(scope: Scope, node: Extract<Node, { type: 'call' }>, rollings: readonly (readonly Snippet[][])[], thrown: readonly number[]): void {
  node.args.forEach((arg, index) => {
    scope.snippets.push({
      start: arg.start,
      end: arg.end,
      text: () =>
        rollings[index].length === 0
          ? scope.text.slice(arg.start, arg.end)
          : rollings[index].map((snippets) => render(scope.text, snippets, arg.start, arg.end)).join('; '),
    });
  });
  if (thrown.length > 0) scope.snippets.push({ start: node.end, end: node.end, text: () => `[${thrown.join(', ')}]` });
}
