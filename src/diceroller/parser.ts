import { message } from '../messages.ts';
import type { DiceNode, Faces, Formula, Node, Op, Rules, Step, Target } from '../ast.ts';
import type { Defaults } from '../types.ts';
import { DiceError } from '../errors.ts';
import { MAX_DEPTH, MAX_LENGTH, MAX_NUMBER, Reader, isDigit, isNameStart, isWord } from '../reader.ts';

/**
 * Dice notation parser. Reads the formulas Dice Roller reads (its "dice
 * rollers": arithmetic, standard, percentile, custom-range, Fudge, stunt and
 * custom-percent dice, every modifier and condition) into the tree that every
 * notation shares, with the meaning of this one already written in it. Pure:
 * no randomness here.
 *
 * Grammar, after spaces and `{}` are removed (as Dice Roller does):
 *
 *   expr    := term (('+' | '-') term)*
 *   term    := unary (('*' | '/') unary)*
 *   unary   := ('+' | '-') unary | power
 *   power   := primary ('^' unary)?            right-associative
 *   primary := number | dice | name | '(' expr ')' [dice-after-count]
 *   dice    := [count] 'd' [faces] modifier* condition*
 */

/** "Infinite" explosions and rerolls (`!i`, `ri`) stop here, as in Dice Roller. */
export const INFINITE = 100;
/** What holds for every formula of this notation. */
export const DICEROLLER_RULES: Rules = { highlight: 'all', averageCounts: true, countsNames: false, constantNames: true };

/** The count and the faces of a die that omits them, as Dice Roller lets them be set: 1 and 100 unless `defaults` says another whole number. */
function withDefaults(defaults: Defaults | undefined): { count: number; faces: number } {
  const whole = (value: number | undefined, fallback: number): number =>
    value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_NUMBER ? value : fallback;
  return { count: whole(defaults?.count, 1), faces: whole(defaults?.faces, 100) };
}

/** Parses `formula`, throwing a `DiceError` with a short readable reason. */
export function parseFormula(formula: string, defaults?: Defaults): Formula {
  return new Parser(formula, withDefaults(defaults)).parse();
}

/** A condition as it was written. `negative` (`-=`) counts against the total, and inside `!` and `r` never matches. */
interface Condition {
  negative: boolean;
  target: Target;
}

/** A die with its faces, and whether the faces alone make a die critical (not Fudge, `d66%` or `dS`). */
interface Die {
  faces: Faces;
  critical: boolean;
}

class Parser {
  /** Reads the formula without spaces and braces. */
  private r: Reader;
  /** `map[i]` is where the clean character `i` sits in the original formula; `map[length]` is its length. */
  private map: number[];
  private original: string;
  /** How many expressions and signs are open now. */
  private depth = 0;
  /** What a die that omits its count or its faces has. A `%` is always 100, and never reads these. */
  private defaults: { count: number; faces: number };

  constructor(original: string, defaults: { count: number; faces: number }) {
    this.original = original;
    this.defaults = defaults;
    let s = '';
    const map: number[] = [];
    for (let k = 0; k < original.length; k++) {
      if (/[\s{}]/.test(original[k])) continue;
      s += original[k];
      map.push(k);
    }
    map.push(original.length);
    this.r = new Reader(s);
    this.map = map;
  }

  parse(): Formula {
    if (this.original.length > MAX_LENGTH) throw new DiceError(message('tooLong', { max: MAX_LENGTH }));
    if (this.r.s.length === 0) throw new DiceError(message('empty'));
    const node = this.expr();
    if (!this.r.done) {
      const c = this.r.s[this.r.i];
      throw new DiceError(c === ')' ? message('unmatchedClose') : message('unexpected', { char: c, pos: this.map[this.r.i] + 1 }));
    }
    // There is no free text: the formula is all of what was written.
    return { node, end: this.original.length, rules: DICEROLLER_RULES };
  }

