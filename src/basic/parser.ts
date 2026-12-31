/**
 * The basic notation (docs/notations/basic.md): the usual arithmetic, with dice in it, and nothing else (decision D78).
 *
 *   formula := sum
 *   sum     := [sign] product (sign product)*
 *   product := value (('*' | '/') value)*
 *   value   := number | [number] 'd' number | '(' sum ')'
 *   sign    := '+' | '-'
 *
 * Spaces go around the operators and the parentheses, and never inside a die. A chain of operators is a loop, and only a
 * parenthesis is a call.
 */
import { DiceError, TextReader, isDigit, message } from '../kit.ts';
import type { FormulaNode, Notation, ReadContext, Reading } from '../kit.ts';

function parseBasic(text: string, { build, limits }: ReadContext): Reading {
  // Safeguard S5 and Safeguard S21 (docs/safeguards.md): the length is checked first, before anything is read.
  if (text.length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
  const reader = new TextReader(text);
  let depth = 0;

  /** The operator at the cursor, when it is one of these two, after any spaces; or null. The cursor goes past it. */
  const operator = <T extends string>(one: T, other: T): T | null => {
    reader.skipSpaces();
    const char = reader.peek();
    if (char !== one && char !== other) return null;
    reader.position++;
    return char as T;
  };
  const sign = (): '+' | '-' | null => operator('+', '-');

  /** The faces of the die whose `d` is before the cursor. */
  const faces = (): number => {
    const place = reader.position;
    if (!isDigit(reader.peek())) {
      reader.skipSpaces();
      // `1d`, `1d + 2` and `(1d)` have no faces. In `1dF` and `d%`, the character is what is wrong.
      const ends = reader.done || reader.position > place || '+-*/)'.includes(reader.peek() as string);
      throw ends ? new DiceError(message('missingFaces', { pos: place })) : reader.unexpected();
    }
    const value = reader.readInteger() as number;
    if (value === 0) throw new DiceError(message('noFaces'));
    return value;
  };

  /** A number, a die or a sum in parentheses, after any spaces. */
  const value = (): FormulaNode => {
    reader.skipSpaces();
    const start = reader.position;
    if (reader.peek() === '(') {
      reader.position++;
      const expr = sum();
      if (reader.done) throw new DiceError(message('missingClose'));
      reader.expect(')');
      return build.paren({ expr, start, end: reader.position });
    }
    const written = reader.readInteger();
    const count = written === null ? null : build.number({ value: written, start, end: reader.position });
    if (reader.startsWithIgnoreCase('d')) {
      reader.position++;
      return build.dice({ count, faces: faces(), start, end: reader.position });
    }
    if (count === null) throw reader.peek() === ')' && depth === 1 ? new DiceError(message('unmatchedClose')) : reader.unexpected();
    return count;
  };

  const product = (): FormulaNode => {
    let left = value();
    for (let op = operator('*', '/'); op !== null; op = operator('*', '/')) left = build.binary({ op, left, right: value() });
    return left;
  };

  /** Ends at a character that is not a space, or at the end of the text. */
  const sum = (): FormulaNode => {
    // Safeguard S6 (docs/safeguards.md): the depth of expressions is limited.
    if (++depth > limits.depth) throw new DiceError(message('tooDeep'));
    reader.skipSpaces();
    const start = reader.position;
    const first = sign();
    let left = product();
    if (first !== null) left = build.sign({ sign: first, expr: left, start, end: left.end });
    for (let op = sign(); op !== null; op = sign()) left = build.binary({ op, left, right: product() });
    depth--;
    return left;
  };

  reader.skipSpaces();
  if (reader.done) throw new DiceError(message('empty'));
  const tree = sum();
  if (!reader.done) throw reader.peek() === ')' ? new DiceError(message('unmatchedClose')) : reader.unexpected();
  return { tree };
}

/**
 * The basic notation: the usual arithmetic with dice in it, such as `1d6+2` and `(2d8 + 1d4) * 2`. It has `+`, `-`, `*`, `/`
 * and parentheses, and a division is not rounded. Anything else is an error, so it is for a program that wants simple formulas
 * only. It is not the notation of another program.
 *
 * @category Notations
 */
export const basic: Notation = {
  name: 'basic',
  read: parseBasic,
  suggestsOthers: true,
};
