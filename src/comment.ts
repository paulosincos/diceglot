/** What a notation with a free text after the formula can say about it: a piece of a roll there that was not rolled (decision D96). */
import { message } from './messages.ts';
import type { DiceMessage } from './messages.ts';

/** Marks that a person writes to make a comment on purpose. */
const ON_PURPOSE = /^\s*(?:\\|#|\/\/)/;
/** Only right after the formula: `x 2`, `adv`, `keep 3`. Farther on, they are words of a sentence. */
const AT_START = /^\s*(?:[x×÷]\s*\d+|(?:adv|dis|advantage|disadvantage)(?![\p{L}\d])|(?:keep|drop)(?:\s+(?:the\s+)?(?:highest|lowest))?(?:\s+\d+)?(?![\p{L}\d]))/iu;
/** In any place, after what the first group has: dice with their number, or an operator after a space with a number or a die after it. */
const ANYWHERE = /(^|[^\p{L}\d])(\d+d(?:\d+|%)|[-+*/×÷%^]\s*(?:\d*d(?:\d+|%)|\d+))(?![\p{L}\d])/iu;

/**
 * The notes about the free text that starts at `end` of `text`: one when it has a piece that looks like a roll, such as the
 * `+ 2d6` of `1d8 slashing + 2d6 fire`, and none for a comment that starts with `\`, `#` or `//`, which is on purpose. A notation
 * that takes any text after the formula can give them in `NotedReading.notes`, so the person knows that the piece was not rolled.
 *
 * @example
 * ```ts
 * notesOfComment('1d20 attack + 5', 4)[0].text; // → '"+ 5" at position 13 is in the comment, and it was not rolled.'
 * notesOfComment('1d20 attack of 5 orcs', 4); // → []
 * ```
 * @category Notations
 */
export function notesOfComment(text: string, end: number): DiceMessage[] {
  const comment = text.slice(end);
  if (ON_PURPOSE.test(comment)) return [];
  const first = AT_START.exec(comment);
  if (first) return [notRolled(first[0], end)];
  const anywhere = new RegExp(ANYWHERE, 'giu');
  for (let found = anywhere.exec(comment); found !== null; found = anywhere.exec(comment)) {
    const [, before, piece] = found;
    // The sign of `AC-15` is a hyphen, and the one of `(+2)` and `atk +2` is not.
    if (/^\d/.test(piece) || before === '' || /[\s([]/.test(before)) return [notRolled(piece, end + found.index + before.length)];
  }
  return [];
}

/** The note of a piece of the text that starts at `from`, with no spaces around it. */
function notRolled(piece: string, from: number): DiceMessage {
  const text = piece.trim();
  return message('notRolled', { text, pos: from + piece.indexOf(text) + 1 });
}