  /** A span from clean index `from` to the current position, in original coordinates. */
  private span(from: number): { start: number; end: number } {
    const start = this.map[from];
    const end = this.r.i > from ? this.map[this.r.i - 1] + 1 : start;
    return { start, end };
  }

  private enter(): void {
    if (++this.depth > MAX_DEPTH) throw new DiceError(message('tooDeep'));
  }

  private expr(): Node {
    this.enter();
    const from = this.r.i;
    let left = this.term();
    for (;;) {
      const c = this.r.peek();
      if (c !== '+' && c !== '-') break;
      this.r.i++;
      const right = this.term();
      left = { type: 'binary', op: c, left, right, ...this.span(from) };
    }
    this.depth--;
    return left;
  }

  private term(): Node {
    const from = this.r.i;
    let left = this.unary();
    for (;;) {
      const c = this.r.peek();
      if (c !== '*' && c !== '/') return left;
      this.r.i++;
      const right = this.unary();
      left = { type: 'binary', op: c, left, right, ...this.span(from) };
    }
  }

  private unary(): Node {
    const from = this.r.i;
    const c = this.r.peek();
    // A `+` leaves no node.
    if (c === '+') {
      this.enter();
      this.r.i++;
      const expr = this.unary();
      this.depth--;
      return expr;
    }
    if (c === '-') {
      this.enter();
      this.r.i++;
      const expr = this.unary();
      this.depth--;
      return { type: 'negate', sign: '-', expr, ...this.span(from) };
    }
    return this.power();
  }

  private power(): Node {
    const from = this.r.i;
    const base = this.primary();
    if (this.r.peek() !== '^') return base;
    this.r.i++;
    const exponent = this.unary();
    return { type: 'binary', op: '**', left: base, right: exponent, ...this.span(from) };
  }

  private primary(): Node {
    const from = this.r.i;
    const c = this.r.peek();
    if (c === undefined) throw new DiceError(message('endsEarly'));
    if (c === '(') {
      this.r.i++;
      const expr = this.expr();
      if (this.r.peek() !== ')') throw new DiceError(message('missingClose'));
      this.r.i++;
      const paren: Node = { type: 'paren', expr, ...this.span(from) };
      // `(4d6)kh3`, `(4d6!)kh3`: a parenthesis with a single dice term and nothing else takes the modifiers as the term does, after its own.
      const term = this.whole(expr, from);
      if (term && this.startsModifier()) return this.modifiers(from, term.count, term.faces, term.critical.faces, term.steps);
      // `(1d4)d6`: the parenthesis is the number of dice.
      if (this.isD(this.r.peek())) return this.dice(from, paren);
      return paren;
    }
    if (isDigit(c) || (c === '.' && isDigit(this.r.peek(1)))) {
      const value = this.r.readNumber();
      if (this.isD(this.r.peek())) {
        if (!Number.isInteger(value)) throw new DiceError(message('wholeDice'));
        return this.dice(from, { type: 'number', value, ...this.span(from) });
      }
      return { type: 'number', value, ...this.span(from) };
    }
    if (this.isD(c) && this.diceWithoutCount()) return this.dice(from, null);
    // `F` alone is one Fudge die, unless a letter, a digit or `_` follows: that is a name.
    if (c === 'F' && !isWord(this.r.peek(1))) {
      this.r.i++;
      return this.modifiers(from, null, { kind: 'range', min: -1, max: 1 }, false);
    }
    if (isNameStart(c)) {
      const name = this.r.readName();
      return { type: 'name', name, ...this.span(from) };
    }
    if (c === ')') throw new DiceError(message('unmatchedClose'));
    throw new DiceError(message('unexpected', { char: c, pos: this.map[this.r.i] + 1 }));
  }

  private isD(c: string | undefined): boolean {
    return c === 'd' || c === 'D';
  }

