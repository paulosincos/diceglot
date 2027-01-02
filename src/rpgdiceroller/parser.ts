import { DiceError, MAX_NUMBER, TextReader, calculate, isDigit, isNameStart, isSpace, message } from '../kit.ts';
import type { Operator, DiceNode, Faces, FormulaNode, FormulaNodeOf, Notation, NotationRules, Comparison, ReadContext, Reading, StepInput, Target } from '../kit.ts';
import { RPG_DICE_ROLLER_FUNCTIONS } from './functions.ts';

/*
 * Parser of the notation of the JavaScript library RPG Dice Roller
 * (`@dice-roller/rpg-dice-roller`), version 5.5.4. It is not the notation of
 * the Obsidian plugin Dice Roller, which `diceroller/parser.ts` reads.
 *
 *   expr     := term (('+' | '-') term)*
 *   term     := signed (('*' | '/' | '%') signed)*
 *   signed   := ['-'] power                         a minus has no space after it
 *   power    := factor (('^' | '**') signed)?         right-associative
 *   factor   := (call | dice | number | '(' expr ')' | group) note*
 *   call     := name '(' expr (',' expr)? ')'
 *   dice     := [count] 'd' (count | '%' | 'F' ['.' ('1' | '2')]) modifier*
 *   count    := integer from 1 | '(' calculation of numbers ')'
 *   group    := '{' expr (',' expr)* '}' groupModifier*
 *   note     := '[' text ']' | '/*' text '*' '/' | ('#' | '//') text to the end of the line
 *
 * Spaces go between the parts of a calculation, and never inside a die. The
 * modifiers run in an order of their own, and not in the one they are written.
 */

