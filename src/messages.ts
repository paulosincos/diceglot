/**
 * The messages of the dice engine. The engine never translates anything: every
 * message is a code, the values it needs and the English text, already
 * written in full. A program that uses the engine can show `text` as it is,
 * or choose its own words for each `code`. `MessageVars` is the list of codes,
 * so a program that has a text for each code in a `Record<MessageCode, ...>`
 * is told by the compiler when a code is missing.
 */

/** One entry for each message, with the values it carries. */
export interface MessageVars {
  empty: Record<string, never>;
  unmatchedClose: Record<string, never>;
  unexpected: { char: string; pos: number };
  endsEarly: Record<string, never>;
  missingClose: Record<string, never>;
  wholeDice: Record<string, never>;
  tooLarge: { number: string };
  modifiersRegular: Record<string, never>;
  conditionsRegular: Record<string, never>;
  unknownModifier: { name: string; pos: number };
  stuntOne: Record<string, never>;
  missingBracket: Record<string, never>;
  facesShape: { inside: string };
  unknownCondition: { pos: number };
  conditionNumber: { condition: string };
  divZero: Record<string, never>;
  /** Only the engine knows the name; where it can be found is for the program to say. */
  unknownName: { name: string };
  selfRef: { name: string };
  /** A message inside another one: the saved formula that failed, and why. */
  savedFormula: { name: string; message: DiceMessage };
  tooManyDice: { max: number };
  tooManyNames: { max: number };
  noFaces: Record<string, never>;
  faceTooLarge: Record<string, never>;
  missing: { close: string };
  missingFaces: { pos: number };
  usePower: { pos: number };
  repeatedModifier: { name: string; pos: number };
  failureAlone: { pos: number };
  textLooksLikeDice: { text: string; pos: number };
  unknownFunction: { name: string; pos: number };
  functionArgs: { name: string };
  tooDeep: Record<string, never>;
  tooLong: { max: number };
  notFinite: Record<string, never>;
  notNumber: Record<string, never>;
  listHere: Record<string, never>;
  listSizes: { a: number; b: number };
  tooManyResults: { max: number };
  groupShape: Record<string, never>;
  noAverage: Record<string, never>;
  averageSymbols: Record<string, never>;
  argInteger: { index: number; name: string; min: number; max: number };
  notParts: { name: string };
  oneWildDie: { name: string };
  needsDice: { name: string };
  functionFailed: { name: string; message: string };
  functionResult: { name: string };
  modifierGroup: { name: string };
  /** `[[...]]` that is not a table: the text between the brackets, as written. */
  tableShape: { target: string };
  noTables: Record<string, never>;
  /** The program has not read this table yet. It stops the roll, and the program rolls again once it has. */
  tableNotLoaded: { target: string };
  /** An error inside the formula of a table cell, with the table it came from. */
  tableCell: { target: string; message: DiceMessage };
  averageTable: Record<string, never>;
  /** Free text, from a function or modifier that fails with a string, or from the program. */
  text: { text: string };
  /** The notes of a roll are messages too. */
  stuntPoints: { points: number };
  criticalFailure: Record<string, never>;
}

export type MessageCode = keyof MessageVars;

/** A message: the code, its values, and the complete English text. */
export type DiceMessage = {
  [C in MessageCode]: { code: C; vars: MessageVars[C]; text: string };
}[MessageCode];

/** The arguments of `message`: the values, or nothing for a message that has none. */
type VarsArg<C extends MessageCode> = MessageVars[C] extends Record<string, never> ? [] : [vars: MessageVars[C]];