  /**
   * The dice term that is all of what a parenthesis holds, from `from` (its `(`) to the `)` just read: no
   * condition, no sign, no other parenthesis. It may have modifiers. Null for anything else.
   */
  private whole(expr: Node, from: number): DiceNode | null {
    if (expr.type !== 'dice' || expr.steps.some((step) => step.type === 'count')) return null;
    const open = this.map[from + 1];
    const close = this.map[this.r.i - 2];
    return expr.start === open && expr.end === close + 1 ? expr : null;
  }

  /** Whether what comes `offset` places ahead is a modifier (and not a condition), such as `kh3`, `dl1`, `!` or `r`. */
  private startsModifier(offset = 0): boolean {
    const c = this.r.peek(offset);
    if (c === 'd' || c === 'D') return this.r.peek(offset + 1) === 'l' || this.r.peek(offset + 1) === 'h';
    return c === 'k' || c === '!' || c === 'r' || c === 's' || c === 'u';
  }

  /** Whether a `d` with no count starts a die (`d20`, `d%`, `dF`, `d`) rather than a name (`dex`). */
  private diceWithoutCount(): boolean {
    const next = this.r.peek(1);
    if (next === undefined || isDigit(next) || next === '%' || next === '[') return true;
    if (next === 'F' || next === 'S') return !isWord(this.r.peek(2));
    return !isWord(next);
  }

  private dice(from: number, count: Node | null): Node {
    this.r.i++; // the d
    const { faces, critical } = this.faces(count);
    return this.modifiers(from, count, faces, critical);
  }

  /** The modifiers and conditions after the faces of a die, and the die. */
  private modifiers(from: number, count: Node | null, faces: Faces, critical: boolean, written: Step[] = []): DiceNode {
    const regular = faces.kind !== 'digits' && faces.kind !== 'stunt';
    /** The steps in the order written; keep and drop go after them. `written` are those of a term in parentheses, already in that order. */
    const steps: Step[] = written.filter((step) => step.type !== 'keep' && step.type !== 'drop');
    const late: Step[] = written.filter((step) => step.type === 'keep' || step.type === 'drop');
    /** Where in `steps` each kind of modifier that exists once per die was written: a repeat takes its place. */
    const placed = new Map<string, number>();
    steps.forEach((step, at) => placed.set(kindOf(step), at));
    const conditions: Condition[] = [];
    /** Conditions written right after `!`, `!!` or `r` belong to it; any others to the die. */
    let owner: (condition: Condition) => void = (condition) => conditions.push(condition);
    for (;;) {
      const c = this.r.peek();
      const c2 = this.r.peek(1);
      if (c === undefined) break;
      if (c === '=' || c === '<' || c === '>' || (c === '-' && c2 === '=')) {
        owner(this.condition());
        continue;
      }
      let step: Step;
      if (c === 'k') {
        this.r.i++;
        const which = this.r.peek() === 'l' ? 'low' : 'high';
        if (this.r.peek() === 'l' || this.r.peek() === 'h') this.r.i++;
        step = { type: 'keep', which, count: this.r.readInteger() ?? 1, ties: 'first', skipLone: true };
      } else if (c === 'd' && (c2 === 'l' || c2 === 'h')) {
        this.r.i += 2;
        step = { type: 'drop', which: c2 === 'l' ? 'low' : 'high', count: this.r.readInteger() ?? 1, ties: 'last', skipLone: true };
      } else if (c === '!') {
        const merge = c2 === '!';
        this.r.i += merge ? 2 : 1;
        step = { type: 'explode', merge, times: this.times(), targets: [] };
      } else if (c === 'r') {
        this.r.i++;
        step = { type: 'reroll', times: this.times(), targets: [] };
      } else if (c === 's') {
        this.r.i++;
        let order: 'asc' | 'desc' = 'asc';
        if (this.r.peek() === 'a') this.r.i++;
        else if (this.r.peek() === 'd' && this.r.peek(1) !== 'l' && this.r.peek(1) !== 'h') {
          this.r.i++;
          order = 'desc';
        }
        step = { type: 'sort', order, shownOnly: false };
      } else if (c === 'u') {
        this.r.i++;
        step = { type: 'unique' };
      } else {
        break;
      }
      if (!regular) throw new DiceError(message('modifiersRegular'));
      if (step.type === 'keep' || step.type === 'drop') {
        late.push(step);
        owner = (condition) => conditions.push(condition);
      } else {
        const kind = kindOf(step);
        const at = placed.get(kind);
        if (at === undefined) {
          placed.set(kind, steps.length);
          steps.push(step);
        } else {
          // The last one written replaces the earlier one, and stays where the first was.
          steps[at] = step;
        }
        if (step.type === 'explode' || step.type === 'reroll') {
          const targets = step.targets;
          // Inside `!` and `r`, a negative condition never matches.
          owner = (condition) => targets.push(condition.negative ? { ...condition.target, op: 'never' } : condition.target);
        } else {
          owner = (condition) => conditions.push(condition);
        }
      }
    }
    if (conditions.length > 0 && !regular) throw new DiceError(message('conditionsRegular'));
    if (isWord(this.r.peek())) {
      throw new DiceError(message('unknownModifier', { name: this.r.rest().match(/^\w+/)?.[0] ?? '', pos: this.map[this.r.i] + 1 }));
    }
    steps.push(...late);
    if (conditions.length > 0) {
      steps.push({
        type: 'count',
        hits: conditions.filter((c) => !c.negative).map((c) => c.target),
        misses: conditions.filter((c) => c.negative).map((c) => c.target),
        exclusive: true,
        fresh: true,
      });
    }
    return {
      type: 'dice',
      count: this.counted(count, faces, from),
      quantity: 'truncate',
      faces,
      critical: { faces: critical, success: [], failure: [] },
      targets: 'value',
      draw: { explode: null, rerolls: [] },
      steps,
      ...this.span(from),
    };
  }

