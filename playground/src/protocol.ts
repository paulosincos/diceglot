import type { DiceMessage, Failure, Outcome, PartPreview, Redistribute, RollPart } from 'diceglot';
import type { Source, State } from './state.ts';

/** What the page asks the Worker for. `state` is the raw state of the screen when the roll was made. */
export type Request =
  /** To roll the formula of the state. */
  | { kind: 'roll'; state: State; source: Source }
  /** The parts of a result. */
  | { kind: 'edit'; state: State; outcome: Outcome }
  /** Where the dice of a list of parts go, with nothing rolled. */
  | { kind: 'preview'; state: State; parts: RollPart[]; redistribute: Redistribute }
  /** To roll what is missing in a list of parts. */
  | { kind: 'rollParts'; state: State; parts: RollPart[]; redistribute: Redistribute; source: Source };

/** What the Worker gives back: what was asked for, the mistake in a formula, or the message of anything else that was thrown. */
export type Response =
  | { kind: 'outcome'; outcome: Outcome }
  | { kind: 'failure'; failure: Failure }
  | { kind: 'parts'; parts: RollPart[] }
  | { kind: 'preview'; preview: PartPreview[] }
  /** A mistake in the text of the parts, while a person types. */
  | { kind: 'mistake'; error: DiceMessage }
  | { kind: 'error'; name: string; message: string };