// Safeguard S41 (docs/safeguards.md): a formula means what it means in the library. A difference has to be in the list of docs/notations/rpgdiceroller.md.
/** What holds for every formula of this notation. */
export const RPG_DICE_ROLLER_RULES: NotationRules = { remainderSign: 'divisor', commentMark: /^\s*(?:#|\/\/)/ };

// Safeguard S67 (docs/safeguards.md): a die explodes, or is drawn again, at most 1000 times for each modifier, as in the library.
/** How many times each die can explode, be rerolled (`r`) or be drawn again to be different (`u`). */
export const MAX_REPEATS = 1000;

/** The comparisons, the longest first. */
const COMPARISONS: readonly (readonly [string, Comparison])[] = [
  ['!=', '!='],
  ['<>', '!='],
  ['<=', '<='],
  ['>=', '>='],
  ['=', '='],
  ['>', '>'],
  ['<', '<'],
];

/** The place of each modifier in the order they run, whatever the order they are written in. */
const ORDER = { min: 1, max: 2, explode: 3, reroll: 4, uniqueInTurn: 5, keep: 6, drop: 7, count: 8, sort: 11 };

/** The modifiers of a die or a group, by name: one that is written again takes the place of the first. */
interface Written {
  steps: Map<string, { order: number; step: StepInput }>;
  success: Target | null;
  failure: Target | null;
}

/** Parses `formula`, throwing a `DiceError` with a short readable reason. */
export function parseRpgDiceRoller(formula: string, context: ReadContext): Reading {
  const { limits } = context;
  // Safeguard S5 (docs/safeguards.md): the length is checked first, as in the other notations.
  // Safeguard S21 (docs/safeguards.md): before the reader is made, and before anything else is read.
  if (formula.length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
  return new Parser(formula, context).run();
}

class Parser {
  private readonly r: TextReader;
  private readonly context: ReadContext;
  private depth = 0;
  /** Inside a group there can be no other group, not even in parentheses. */
  private grouped = false;
  /** Where the formula ends if nothing but spaces and comments of a line comes after. */
  private end = 0;

  constructor(text: string, context: ReadContext) {
    this.r = new TextReader(text);
    this.context = context;
  }

  run(): Reading {
    this.r.skipSpaces();
    if (this.r.done) throw new DiceError(message('empty'));
    const node = this.expr();
    if (!this.r.done) throw this.r.peek() === ')' ? new DiceError(message('unmatchedClose')) : this.r.unexpected();
    return { tree: node, end: this.end };
  }

  // Errors

  private expect(char: string): void {
    if (char === ')' && this.r.done) throw new DiceError(message('missingClose'));
    this.r.expect(char);
  }

  // Calculations

  private expr(): FormulaNode {
    // Safeguard S6 (docs/safeguards.md): the depth of expressions is limited.
    if (++this.depth > this.context.limits.depth) throw new DiceError(message('tooDeep'));
    let left = this.term();
    for (let c = this.r.peek(); c === '+' || c === '-'; c = this.r.peek()) {
      left = this.binary(left, c, 1, () => this.term());
    }
    this.depth--;
    return left;
  }

  private term(): FormulaNode {
    let left = this.signed();
    for (let c = this.r.peek(); c === '*' || c === '/' || c === '%'; c = this.r.peek()) {
      left = this.binary(left, c, 1, () => this.signed());
    }
    return left;
  }

  /** The operator at the cursor, `size` characters long, and its right side. */
  private binary(left: FormulaNode, op: Operator, size: number, side: () => FormulaNode): FormulaNode {
    this.r.position += size;
    this.r.skipSpaces();
    const right = side();
    return this.context.build.binary({ op, left, right });
  }

  /** The power comes before the minus: `-2^2` is -4. The library takes a minus only before a number. Here `-1d6` works too, so any part of a roll can be the first one. */
  private signed(): FormulaNode {
    const start = this.r.position;
    if (this.r.peek() !== '-') return this.power(this.factor());
    this.r.position++;
    const expr = this.power(this.factor());
    return this.context.build.sign({ sign: '-', expr, start, end: expr.end });
  }

  private power(base: FormulaNode): FormulaNode {
    const size = this.r.startsWith('**') ? 2 : this.r.peek() === '^' ? 1 : 0;
    return size === 0 ? base : this.binary(base, '**', size, () => this.signed());
  }

  // Factors

  private factor(): FormulaNode {
    const { r } = this;
    const c = r.peek();
    if (c === '(') return this.noted(this.paren());
    if (c === '{') return this.noted(this.group());
    if (isDigit(c)) {
      const number = this.number();
      if (r.peek() !== 'd') return this.noted(number);
      if (!Number.isInteger(number.value) || r.text[number.start] === '0') throw Number.isInteger(number.value) ? r.unexpected(number.start) : new DiceError(message('wholeDice'));
      return this.noted(this.dice(number.start, number));
    }
    // No function starts with a `d`.
    if (c === 'd') return this.noted(this.dice(r.position, null));
    if (isNameStart(c)) return this.noted(this.call());
    throw c === ')' && !this.isInside() ? new DiceError(message('unmatchedClose')) : r.unexpected();
  }

  /** Is a `(` still open before the cursor? It is only asked for an error. */
  private isInside(): boolean {
    let open = 0;
    for (const char of this.r.slice(0, this.r.position)) open += char === '(' ? 1 : char === ')' ? -1 : 0;
    return open > 0;
  }

  private number(): FormulaNodeOf<'number'> {
    const start = this.r.position;
    const value = this.r.readNumber();
    return this.context.build.number({ value, start, end: this.r.position });
  }

  private paren(): FormulaNode {
    const start = this.r.position++;
    this.r.skipSpaces();
    const expr = this.expr();
    this.expect(')');
    const end = this.r.position;
    if (this.r.peek() !== 'd') return this.context.build.paren({ expr, start, end });
    // `(2+1)d6`: only a calculation of numbers can be the count.
    const value = constant(expr);
    if (value === null || value < 1) throw this.r.unexpected();
    return this.dice(start, this.context.build.number({ value: Math.floor(value), start, end }));
  }

  private call(): FormulaNode {
    const { r } = this;
    const start = r.position;
    const name = r.readName();
    // There are no names in this notation.
    if (r.peek() !== '(') throw this.r.unexpected(start);
    if (!this.context.functions.has(name)) throw new DiceError(message('unknownFunction', { name, pos: start + 1 }));
    const args = /\(\s*\)/y.test(r.rest()) ? [] : this.list(')');
    return this.context.build.call({ name, args, start, end: r.position });
  }

  private group(): FormulaNode {
    const { r } = this;
    if (this.grouped) throw this.r.unexpected();
    const start = r.position;
    this.grouped = true;
    const args = this.list('}');
    this.grouped = false;
    const at = r.position;
    const { steps } = this.modifiers(null);
    return this.context.build.group({ args, steps: inOrder(steps), stepsStart: at, start, end: r.position });
  }

  /** Expressions with commas between them, from the opening character to the closing one, which it reads too. */
  private list(close: ')' | '}'): { expr: FormulaNode; start: number; end: number }[] {
    const { r } = this;
    const args: { expr: FormulaNode; start: number; end: number }[] = [];
    do {
      r.position++;
      r.skipSpaces();
      const expr = this.expr();
      args.push({ expr, start: expr.start, end: expr.end });
    } while (r.peek() === ',');
    this.expect(close);
    return args;
  }

  /**
   * What may come after a factor: spaces, labels (`[fire]`, and the same between slashes and asterisks), and comments to
   * the end of the line. A label is a part of the formula. A comment at the end is not: it is the comment of the roll.
   */
  private noted<T extends FormulaNode>(node: T): T {
    const { r } = this;
    this.end = r.position;
    for (;;) {
      if (isSpace(r.peek())) {
        r.skipSpaces();
      } else if (r.peek() === '[' || r.startsWith('/*')) {
        const close = r.peek() === '[' ? ']' : '*/';
        const at = r.text.indexOf(close, r.position + close.length);
        if (at === -1) throw new DiceError(close === ']' ? message('missingBracket') : message('missing', { close }));
        this.end = r.position = at + close.length;
      } else if (r.peek() === '#' || r.startsWith('//')) {
        const line = /[\n\r\u2028\u2029]/g;
        line.lastIndex = r.position;
        r.position = line.exec(r.text)?.index ?? r.text.length;
      } else {
        return node;
      }
    }
  }

  // Dice

  /** A die from its `d`, which is at the cursor. */
  private dice(start: number, count: FormulaNode | null): DiceNode {
    const { r } = this;
    r.position++;
    const { faces, max, fate } = this.faces();
    const { steps, success, failure } = this.modifiers({ min: fate ? -1 : 1, max });
    return this.context.build.dice({
      count,
      rounding: 'truncate',
      negativeCount: 'subtract',
      faces,
      // A Fate die is critical only when `cs` or `cf` says so.
      critical: { extremes: !fate, successes: success ? [success] : [], failures: failure ? [failure] : [] },
      steps: inOrder(steps),
      start,
      end: r.position,
    });
  }

  private faces(): { faces: Faces; max: number; fate: boolean } {
    const { r } = this;
    const at = r.position;
    const c = r.peek();
    if (c === '%') {
      r.position++;
      return { faces: { type: 'range', min: 1, max: 100 }, max: 100, fate: false };
    }
    if (c === 'F') {
      r.position++;
      let blanks = '2';
      if (r.peek() === '.') {
        r.position++;
        blanks = r.peek() ?? '';
        if (blanks !== '1' && blanks !== '2') throw this.r.unexpected();
        r.position++;
      }
      // `dF.1` has one -1, four 0 and one +1.
      return { faces: blanks === '1' ? { type: 'list', values: [-1, 0, 0, 0, 0, 1] } : { type: 'range', min: -1, max: 1 }, max: 1, fate: true };
    }
    let max: number;
    if (c === '(') {
      r.position++;
      r.skipSpaces();
      const expr = this.expr();
      const value = constant(expr);
      if (value === null) throw this.r.unexpected(expr.start);
      this.expect(')');
      max = Math.floor(value);
    } else {
      if (!isDigit(c)) throw c === undefined || !/[\w{[.$]/.test(c) ? new DiceError(message('missingFaces', { pos: at })) : this.r.unexpected();
      max = this.whole();
    }
    // Safeguard S7 (docs/safeguards.md): the faces cannot be more than the largest number.
    if (max > MAX_NUMBER) throw new DiceError(message('faceTooLarge'));
    if (max < 1) throw new DiceError(message('noFaces'));
    return { faces: { type: 'range', min: 1, max }, max, fate: false };
  }

  /** A whole number from 1, with no zero before it. */
  private whole(): number {
    if (!isDigit(this.r.peek()) || this.r.peek() === '0') throw this.r.unexpected();
    return this.r.readInteger() as number;
  }

  // Modifiers

  /** The modifiers at the cursor, of a die with these faces, or of a group (null), which takes `k`, `d`, `s` and a target, and nothing else. */
  private modifiers(die: { min: number; max: number } | null): Written {
    const { r } = this;
    const ofGroup = die === null;
    const written: Written = { steps: new Map(), success: null, failure: null };
    const put = (name: string, order: number, step: StepInput): void => void written.steps.set(name, { order, step });
    for (;;) {
      // `4d6!=3` is `!` and `=3`, and not `!=3`.
      const hit = r.peek() === '!' ? null : this.comparison();
      if (hit) {
        const misses: Target[] = [];
        if (r.peek() === 'f') {
          r.position++;
          misses.push(this.comparison() ?? this.fail());
        }
        put('count', ORDER.count, { type: 'count', successes: [hit], failures: misses, onBoth: 'success', counts: ofGroup ? 'total' : 'dice' });
        continue;
      }
      const at = r.position;
      const c = r.peek();
      if (c === 'k' || c === 'd') {
        r.position++;
        const type = c === 'k' ? 'keep' : 'drop';
        const end = r.peek() === 'l' || r.peek() === 'h' ? r.text[r.position++] : c === 'k' ? 'h' : 'l';
        const high = end === 'h';
        // The library puts the dice in ascending order and cuts the list, so among equals the high end has the last ones.
        put(type + end, ORDER[type], { type, which: high ? 'high' : 'low', count: this.whole(), ties: high ? 'last' : 'first', skipLone: false, among: 'all' });
      } else if (die && (r.startsWith('cs') || r.startsWith('cf'))) {
        const side = r.text[at + 1] === 's' ? 'success' : 'failure';
        r.position += 2;
        // Without a target, `cs` is the largest face and `cf` the smallest, on a Fate die too.
        const value = side === 'success' ? die.max : die.min;
        written[side] = this.comparison() ?? { op: '=', value: this.context.build.number({ value, start: at, end: r.position }), start: at, end: r.position };
      } else if (c === 's') {
        r.position++;
        const order = r.peek() === 'd' ? 'desc' : 'asc';
        if (r.peek() === 'a' || r.peek() === 'd') r.position++;
        put('sort', ORDER.sort, { type: 'sort', order });
      } else if (ofGroup) {
        break;
      } else if (c === '!') {
        r.position++;
        const merge = r.peek() === '!';
        if (merge) r.position++;
        const penetrate = r.peek() === 'p';
        if (penetrate) r.position++;
        put('explode', ORDER.explode, { type: 'explode', merge, times: MAX_REPEATS, targets: this.targets(), penetrate });
      } else if (c === 'r' || c === 'u') {
        r.position++;
        const once = r.peek() === 'o';
        if (once) r.position++;
        const type = c === 'r' ? 'reroll' : 'uniqueInTurn';
        put(type, ORDER[type], { type, times: once ? 1 : MAX_REPEATS, targets: this.targets() });
      } else if (r.startsWith('min') || r.startsWith('max')) {
        r.position += 3;
        const value = this.bound();
        if (r.text[at + 1] === 'i') put('min', ORDER.min, { type: 'clamp', low: value, high: null });
        else put('max', ORDER.max, { type: 'clamp', low: null, high: value });
      } else {
        break;
      }
    }
    if (isNameStart(r.peek())) {
      const start = r.position;
      throw new DiceError(message('unknownModifier', { name: r.readName(), pos: start + 1 }));
    }
    return written;
  }

  private fail(): never {
    throw this.r.unexpected();
  }

  /** The number of a comparison or of `min` and `max`: it can have a minus and decimals. */
  private bound(): number {
    const negative = this.r.peek() === '-';
    if (!isDigit(this.r.peek(negative ? 1 : 0))) throw this.r.unexpected(this.r.position + (negative ? 1 : 0));
    if (negative) this.r.position++;
    return negative ? -this.r.readNumber() : this.r.readNumber();
  }

  /** A comparison such as `>=3`, or null when there is none at the cursor. */
  private comparison(): Target | null {
    const { r } = this;
    const start = r.position;
    const found = COMPARISONS.find(([text]) => r.startsWith(text));
    if (!found) return null;
    r.position += found[0].length;
    const from = r.position;
    if (!isDigit(r.peek(r.peek() === '-' ? 1 : 0))) throw new DiceError(message('conditionNumber', { condition: found[0] }));
    const value = this.bound();
    return { op: found[1], value: this.context.build.number({ value, start: from, end: r.position }), start, end: r.position };
  }

  /** The target of a modifier that may have one. */
  private targets(): Target[] {
    const target = this.comparison();
    return target ? [target] : [];
  }
}

/** The steps in the order the library runs them. Those of the same place (`kh` and `kl`) stay as they were written. */
function inOrder(steps: Written['steps']): StepInput[] {
  return [...steps.values()].sort((a, b) => a.order - b.order).map(({ step }) => step);
}

/** The value of a calculation that has only numbers, or null for anything else. The depth of the parser is the depth of this. */
function constant(node: FormulaNode): number | null {
  // The left side of a chain is as deep as the chain is long. Safeguard S22 (docs/safeguards.md): a loop, and not a call for each operator.
  const chain: FormulaNodeOf<'binary'>[] = [];
  let first = node;
  while (first.type === 'binary') {
    chain.push(first);
    first = first.left;
  }
  let value: number | null = null;
  if (first.type === 'number') value = first.value;
  else if (first.type === 'paren') value = constant(first.expr);
  else if (first.type === 'sign') value = negated(constant(first.expr));
  for (let i = chain.length - 1; i >= 0 && value !== null; i--) {
    const right = constant(chain[i].right);
    value = right === null ? null : calculate(chain[i].op, value, right, 'divisor');
  }
  return value;
}

const negated = (value: number | null): number | null => (value === null ? null : -value);

/**
 * The notation of RPG Dice Roller (the JavaScript library), for the engine. No error suggests it, because an error
 * from before it was here must not change (decision D65).
 */
export const rpgdiceroller: Notation = {
  name: 'rpgdiceroller',
  read: parseRpgDiceRoller,
  rules: RPG_DICE_ROLLER_RULES,
  functions: RPG_DICE_ROLLER_FUNCTIONS,
  suggestsOthers: true,
};