  /** The count of a die: the one written, or the default when it is not 1. A stunt die is always three dice, and has none. */
  private counted(count: Node | null, faces: Faces, at: number): Node | null {
    if (count !== null || faces.kind === 'stunt' || this.defaults.count === 1) return count;
    return { type: 'number', value: this.defaults.count, start: this.map[at], end: this.map[at] };
  }

  /** The number after `!`, `!!` or `r`: absent means once, `i` means "infinitely" (capped), also before another modifier (`rikh3`). */
  private times(): number {
    if (this.r.peek() === 'i' && (!isWord(this.r.peek(1)) || this.startsModifier(1))) {
      this.r.i++;
      return INFINITE;
    }
    const n = this.r.readInteger();
    return n === null || n === 0 ? 1 : Math.min(n, INFINITE);
  }

  private faces(count: Node | null): Die {
    const c = this.r.peek();
    if (isDigit(c)) {
      const start = this.r.i;
      const max = this.r.readInteger() ?? 0;
      if (this.r.peek() === '%') {
        this.r.i++;
        const digits = this.r
          .slice(start, this.r.i - 1)
          .split('')
          .map(Number);
        // A 0 digit is always 0, and the zeros in front are not dice: `d06%` is a `d6%`, and only zeros are a 0.
        while (digits.length > 1 && digits[0] === 0) digits.shift();
        return { faces: { kind: 'digits', digits }, critical: false };
      }
      if (max < 1) throw new DiceError(message('noFaces'));
      return { faces: { kind: 'range', min: 1, max }, critical: true };
    }
    if (c === '%') {
      this.r.i++;
      return { faces: { kind: 'range', min: 1, max: 100 }, critical: true };
    }
    // With a count written the F is always a Fudge face and what follows is read as modifiers; alone, a letter after it makes it a name.
    if (c === 'F' && (count !== null || !isWord(this.r.peek(1)))) {
      this.r.i++;
      return { faces: { kind: 'range', min: -1, max: 1 }, critical: false };
    }
    if (c === 'S' && !isWord(this.r.peek(1))) {
      this.r.i++;
      if (count && !(count.type === 'number' && count.value === 1)) {
        throw new DiceError(message('stuntOne'));
      }
      return { faces: { kind: 'stunt' }, critical: false };
    }
    if (c === '[') return this.customFaces();
    return { faces: { kind: 'range', min: 1, max: this.defaults.faces }, critical: true };
  }

