// A small notation, complete, for you to copy and change: sums, dice that keep the highest or the lowest, saved
// formulas, tables, and the functions and modifiers that a program adds. The guide `docs/guides/writing-a-notation.md`
// explains it, and says how to put one in a package of its own.
//
//   formula  := sum [ '#' comment ]
//   sum      := value ( ('+' | '-') value )*
//   value    := number | dice | name | name '(' sum ( ',' sum )* ')' | '[[' table ']]' | '(' sum ')'
//   dice     := [count] 'd' faces ( 'kh' number | 'kl' number | modifier [ number | condition ] )*
//   modifier and condition are of the program: `skip6`, `top>4`
//
// Safeguard S55 (docs/safeguards.md): the example imports the package by its name, and never reads src/.
import { DiceError, isDigit, isNameStart, message, TextReader } from 'diceglot';
import type { Comparison, FormulaArg, FormulaNode, Notation, ReadContext, Reading, StepInput, Target } from 'diceglot';

class MyParser {
  private readonly reader: TextReader;
  private readonly context: ReadContext;

  constructor(text: string, context: ReadContext) {
    this.reader = new TextReader(text);
    this.context = context;
  }

  formula(): Reading {
    if (this.next() === undefined) throw new DiceError(message('empty'));
    const tree = this.sum();
    const end = this.reader.position;
    const after = this.next();
    // What comes after `end` is the comment. Anything else there is a mistake.
    if (after !== undefined && after !== '#') throw this.reader.unexpected();
    return { tree, end };
  }

  private sum(): FormulaNode {
    let left = this.value();
    for (;;) {
      const end = this.reader.position;
      const op = this.next();
      if (op !== '+' && op !== '-') {
        this.reader.position = end;
        return left;
      }
      this.reader.position++;
      left = this.context.build.binary({ op, left, right: this.value() });
    }
  }

  private value(): FormulaNode {
    const { reader } = this;
    const { build } = this.context;
    const char = this.next();
    const start = reader.position;
    if (char === '(') {
      reader.position++;
      const expr = this.sum();
      this.expect(')');
      return build.paren({ expr, start, end: reader.position });
    }
    if (reader.startsWith('[[')) {
      const close = reader.text.indexOf(']]', start);
      if (close < 0) throw new DiceError(message('missing', { close: ']]' }));
      reader.position = close + 2;
      return build.table({ name: reader.slice(start + 2, close).trim(), start, end: reader.position });
    }
    if (isDigit(char)) {
      const count = reader.readInteger() ?? 0;
      return this.isDie() ? this.dice(count, start) : build.number({ value: count, start, end: reader.position });
    }
    if (this.isDie()) return this.dice(1, start);
    if (isNameStart(char)) return this.word(start);
    throw this.reader.unexpected();
  }

  private isDie(): boolean {
    return this.reader.peek() === 'd' && isDigit(this.reader.peek(1));
  }

  private dice(count: number, start: number): FormulaNode {
    const { reader } = this;
    const { build } = this.context;
    const end = reader.position;
    reader.position++;
    const faces = reader.readInteger() ?? 0;
    if (faces === 0) throw new DiceError(message('noFaces'));
    const steps: StepInput[] = [];
    for (let step = this.step(); step !== null; step = this.step()) steps.push(step);
    return build.dice({ count: build.number({ value: count, start, end }), faces, steps, start, end: reader.position });
  }

  /** What acts on the dice: `kh3`, `kl1`, or a modifier that the program added. */
  private step(): StepInput | null {
    const { reader, context } = this;
    const start = reader.position;
    const name = /^[a-z]*/.exec(reader.rest())?.[0] ?? '';
    if (name === '') return null;
    reader.position += name.length;
    if (name === 'kh' || name === 'kl') return { type: 'keep', which: name === 'kh' ? 'high' : 'low', count: reader.readInteger() ?? 1 };
    const modifier = context.modifiers.get(name);
    if (!modifier) throw new DiceError(message('unknownModifier', { name, pos: start + 1 }));
    // `build` says what is wrong when the modifier needs what is not there.
    if (modifier.takes === 'number') return { type: 'custom', name, modifier, number: reader.readInteger() };
    return { type: 'custom', name, modifier, target: modifier.takes === 'target' ? this.target() : null };
  }

  /** The condition of a modifier, as the `>4` of `top>4`. A number alone, as in `top4`, is `=`. */
  private target(): Target | null {
    const { reader } = this;
    const start = reader.position;
    const op = (/^(?:[<>]=?|=)/.exec(reader.rest())?.[0] ?? '') as Comparison | '';
    reader.position += op.length;
    const from = reader.position;
    const value = reader.readInteger();
    if (value === null) {
      if (op !== '') throw new DiceError(message('conditionNumber', { condition: op }));
      return null;
    }
    const end = reader.position;
    return { op: op || '=', value: this.context.build.number({ value, start: from, end }), start, end };
  }

  /** A name that `resolve` gives, or a call of a function. */
  private word(start: number): FormulaNode {
    const { reader, context } = this;
    const name = reader.readName();
    if (reader.peek() !== '(') return context.build.name({ name, start, end: reader.position });
    const args: FormulaArg[] = [];
    do {
      reader.position++;
      this.next();
      const from = reader.position;
      const expr = this.sum();
      args.push({ expr, start: from, end: reader.position });
    } while (this.next() === ',');
    this.expect(')');
    // `build` finds the function, and looks at how many arguments it takes.
    return context.build.call({ name, args, start, end: reader.position });
  }

  /** The next character that is not a space, or undefined at the end. */
  private next(): string | undefined {
    this.reader.skipSpaces();
    return this.reader.peek();
  }

  private expect(close: string): void {
    this.reader.skipSpaces();
    this.reader.expect(close);
  }
}

export const myNotation: Notation = {
  name: 'my-notation',
  read: (text, context) => new MyParser(text, context).formula(),
  rules: { commentMark: /^\s*#\s*/ },
  modifierNames: ['kh', 'kl'],
};
