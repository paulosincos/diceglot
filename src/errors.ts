import { isMessage, textMessage } from './messages.ts';
import type { DiceMessage } from './messages.ts';

/**
 * Every failure of the dice engine. `message` is the complete English text, and
 * `detail` is the same message with its code and values, for a program that
 * wants to say it in its own words.
 */
export class DiceError extends Error {
  readonly detail: DiceMessage;

  /** A text is the same as a message of the code `text`. */
  constructor(detail: DiceMessage | string) {
    const given = isMessage(detail) ? detail : textMessage(String(detail));
    super(given.text);
    this.name = 'DiceError';
    this.detail = given;
  }
}
