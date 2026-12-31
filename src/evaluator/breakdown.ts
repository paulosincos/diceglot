/**
 * The breakdown: the formula as written, with each rolled part replaced by
 * what it gave. A part only leaves a snippet, with the place it replaces and
 * a function for its text. The text is put together at the end, because a
 * group or a function may still discard a die after it was rolled.
 */
import { formatNumber } from '../format.ts';
import { message } from '../messages.ts';
import type { FormulaNode, Span } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { ranked } from './steps.ts';
import type { Die, Scope, Snippet } from './types.ts';

/**
 * How many times the breakdown of a roll was put together, for the tests only (zeroed by the test). Only a `render` that
 * is not inside another one counts: the pieces of saved formulas, arguments and inline rolls are put together while the
 * one above them does, so they are not a second assembly. Safeguard S31 (docs/safeguards.md): the detail of a roll is
 * put together once, and a second assembly anywhere makes the test fail.
 */
export const renderCalls = { count: 0 };

/** How many `render` are open now. */
let rendering = 0;

/**
 * The part of the text from `from` to `to`, with each rolled part replaced by what it gave. It stops as soon as
 * the text it is putting together is longer than `room`, and it gives each piece the room that is left: it never
 * builds a text of 9 MB to measure it afterwards. `max` is the limit the message names.
 */
export function render(text: string, snippets: readonly Snippet[], room: number, max: number, from = 0, to = text.length): string {
  if (rendering === 0) renderCalls.count++;
  rendering++;
  try {
    return assemble(text, snippets, room, max, from, to);
  } finally {
    rendering--;
  }
}

function assemble(text: string, snippets: readonly Snippet[], room: number, max: number, from: number, to: number): string {
  // Safeguard S20 (docs/safeguards.md): the size is checked while the text is put together, piece by piece.
  const tooMuch = (): DiceError => new DiceError(message('tooMuchOutput', { max }));
  let out = '';
  let used = 0;
  let pos = from;
  for (const snippet of [...snippets].sort((a, b) => a.start - b.start)) {
    if (snippet.start < pos || snippet.end > to) continue;
    const before = text.slice(pos, snippet.start);
    used += before.length;
    if (used > room) throw tooMuch();
    const piece = snippet.text(room - used);
    used += piece.length;
    if (used > room) throw tooMuch();
    out += before + piece;
    pos = snippet.end;
  }
  const rest = text.slice(pos, to);
  if (used + rest.length > room) throw tooMuch();
  return out + rest;
}

/** What the breakdown shows of a die. Its marks may change until the end of the roll. */
export type Shown = Pick<Die, 'value' | 'marks'>;

const listOf = (dice: readonly Shown[]): string => `[${dice.map((die) => `${formatNumber(die.value)}${die.marks}`).join(', ')}]`;

/** The dice of a term as `[3, 5d]`, or the text the faces give for themselves (`d66%`, `dS`). */
export function addDiceSnippet(scope: Scope, node: Span, dice: readonly Die[], negative: boolean, shownText: string | null): void {
  let shown = dice;
  const snippet: Snippet = { start: node.start, end: node.end, text: () => (negative ? '-' : '') + (shownText ?? listOf(shown)) };
  if (shownText === null) snippet.sort = (order) => void (shown = ranked(dice, order));
  scope.snippets.push(snippet);
}

/** `{4d6 + 2d8}sd`: puts in order the dice of each term of the group, inside a function or a saved formula too. `from` is how many snippets there were before it. */
export function sortDice(snippets: readonly Snippet[], order: 'asc' | 'desc', from = 0): void {
  for (let i = from; i < snippets.length; i++) snippets[i].sort?.(order);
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
  const { output } = scope.run.limits;
  const shown = (room: number): string => {
    const text = render(inner.text, inner.snippets, room, output);
    return trim ? text.trim() : text;
  };
  scope.snippets.push({
    start: node.start,
    end: node.end,
    text: (room) => (parenthesized ? `(${shown(room - 2)})` : shown(room)),
    sort: (order) => sortDice(inner.snippets, order),
  });
}

/**
 * The breakdown of a function call: every roll of an argument, apart by "; ",
 * and the dice the function rolled by itself after the ")".
 * `rollings[i]` are the snippets of each roll of argument `i`.
 */
export function addCallSnippets(scope: Scope, node: Extract<FormulaNode, { type: 'call' }>, rollings: readonly (readonly Snippet[][])[], thrown: readonly Shown[]): void {
  const { output } = scope.run.limits;
  node.args.forEach((arg, index) => {
    scope.snippets.push({
      start: arg.start,
      end: arg.end,
      text: (room) => {
        if (rollings[index].length === 0) return scope.text.slice(arg.start, arg.end);
        // Each roll is put together with the room that the ones before it left, "; " included.
        const parts: string[] = [];
        let used = 0;
        for (const snippets of rollings[index]) {
          const apart = parts.length > 0 ? 2 : 0;
          if (used + apart > room) throw new DiceError(message('tooMuchOutput', { max: output }));
          const part = render(scope.text, snippets, room - used - apart, output, arg.start, arg.end);
          used += apart + part.length;
          parts.push(part);
        }
        return parts.join('; ');
      },
      sort: (order) => {
        for (const snippets of rollings[index]) sortDice(snippets, order);
      },
    });
  });
  if (thrown.length > 0) scope.snippets.push({ start: node.end, end: node.end, text: () => listOf(thrown) });
}
