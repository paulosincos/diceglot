/**
 * The basic notation (docs/notations/basic.md): dice and whole numbers, added and subtracted, and nothing else (decision D78).
 *
 *   formula := [sign] term (sign term)*
 *   term    := number | [number] 'd' number
 *   sign    := '+' | '-'
 *
 * Spaces go around a sign and at the two ends, and never inside a die. It is one loop, so a long formula takes no stack.
 */
import { DiceError, TextReader, isDigit, message } from '../kit.ts';
import type { FormulaNode, Notation, ReadContext, Reading } from '../kit.ts';

function parseBasic(text: string, { build }: ReadContext): Reading {
  const reader = new TextReader(text);

  /** The sign at the cursor, after any spaces, or null. The cursor goes past it. */
  const sign = (): '+' | '-' | null => {
    reader.skipSpaces();
    const char = reader.peek();
    if (char !== '+' && char !== '-') return null;
    reader.position++;
    return char;
  };

  /** A number, or a die, after any spaces. */
  const term = (): FormulaNode => {
    reader.skipSpaces();
    const start = reader.position;
    const value = reader.readInteger();
    const count = value === null ? null : build.number({ value, start, end: reader.position });
    if (!reader.startsWithIgnoreCase('d')) {
      if (count === null) throw reader.unexpected();
      return count;
    }
    const die = reader.position;
    reader.position++;
    if (!isDigit(reader.peek())) {
      const place = reader.position;
      // `1d`, `1d + 2` and `1d+2` have no faces. In `1dF` and `d%`, the character is what is wrong.
      throw reader.done || sign() !== null || reader.position > place ? new DiceError(message('missingFaces', { pos: die + 1 })) : reader.unexpected();
    }
    const faces = reader.readInteger() as number;
    if (faces === 0) throw new DiceError(message('noFaces'));
    return build.dice({ count, faces, start, end: reader.position });
  };

  reader.skipSpaces();
  if (reader.done) throw new DiceError(message('empty'));
  const start = reader.position;
  const first = sign();
  let tree = term();
  if (first !== null) tree = build.sign({ sign: first, expr: tree, start, end: tree.end });
  for (let op = sign(); op !== null; op = sign()) tree = build.binary({ op, left: tree, right: term() });
  if (!reader.done) throw reader.unexpected();
  return { tree };
}

/**
 * The basic notation: dice and whole numbers, added and subtracted, such as `1d6+2` and `2d8 + 1d4 - 1`. Anything else is an
 * error, so it is for a program that wants simple formulas only. It is not the notation of another program.
 *
 * @category Notations
 */
export const basic: Notation = {
  name: 'basic',
  read: parseBasic,
  suggestsOthers: true,
};