  /** `[3,5]` or `[3-5]`: a die from 3 to 5; `[1,3,5]`: a die with exactly those faces. */
  private customFaces(): Die {
    const close = this.r.s.indexOf(']', this.r.i);
    if (close === -1) throw new DiceError(message('missingBracket'));
    const inside = this.r.slice(this.r.i + 1, close);
    this.r.i = close + 1;
    const range = inside.match(/^(-?\d+)-(-?\d+)$/);
    if (range) return orderedRange(Number(range[1]), Number(range[2]));
    const parts = inside.split(',');
    if (parts.length < 2 || parts.some((p) => !/^-?\d+$/.test(p))) {
      throw new DiceError(message('facesShape', { inside }));
    }
    const values = parts.map(Number);
    if (values.some((v) => Math.abs(v) > MAX_NUMBER)) throw new DiceError(message('faceTooLarge'));
    if (values.length === 2) return orderedRange(values[0], values[1]);
    return { faces: { kind: 'list', values }, critical: true };
  }

  /**
   * Whether the `d` at the cursor, right after a condition, makes the value a die. Its faces are
   * simple: a number, `d66%`, `%`, `F`, or, when a count is written, `[...]` or none at all (100). `dS`
   * is not a target face, and `dl` and `dh` after a count are a drop.
   */
  private isTargetDie(counted: boolean): boolean {
    const next = this.r.peek(1);
    if (isDigit(next) || next === '%' || next === 'F') return true;
    if (!counted) return false;
    return next !== 'S' && next !== 'l' && next !== 'h';
  }

  private condition(): Condition {
    const from = this.r.i;
    const ops: [string, Op | 'neg'][] = [
      ['>=', '>='],
      ['=>', '>='],
      ['<=', '<='],
      ['=<', '<='],
      ['=!', '!='],
      ['=-', 'neg'],
      ['-=', 'neg'],
      ['>', '>'],
      ['<', '<'],
      ['=', '='],
    ];
    const found = ops.find(([text]) => this.r.startsWith(text));
    if (!found) throw new DiceError(message('unknownCondition', { pos: this.map[this.r.i] + 1 }));
    this.r.i += found[0].length;
    const valueFrom = this.r.i;
    const n = this.r.readInteger();
    let value: Node;
    if (this.isD(this.r.peek()) && this.isTargetDie(n !== null)) {
      // A rolled comparison value, such as `>1d6`, `>1d` (100 faces) or `>1d[1,3]`.
      const count: Node | null = n === null ? null : { type: 'number', value: n, ...this.span(valueFrom) };
      this.r.i++;
      const { faces, critical } = this.faces(count);
      value = {
        type: 'dice',
        count: this.counted(count, faces, valueFrom),
        quantity: 'truncate',
        faces,
        critical: { faces: critical, success: [], failure: [] },
        targets: 'value',
        draw: { explode: null, rerolls: [] },
        steps: [],
        ...this.span(valueFrom),
      };
    } else {
      if (n === null) throw new DiceError(message('conditionNumber', { condition: found[0] }));
      value = { type: 'number', value: n, ...this.span(valueFrom) };
    }
    const op = found[1];
    return { negative: op === 'neg', target: { op: op === 'neg' ? '=' : op, value, start: this.map[from], end: this.map[this.r.i - 1] + 1 } };
  }
}

/** The kind of a modifier that exists once per die: `!` and `!!` are two. */
function kindOf(step: Step): string {
  return step.type === 'explode' && step.merge ? '!!' : step.type;
}

function orderedRange(a: number, b: number): Die {
  if (Math.abs(a) > MAX_NUMBER || Math.abs(b) > MAX_NUMBER) throw new DiceError(message('faceTooLarge'));
  return { faces: { kind: 'range', min: Math.min(a, b), max: Math.max(a, b) }, critical: true };
}
