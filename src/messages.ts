/**
 * The messages of the dice engine. The engine never translates anything: every
 * message is a code, the values it needs and the English text, already
 * written in full. A program that uses the engine can show `text` as it is,
 * or choose its own words for each `code`. `MessageVars` is the list of codes,
 * so a program that has a text for each code in a `Record<MessageCode, ...>`
 * is told by the compiler when a code is missing. A notation in another package
 * adds its own codes to it (D86).
 */

/**
 * One entry for each message, with the values it carries. A package with a notation adds its own codes with
 * `declare module 'diceglot'`, and each one starts with the name of the notation, as in `'pool/tooFew'`.
 *
 * @category Errors
 */
export interface MessageVars {
  /** The formula has nothing to roll. */
  empty: Record<string, never>;
  /** A `)` that closes nothing. */
  unmatchedClose: Record<string, never>;
  /** A character the notation does not expect, at `pos`. In every message, `pos` counts from 1. */
  unexpected: { char: string; pos: number };
  /** The formula stops where something more is needed, such as `2d6+`. */
  endsEarly: Record<string, never>;
  /** A `(` is never closed. */
  missingClose: Record<string, never>;
  /** The number of dice is not a whole number. */
  wholeDice: Record<string, never>;
  /** A number is larger than the engine reads. `number` is the number as written. */
  tooLarge: { number: string };
  /** A modifier on percent or stunt dice, which only take regular dice modifiers. */
  modifiersRegular: Record<string, never>;
  /** A condition (such as `>4`) on percent or stunt dice. */
  conditionsRegular: Record<string, never>;
  /** A modifier that is not in the notation, at `pos`. */
  unknownModifier: { name: string; pos: number };
  /** A stunt die rolled with a count other than one. */
  stuntOne: Record<string, never>;
  /** A `[` of a list of faces is never closed. */
  missingBracket: Record<string, never>;
  /** The faces between `[` and `]` do not look like a list or a range. */
  facesShape: { inside: string };
  /** A condition the notation does not know, at `pos`. */
  unknownCondition: { pos: number };
  /** A condition that has no number after it. */
  conditionNumber: { condition: string };
  /** A division by zero. */
  divZero: Record<string, never>;
  /** Only the engine knows the name; where it can be found is for the program to say. */
  unknownName: { name: string };
  /** A saved formula that uses itself, directly or through other saved formulas. */
  selfRef: { name: string };
  /** Saved formulas inside saved formulas, more than `max` of them, and none uses itself. `name` is the first one that is too many. */
  namesTooDeep: { name: string; max: number };
  /** A message inside another one: the saved formula that failed, and why. */
  savedFormula: { name: string; message: DiceMessage };
  /** The roll needs more dice than `max`. */
  tooManyDice: { max: number };
  /** The roll uses saved formulas, or table cells that are formulas, more than `max` times. */
  tooManyNames: { max: number };
  /** A die with no face. */
  noFaces: Record<string, never>;
  /** A die with a face number that is too large. */
  faceTooLarge: Record<string, never>;
  /** A closing character is missing. `close` is the one that is expected. */
  missing: { close: string };
  /** A `d` with no faces after it, at `pos`. */
  missingFaces: { pos: number };
  /** A character at `pos` that the notation does not know, such as `×`, in a formula that it reads with `instead` in its place. */
  useInstead: { char: string; pos: number; instead: string };
  /** A `^` where the notation writes `**` for a power, at `pos`. */
  usePower: { pos: number };
  /** A modifier that repeats or conflicts with another one, at `pos`. */
  repeatedModifier: { name: string; pos: number };
  /** A failure condition (`f`) with no success target, at `pos`. */
  failureAlone: { pos: number };
  /** Text after a space that looks like a roll, so it is not part of the roll. `text` is the text and `pos` is where it starts. */
  textLooksLikeDice: { text: string; pos: number };
  /** A function that is not in the registry, at `pos`. */
  unknownFunction: { name: string; pos: number };
  /** A function that got the wrong number of arguments. */
  functionArgs: { name: string };
  /** The formula has more levels of expressions than the engine reads. */
  tooDeep: Record<string, never>;
  /** The formula has more than `max` characters. */
  tooLong: { max: number };
  /** A roll that does more than `max` steps of work (see `Limits.steps`). */
  tooManySteps: { max: number };
  /** A breakdown, or the text of a table cell, longer than `max` characters (see `Limits.output`). */
  tooMuchOutput: { max: number };
  /** The result is infinite or not a number. */
  notFinite: Record<string, never>;
  /** A result that is not a number is used where a number is needed. */
  notNumber: Record<string, never>;
  /** `rollTotal` was asked for a result that is not one number: a list, a text or a tally. */
  notANumber: Record<string, never>;
  /** A list of results is used where one number is needed. */
  listHere: Record<string, never>;
  /** Two lists with different sizes are combined. `a` and `b` are the sizes. */
  listSizes: { a: number; b: number };
  /** A list has more than `max` results. */
  tooManyResults: { max: number };
  /** A group counts successes for more than one set of dice. */
  groupShape: Record<string, never>;
  /** The average was asked for a roll that counts successes or matches. */
  noAverage: Record<string, never>;
  /** The average was asked for dice of symbols. */
  averageSymbols: Record<string, never>;
  /** An argument of a function must be a whole number from `min` to `max`. `index` is the position of the argument, counting from 1. */
  argInteger: { index: number; name: string; min: number; max: number };
  /** A function that needs dice without a bonus got a bonus. */
  notParts: { name: string };
  /** A function that takes exactly one wild die got another count. */
  oneWildDie: { name: string };
  /** A function that needs dice got a formula with no dice. */
  needsDice: { name: string };
  /** A function that takes only d10 got another die. */
  onlyD10: { name: string };
  /** A function failed with a text. `name` is the function and `message` is the text. */
  functionFailed: { name: string; message: string };
  /** A function returned something the engine cannot use. */
  functionResult: { name: string };
  /** A modifier used on a group, where it only works on dice. */
  modifierGroup: { name: string };
  /** A modifier that exists, and that does not work on these dice, such as `cs` on a Fate die. `dice` is the dice as they are written, and `pos` counts from 1. */
  modifierDice: { name: string; pos: number; dice: string };
  /** A modifier after a calculation in parentheses, where it works only on dice and on sets, as in `(1d8 + 2)kh1`. `pos` counts from 1. */
  afterCalculation: { name: string; pos: number };
  /** A modifier that takes only a number got something else. `text` is what is written, `name` is the modifier, and `pos` counts from 1. */
  onlyNumber: { text: string; name: string; pos: number };
  /** A reroll that has no end, because there is always a highest and a lowest die. `once` is the modifier that rolls again once. `pos` counts from 1. */
  neverEnds: { text: string; pos: number; once: string };
  /** A modifier got a calculation or a name where only a written number works. */
  writtenNumber: { name: string };
  /** The number of times a formula is rolled, written before `sign`, is out of range. */
  timesRange: { sign: string; max: number; value: number };
  /** A comparison that is not the last thing in the formula. `pos` counts from 1. */
  comparisonLast: { name: string; pos: number };
  /** An operator beside another one, where the notation does not say which goes first. `example` is a formula with the parentheses that solve it. */
  twoResults: { name: string; example: string };
  /** An operator that works on each die has something before it that is not dice. */
  onlyDiceBefore: { name: string };
  /** A modifier has too few dice before it. `example` is a formula that has enough. `pos` counts from 1. */
  diceAtLeast: { name: string; pos: number; min: number; example: string };
  /** A modifier takes an exact number of dice, and got another. `example` is a formula that has it. `pos` counts from 1. */
  diceExactly: { name: string; pos: number; count: number; example: string };
  /** `[[...]]` that is not a table: the text between the brackets, as written. */
  tableShape: { target: string };
  /** A table is used where tables are not available. */
  noTables: Record<string, never>;
  /** The program has not read this table yet. It stops the roll, and the program rolls again once it has. */
  tableNotLoaded: { target: string };
  /** An error inside the formula of a table cell, with the table it came from. */
  tableCell: { target: string; message: DiceMessage };
  /** An error in one part of a list of parts (see `edit`). `index` is the place of the part in the list, counting from 1. */
  part: { index: number; message: DiceMessage };
  /** The average was asked for a formula that uses a table. */
  averageTable: Record<string, never>;
  // Safeguard S70 (docs/safeguards.md): only for a text of the program. An error of a notation or of the engine has a code of its own.
  /** Free text, from a function or modifier that fails with a string, or from the program. */
  text: { text: string };
  /** The notes of a roll are messages too. This one is of a notation: `text` looks like a piece of the roll, and it is in the comment. */
  notRolled: { text: string; pos: number };
  /** A note: a condition that no face of the dice meets, such as the `x10` of `3d6x10` in a notation where it is an explosion. `text` is what is written, and `pos` counts from 1. */
  neverMatches: { text: string; pos: number };
  /** Stunt points. */
  stuntPoints: { points: number };
  /** The note of a roll that fails critically. */
  criticalFailure: Record<string, never>;
  /** The note of a roll that succeeds critically. */
  criticalSuccess: Record<string, never>;
  /** The note of a critical success with a 10 on a Hunger die. */
  messyCritical: Record<string, never>;
  /** The note of a failure with a 1 on a Hunger die. */
  bestialFailure: Record<string, never>;
}