/** The English text of each message, with a `{name}` for each value. */
const TEXTS: { [C in MessageCode]: string } = {
  empty: 'The formula is empty.',
  unmatchedClose: 'Unmatched ")".',
  unexpected: 'Unexpected "{char}" at position {pos}.',
  endsEarly: 'The formula ends too early.',
  missingClose: 'Missing ")".',
  wholeDice: 'The number of dice must be a whole number.',
  tooLarge: '{number} is too large.',
  modifiersRegular: 'Modifiers only work on regular dice, not on percent or stunt dice.',
  conditionsRegular: 'Conditions only work on regular dice, not on percent or stunt dice.',
  unknownModifier: 'Unknown modifier "{name}" at position {pos}.',
  stuntOne: 'Stunt dice are rolled one at a time: write 1dS.',
  missingBracket: 'Missing "]".',
  facesShape: 'Faces "[{inside}]" should look like [3,5], [3-5] or [1,3,5].',
  unknownCondition: 'Unknown condition at position {pos}.',
  conditionNumber: 'The condition "{condition}" needs a number.',
  divZero: 'Division by zero.',
  unknownName: '"{name}" is not a known name.',
  selfRef: '"{name}" refers to itself.',
  savedFormula: 'Saved formula "{name}": {message}',
  tooManyDice: 'That is more than {max} dice.',
  tooManyNames: 'That uses saved formulas more than {max} times.',
  noFaces: 'A die needs at least one face.',
  faceTooLarge: 'A face is too large.',
  missing: 'Missing "{close}".',
  missingFaces: 'The die at position {pos} needs its faces, such as d6.',
  usePower: 'Write ** for powers, not ^ (position {pos}).',
  repeatedModifier: '"{name}" at position {pos} repeats or conflicts with another modifier.',
  failureAlone: '"f" at position {pos} only works with a success target, such as 3d6>4f1.',
  textLooksLikeDice: '"{text}" at position {pos} is after a space, so it does not count in the roll. Join it to the formula, or write \\ before it if it is a comment.',
  unknownFunction: 'Unknown function "{name}" at position {pos}.',
  functionArgs: 'Wrong number of arguments for {name}.',
  tooDeep: 'The formula has too many levels of parentheses.',
  tooLong: 'The formula is longer than {max} characters.',
  notFinite: 'The result is not a valid number.',
  notNumber: 'This result is not a number and cannot be used here.',
  listHere: 'Several results cannot be used here; only one number fits.',
  listSizes: 'Lists of different sizes cannot be combined: {a} and {b} results.',
  tooManyResults: 'That is more than {max} results.',
  groupShape: 'A group can only count successes for one set of dice. Separate the others with commas.',
  noAverage: 'The average is not available when counting successes or matches.',
  averageSymbols: 'The average is not available for narrative dice.',
  argInteger: 'Argument {index} of {name} must be a whole number from {min} to {max}.',
  notParts: '{name} needs dice without a bonus: write the bonus after the function.',
  oneWildDie: '{name} takes exactly one wild die.',
  needsDice: '{name} needs dice rolled in the formula.',
  functionFailed: '{name}: {message}',
  functionResult: 'The function {name} returned an invalid result.',
  modifierGroup: '{name} only works on dice, not on a group.',
  tableShape: '"[[{target}]]" is not a table: write [[Note#Heading]] or [[Note#Heading|2]], with the number of the column.',
  noTables: 'Tables cannot be used here.',
  tableNotLoaded: 'The table "{target}" is not loaded.',
  tableCell: 'Table "{target}": {message}',
  averageTable: 'The average is not available with a table.',
  text: '{text}',
  stuntPoints: '{points} Stunt Points',
  criticalFailure: 'Critical failure',
};

/** Is `value` shaped like a message? A function written in plain JavaScript can give anything. */
export function isMessage(value: unknown): value is DiceMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { code, vars, text } = value as { code?: unknown; vars?: unknown; text?: unknown };
  return typeof code === 'string' && typeof text === 'string' && typeof vars === 'object' && vars !== null;
}

/** A value of a message as it is written in the text: a message inside another one is its own text. */
const shown = (value: unknown): string => (isMessage(value) ? value.text : String(value));

/** Builds a message: `message('divZero')`, `message('unexpected', { char: '$', pos: 4 })`. */
export function message<C extends MessageCode>(code: C, ...args: VarsArg<C>): DiceMessage {
  const vars: MessageVars[C] = (args[0] ?? {}) as MessageVars[C];
  const values = vars as Record<string, unknown>;
  const text = TEXTS[code].replace(/\{(\w+)\}/g, (whole: string, name: string) => (name in values ? shown(values[name]) : whole));
  return { code, vars, text } as DiceMessage;
}

/** A message that is only text, such as the one a function gives with `fail('...')`. */
export function textMessage(text: string): DiceMessage {
  return message('text', { text });
}
