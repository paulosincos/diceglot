/**
 * The basic reading of characters that the parsers share: a text with a
 * position, spaces, digits, numbers, names and pieces of text. What a
 * character means is for each parser to say, because it depends on where it
 * is (`d` starts a die in `d20`, a drop in `4d6d1` and a name in `dex`).
 */
import { message } from './messages.ts';
import { DiceError } from './errors.ts';

/** The largest number that can be written, to keep a typo from hanging the program. */
export const MAX_NUMBER = 1_000_000_000;
/** The longest formula, in characters as written (spaces included). */
export const MAX_LENGTH = 1000;
/** Expressions inside expressions, counting signs. */
export const MAX_DEPTH = 100;

export const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
export const isWord = (c: string | undefined): boolean => c !== undefined && /\w/.test(c);
export const isNameStart = (c: string | undefined): boolean => c !== undefined && /[A-Za-z_]/.test(c);
export const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

export class Reader {
  /** The cursor: the offset in `s` of the next character. */
  i = 0;
  readonly s: string;

  constructor(s: string) {
    this.s = s;
  }

  /** The character `offset` places after the cursor, or undefined past the end. */
  peek(offset = 0): string | undefined {
    return this.s[this.i + offset];
  }

  /** Is the cursor at the end of the text? */
  get done(): boolean {
    return this.i >= this.s.length;
  }

  /** Does `text` start at `at` (the cursor by default)? */
  startsWith(text: string, at = this.i): boolean {
    return this.s.startsWith(text, at);
  }

  /** Does `token`, written in lower case, start at the cursor, in any case? */
  startsWithIgnoreCase(token: string): boolean {
    for (let k = 0; k < token.length; k++) {
      if (this.s[this.i + k]?.toLowerCase() !== token[k]) return false;
    }
    return true;
  }

  /** The text from `from` up to, not including, `to`. */
  slice(from: number, to: number): string {
    return this.s.slice(from, to);
  }

  /** The text from `from` to the end. */
  rest(from = this.i): string {
    return this.s.slice(from);
  }

  skipSpaces(): void {
    while (isSpace(this.s[this.i])) this.i++;
  }

  readDigits(): string {
    const from = this.i;
    while (isDigit(this.s[this.i])) this.i++;
    return this.s.slice(from, this.i);
  }

  /** `digits ['.' digits]` or `'.' digits`. */
  readNumberText(): string {
    const from = this.i;
    if (this.s[this.i] !== '.') this.readDigits();
    if (this.s[this.i] === '.' && isDigit(this.s[this.i + 1])) {
      this.i++;
      this.readDigits();
    }
    return this.s.slice(from, this.i);
  }

  /** The value of a number that was read as text; a number above `MAX_NUMBER` is an error. */
  numberValue(text: string): number {
    const value = Number(text);
    if (value > MAX_NUMBER) throw new DiceError(message('tooLarge', { number: text }));
    return value;
  }

  /** A number, decimals included. */
  readNumber(): number {
    return this.numberValue(this.readNumberText());
  }

  /** Whole digits, or null when the next character is not a digit. */
  readInteger(): number | null {
    return isDigit(this.s[this.i]) ? this.numberValue(this.readDigits()) : null;
  }

  /** A word: the character under the cursor, which the caller has checked, and the word characters after it. */
  readName(): string {
    const from = this.i;
    this.i++;
    while (isWord(this.s[this.i])) this.i++;
    return this.s.slice(from, this.i);
  }
}

/** For each `[` of `s`, the offset of the `]` that balances it, counting single brackets; -1 for it when there is none, and for any other character. One pass. */
export function bracketMatches(s: string): Int32Array {
  const match = new Int32Array(s.length).fill(-1);
  const open: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '[') open.push(i);
    else if (s[i] === ']') {
      const from = open.pop();
      if (from !== undefined) match[from] = i;
    }
  }
  return match;
}

/**
 * Where the `[[` at `i` is closed: the offset just past its `]]`, or null. The brackets are counted until they
 * balance, so `[[a>[[1]] ]]` and `[[1d6[fire]]]` close at the end, and `[[fogo] 1d6` never closes.
 * `match` is `bracketMatches(s)`, for a text that is asked about many times.
 */
export function linkEnd(s: string, i: number, match: Int32Array = bracketMatches(s)): number | null {
  if (s[i] !== '[' || s[i + 1] !== '[') return null;
  const close = match[i];
  return close > i + 1 && s[close - 1] === ']' ? close + 1 : null;
}
