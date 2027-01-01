/**
 * The basic reading of characters that the parsers share: a text with a
 * position, spaces, digits, numbers, names and pieces of text. What a
 * character means is for each parser to say, because it depends on where it
 * is (`d` starts a die in `d20`, a drop in `4d6d1` and a name in `dex`).
 */
import { message } from './messages.ts';
import { DiceError } from './errors.ts';

// Safeguard S7 (docs/safeguards.md): the largest number that can be written is 1 000 000 000.
/**
 * The largest number that can be written, to keep a typo from hanging the program.
 *
 * @category Notations
 */
export const MAX_NUMBER = 1_000_000_000;

/**
 * Is `c` a digit from 0 to 9? `undefined`, past the end of a text, is not.
 *
 * @category Notations
 */
export const isDigit = (c: string | undefined): boolean => {
  const code = c === undefined ? 0 : c.charCodeAt(0);
  return code >= 48 && code <= 57;
};
// The checks below look at the code of the character first: the ASCII ones are the common case, and a regex per character was the slowest part of reading. Above 127 the regexes are the answer, as before (`\s` includes Unicode spaces).
/**
 * Is `c` a letter without an accent, a digit or `_`?
 *
 * @category Notations
 */
export const isWord = (c: string | undefined): boolean => {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return code < 128 ? (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 : /\w/.test(c);
};
/**
 * Can a name start with `c`: a letter without an accent, or `_`?
 *
 * @category Notations
 */
export const isNameStart = (c: string | undefined): boolean => {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return code < 128 ? (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 : /[A-Za-z_]/.test(c);
};
/**
 * Is `c` a space, a tab or the end of a line?
 *
 * @category Notations
 */
export const isSpace = (c: string | undefined): boolean => {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return code < 128 ? code === 32 || (code >= 9 && code <= 13) : /\s/.test(c);
};

/**
 * A text and a cursor that goes over it, for the parser of a notation.
 *
 * @category Notations
 */
export class TextReader {
  /** The cursor: the offset in `text` of the next character, from 0. */
  position = 0;
  /** The text. */
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  /** The character `offset` places after the cursor, or undefined past the end. */
  peek(offset = 0): string | undefined {
    return this.text[this.position + offset];
  }

  /** Is the cursor at the end of the text? */
  get done(): boolean {
    return this.position >= this.text.length;
  }

  /** Does `text` start at `at` (the cursor by default)? */
  startsWith(text: string, at = this.position): boolean {
    return this.text.startsWith(text, at);
  }

  /** Does `token`, written in lower case, start at the cursor, in any case? */
  startsWithIgnoreCase(token: string): boolean {
    for (let k = 0; k < token.length; k++) {
      if (this.text[this.position + k]?.toLowerCase() !== token[k]) return false;
    }
    return true;
  }

  /** The text from `from` up to, not including, `to`. */
  slice(from: number, to: number): string {
    return this.text.slice(from, to);
  }

  /** The text from `from` to the end. */
  rest(from = this.position): string {
    return this.text.slice(from);
  }

  /**
   * The error for the character at `at` (the cursor by default), which cannot be there, or for a text that ends too early.
   * It is not thrown: `throw reader.unexpected()`. An error shows the positions from 1, and a node has them from 0.
   */
  unexpected(at = this.position): DiceError {
    const code = this.text.codePointAt(at);
    return new DiceError(code === undefined ? message('endsEarly') : message('unexpected', { char: String.fromCodePoint(code), pos: at + 1 }));
  }

  /** Goes past `text`, which has to be at the cursor. Throws a `DiceError` that says what is missing, or what is in its place. */
  expect(text: string): void {
    if (!this.startsWith(text)) throw this.done ? new DiceError(message('missing', { close: text })) : this.unexpected();
    this.position += text.length;
  }

  /** Puts the cursor at the next character that is not a space. */
  skipSpaces(): void {
    while (isSpace(this.text[this.position])) this.position++;
  }

  /** The digits under the cursor, or an empty text. */
  readDigits(): string {
    const from = this.position;
    while (isDigit(this.text[this.position])) this.position++;
    return this.text.slice(from, this.position);
  }

  /** `digits ['.' digits]` or `'.' digits`. */
  readNumberText(): string {
    const from = this.position;
    if (this.text[this.position] !== '.') this.readDigits();
    if (this.text[this.position] === '.' && isDigit(this.text[this.position + 1])) {
      this.position++;
      this.readDigits();
    }
    return this.text.slice(from, this.position);
  }

  /** The value of a number that was read as text; a number above `MAX_NUMBER` is an error. */
  numberValue(text: string): number {
    const value = Number(text);
    if (value > MAX_NUMBER) throw new DiceError(message('tooLarge', { number: text }));
    return value;
  }

  /**
   * A number, decimals included. It is 0 when there is none here, and `readInteger` gives null: look first, with `isDigit(reader.peek())`
   * (compromise C15, docs/compromises.md).
   */
  readNumber(): number {
    return this.numberValue(this.readNumberText());
  }

  /** Whole digits, or null when the next character is not a digit. */
  readInteger(): number | null {
    return isDigit(this.text[this.position]) ? this.numberValue(this.readDigits()) : null;
  }

  /** A word: the character under the cursor, which the caller has checked, and the word characters after it. */
  readName(): string {
    const from = this.position;
    this.position++;
    while (isWord(this.text[this.position])) this.position++;
    return this.text.slice(from, this.position);
  }
}