// Safeguard S45 (docs/safeguards.md): a `MessageCode` of the first version never leaves; a new one may be added (docs/versioning.md).
/**
 * The code of a message: one of the keys of `MessageVars`.
 *
 * @category Errors
 */
export type MessageCode = keyof MessageVars;

/**
 * A message: the code, its values, and the complete English text.
 *
 * @category Errors
 */
export type DiceMessage = {
  [C in MessageCode]: { code: C; vars: MessageVars[C]; text: string };
}[MessageCode];

/** The English text of each message, with a `{name}` for each value. */
// A code with a "/" is of another package, which has its text (D86).
const TEXTS: { [C in Exclude<MessageCode, `${string}/${string}`>]: string } = {
  empty: 'There is no formula to roll.',
  unmatchedClose: 'There is a ")" with no "(" before it.',
  unexpected: '"{char}" does not fit at position {pos}.',
  endsEarly: 'Something is missing at the end of the formula.',
  missingClose: 'A "(" was not closed.',
  wholeDice: 'Use a whole number of dice.',
  tooLarge: '{number} is over the largest number allowed.',
  modifiersRegular: 'Percent and stunt dice take no modifiers.',
  conditionsRegular: 'Percent and stunt dice take no conditions.',
  unknownModifier: 'There is no modifier "{name}", at position {pos}.',
  stuntOne: 'Stunt dice have no number before them but 1: write 1dS.',
  missingBracket: 'A "[" was not closed.',
  facesShape: '"[{inside}]" does not say the faces of a die. Write them as [3,5], [3-5] or [1,3,5].',
  unknownCondition: 'The condition at position {pos} is not valid.',
  conditionNumber: 'Write a number after "{condition}".',
  divZero: 'A number cannot be divided by zero.',
  unknownName: '"{name}" is not a known name.',
  selfRef: '"{name}" is used inside itself.',
  namesTooDeep: '"{name}" is inside too many other names: at most {max} can be one inside the other.',
  savedFormula: 'In the saved formula "{name}": {message}',
  tooManyDice: 'A roll has at most {max} dice.',
  tooManyNames: 'That uses saved formulas more than {max} times.',
  noFaces: 'There is no die without faces.',
  faceTooLarge: 'A face is over the largest number allowed.',
  missing: 'Missing "{close}".',
  missingFaces: 'The die at position {pos} needs its faces, such as d6.',
  useInstead: '"{char}" does not fit at position {pos}. Write "{instead}" in its place.',
  usePower: 'Write ** for powers, not ^ (position {pos}).',
  repeatedModifier: '"{name}" at position {pos} repeats or conflicts with another modifier.',
  failureAlone: '"f" at position {pos} only works with a success target, such as 3d6>4f1.',
  textLooksLikeDice: '"{text}" at position {pos} is after a space, so it does not count in the roll. Join it to the formula, or write \\ before it if it is a comment.',
  unknownFunction: 'Unknown function "{name}" at position {pos}.',
  functionArgs: 'Wrong number of arguments for {name}.',
  tooDeep: 'The formula has too many levels of parentheses.',
  tooLong: 'The formula is longer than {max} characters.',
  tooManySteps: 'That takes more than {max} steps to roll.',
  tooMuchOutput: 'The result is longer than {max} characters.',
  notFinite: 'The result is not a valid number.',
  notNumber: 'This result is not a number and cannot be used here.',
  notANumber: 'The result is not one number.',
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
  onlyD10: '{name} takes only d10.',
  functionFailed: '{name}: {message}',
  functionResult: 'The function {name} returned an invalid result.',
  modifierGroup: '{name} only works on dice, not on a group.',
  modifierDice: '"{name}" at position {pos} does not work on {dice}.',
  afterCalculation: '"{name}" at position {pos} is after a calculation. It works on dice and on sets: for a set of one, write a comma before the ")".',
  onlyNumber: '"{text}" at position {pos}: "{name}" takes only a number, such as {name}2.',
  neverEnds: '"{text}" at position {pos} would never end: there is always a highest and a lowest die. Use "{once}" to roll it again once.',
  writtenNumber: '"{name}" needs a written number, such as {name}2: a calculation or a name does not work here.',
  timesRange: 'The number before "{sign}" goes from 1 to {max}; it is {value}.',
  comparisonLast: '"{name}" at position {pos}: a formula has one comparison, and it comes last, outside of any parentheses.',
  twoResults: '"{name}" next to another operator can have two results. Use parentheses to say what goes first, as in {example}.',
  onlyDiceBefore: '"{name}" works on each die, so what is before it can only have dice, as in 4d6{name}2 or (2d6 + 1d8){name}2.',
  diceAtLeast: '"{name}" at position {pos} is for {min} dice or more, such as {example}.',
  diceExactly: '"{name}" at position {pos} is for {count} dice, such as {example}.',
  tableShape: '"[[{target}]]" is not a table: write [[Note#Heading]] or [[Note#Heading|2]], with the number of the column.',
  noTables: 'Tables cannot be used here.',
  tableNotLoaded: 'The table "{target}" is not loaded.',
  tableCell: 'Table "{target}": {message}',
  part: 'Part {index}: {message}',
  averageTable: 'The average is not available with a table.',
  text: '{text}',
  notRolled: '"{text}" at position {pos} is in the comment, and it was not rolled.',
  neverMatches: '"{text}" at position {pos} does nothing: these dice have no such face.',
  stuntPoints: '{points} Stunt Points',
  criticalFailure: 'Critical failure',
  criticalSuccess: 'Critical success',
  messyCritical: 'Messy critical',
  bestialFailure: 'Bestial failure',
};

