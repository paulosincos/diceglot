import { isMessage, textMessage } from './messages.ts';
import type { DiceMessage, MessageCode } from './messages.ts';

/**
 * Every failure of the dice engine. `message` is the complete English text, and
 * `detail` is the same message with its code and values, for a program that
 * wants to say it in its own words.
 *
 * @category Errors
 */
export class DiceError extends Error {
  /** The message with its code and values. */
  readonly detail: DiceMessage;

  /**
   * Another notation that reads the formula, when this one could not. `roll` sets it when the failure is one of reading
   * and the other notation reads the formula and it has dice or a function; a program may suggest it.
   */
  declare readonly otherNotation?: string;

  /**
   * @param detail - a message, or a text (a text is the same as a message of the code `text`).
   * @param otherNotation - the notation that reads the formula instead, when there is one.
   */
  constructor(detail: DiceMessage | string, otherNotation?: string) {
    const given = isMessage(detail) ? detail : textMessage(String(detail));
    super(given.text);
    this.name = 'DiceError';
    this.detail = given;
    if (otherNotation !== undefined) this.otherNotation = otherNotation;
  }

  /** The same as `detail.code`. */
  get code(): MessageCode {
    return this.detail.code;
  }
}

/** Is it a `DiceError` of another copy of the package? The engine takes only the ones of its own. */
export const isOfAnotherCopy = (e: unknown): boolean => e instanceof Error && !(e instanceof DiceError) && e.name === 'DiceError' && isMessage((e as Partial<DiceError>).detail);

/** Did the stack of JavaScript overflow? V8 says "Maximum call stack size exceeded", and Firefox "too much recursion". */
export function isStackOverflow(e: unknown): boolean {
  return e instanceof RangeError && /call stack|too much recursion/i.test(e.message);
}