/**
 * Is `value` shaped like a message? A function written in plain JavaScript can give anything.
 *
 * @category Errors
 */
export function isMessage(value: unknown): value is DiceMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { code, vars, text } = value as { code?: unknown; vars?: unknown; text?: unknown };
  return typeof code === 'string' && typeof text === 'string' && typeof vars === 'object' && vars !== null;
}

/** A value of a message as it is written in the text: a message inside another one is its own text. */
const shown = (value: unknown): string => (isMessage(value) ? value.text : String(value));

/**
 * Builds a message: `message('divZero')`, `message('unexpected', { char: '$', pos: 4 })`.
 * The second argument holds the values of the message, and a message that has none takes no second argument.
 * A code that another package added, such as `'pool/tooFew'`, is not for this function: write `{ code, vars, text }`.
 *
 * @category Errors
 */
// The argument type is written in place, not as a named type, so that the API has no export that is not in the index.
export function message<C extends Exclude<MessageCode, `${string}/${string}`>>(code: C, ...args: MessageVars[C] extends Record<string, never> ? [] : [vars: MessageVars[C]]): DiceMessage {
  const vars: MessageVars[C] = (args[0] ?? {}) as MessageVars[C];
  const values = vars as Record<string, unknown>;
  // A package adds its codes to the type, and not to these texts.
  if (!Object.prototype.hasOwnProperty.call(TEXTS, code)) throw new TypeError(`message: the package has no text for the code ${JSON.stringify(code)}. A message with a code of your own is an object: { code, vars, text }.`);
  const text = TEXTS[code].replace(/\{(\w+)\}/g, (whole: string, name: string) => (name in values ? shown(values[name]) : whole));
  return { code, vars, text } as DiceMessage;
}

/**
 * A message that is only text, such as the one a function gives with `fail('...')`.
 *
 * @category Errors
 */
export function textMessage(text: string): DiceMessage {
  return message('text', { text });
}
