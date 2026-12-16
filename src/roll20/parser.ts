import { message } from '../messages.ts';
import { hasDiceOrCall } from '../ast.ts';
import type { Arg, BinaryOp, Faces, Formula, Node, Rules, Step, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { BUILT_IN } from '../functions/registry.ts';
import type { RollFunction } from '../functions/types.ts';
import { BUILT_IN_MODIFIERS, isExternal, lookupOf } from '../modifiers/registry.ts';
import type { Lookup } from '../modifiers/registry.ts';
import { COMPARISONS, OPS } from '../modifiers/roll20.ts';
import type { Comparison, DiceParts, Modifier, ModifierClass, ModifierRegistry } from '../modifiers/types.ts';
import { MAX_NUMBER, Reader, bracketMatches, isDigit, isNameStart, isSpace, isWord, linkEnd } from '../reader.ts';

export const MAX_LENGTH = 1000;
/** Expressions inside expressions, counting signs. */
export const MAX_DEPTH = 100;

/**
 * What a text after the formula may not start with: it looks like notation
 * that would be silently left out of the roll (see "Texto livre" in the syntax).
 */
const LOOKS_LIKE_DICE =
  /^(?:[-+*/%^<>=!{}\])]|\(\s*[\d.]|\.\d|\d+(?:[.,]\d+)?(?![\p{L}\w])|\d*d(?:\d|%|f\b|\()|(?:kh|kl|k|dh|dl|ro|r|cs|cf|f|mt|m)[<>=]*\d|(?:kh|kl|dh|dl|ro|mt)\b)/iu;

/** What holds for every formula of this notation. */
export const ROLL20_RULES: Rules = { highlight: 'any', averageCounts: false, countsNames: true, constantNames: false };

/** What the modifiers of a die or group fill in; the parser puts it in order at the end. */
interface Parts extends DiceParts {
  /** Where the first modifier starts. */
  first: number | null;
}

/** A modifier of the registry, with the name it has there. */
interface Found {
  name: string;
  modifier: Modifier;
}

/** The letters of a modifier name, as one run. */
const LETTERS = /[A-Za-z]+/y;

/** A `[[...]]` that is closed: where it ends, the text between the brackets, and whether it is an inline roll (otherwise it is a table). */
export interface Link {
  start: number;
  end: number;
  inside: string;
  roll: boolean;
}

type Functions = ReadonlyMap<string, { args: RollFunction['args'] }>;

/** The operators of a calculation that is only numbers with `+`, `*`, `%` or `**`; null when it is anything else. */
function operators(node: Node): number | null {
  switch (node.type) {
    case 'number':
      return 0;
    case 'paren':
      return operators(node.expr);
    case 'binary': {
      if (node.op === '-' || node.op === '/') return null;
      const left = operators(node.left);
      const right = operators(node.right);
      return left === null || right === null ? null : left + right + 1;
    }
    default:
      return null;
  }
}

/**
 * Does the text between `[[` and `]]` make an inline roll, and not a table? It does when it has another `[[`. It
 * does not when it has a `|` or a `#`. Otherwise it does when all of it is a formula of this notation, with nothing left
 * over, that has a die or a function call, or is a calculation of only numbers with at least one `+`, `*`, `%` or `**`.
 * So `[[Armas]]`, `[[5]]`, `[[2026-12-16]]` and `[[10/12]]` are tables, and `[[1d6]]` and `[[5+3]]` are rolls.
 */
export function isInlineRoll(inside: string, functions: Functions = BUILT_IN, modifiers: ModifierRegistry = BUILT_IN_MODIFIERS): boolean {
  if (inside.includes('[[')) return true;
  if (/[|#]/.test(inside)) return false;
  try {
    // With no `[[` inside, this reads nothing but the text itself.
    const read = parse(inside, functions, modifiers);
    if (read.end < inside.replace(/\s+$/, '').length) return false;
    return hasDiceOrCall(read.node) || (operators(read.node) ?? 0) > 0;
  } catch (e) {
    if (e instanceof DiceError) return false;
    throw e;
  }
}

/**
 * The `[[...]]` that starts at `i`, or null when it is not closed. A table has only text between the brackets,
 * and anything else that is not a roll is not read as a link: its brackets are labels.
 */
function linkIn(s: string, i: number, match: Int32Array, functions: Functions, modifiers: ModifierRegistry): Link | null {
  const end = linkEnd(s, i, match);
  if (end === null) return null;
  const inside = s.slice(i + 2, end - 2);
  const roll = isInlineRoll(inside, functions, modifiers);
  return roll || (inside !== '' && !/[[\]]/.test(inside)) ? { start: i, end, inside, roll } : null;
}

/** The outermost links of a text, in order: what a program needs to leave their `|` and `#` alone, and to tell a table from a roll. */
export function findLinks(text: string, functions: Functions = BUILT_IN, modifiers: ModifierRegistry = BUILT_IN_MODIFIERS): Link[] {
  const match = bracketMatches(text);
  const found: Link[] = [];
  for (let i = 0; i < text.length; i++) {
    const link = text[i] === '[' ? linkIn(text, i, match, functions, modifiers) : null;
    if (!link) continue;
    found.push(link);
    i = link.end - 1;
  }
  return found;
}

/**
 * Reads a formula into a tree, with a reader over the original text and one
 * method per line of the grammar. Nothing is rolled here, and functions are
 * only checked by name and number of arguments.
 */
class Parser {
  private readonly r: Reader;
  private depth = 0;
  /** The last label that was not empty, and where it ended. */
  private lastLabel: { text: string; end: number } | null = null;

  private readonly functions: Functions;
  private readonly registry: ModifierRegistry;
  private readonly modifierLookup: Lookup;
  /** The links already looked at, by where they start; the brackets are matched once, when the first is asked for. */
  private readonly links = new Map<number, Link | null>();
  private match: Int32Array | null = null;

  constructor(s: string, functions: Functions, modifiers: ModifierRegistry) {
    this.r = new Reader(s);
    this.functions = functions;
    this.registry = modifiers;
    this.modifierLookup = lookupOf(modifiers);
  }

  run(): Formula {
    const s = this.r.s;
    if (s.length > MAX_LENGTH) throw new DiceError(message('tooLong', { max: MAX_LENGTH }));
    this.r.skipSpaces();
    if (this.r.i >= s.length) throw new DiceError(message('empty'));
    const node = this.expr();
    const end = this.r.i;
    this.freeText(end);
    return { node, end, rules: ROLL20_RULES };
  }

  // Free text

  /** After the whole expression: nothing, or a separator and a text that is not notation. */
  private freeText(end: number): void {
    const s = this.r.s;
    let j = end;
    while (isSpace(s[j])) j++;
    if (j >= s.length) return;
    if (j > end) {
      // After a space; a backslash makes the rest a comment.
      if (s[j] === '\\') return;
      this.checkText(j);
      return;
    }
    if (s[end] === '\\') return;
    if (',;:.'.includes(s[end]) && isSpace(s[end + 1])) {
      j = end + 1;
      while (isSpace(s[j])) j++;
      if (j < s.length) this.checkText(j);
      return;
    }
    this.unexpected(end);
  }

  private checkText(from: number): void {
    const rest = this.r.rest(from);
    if (LOOKS_LIKE_DICE.test(rest)) {
      throw new DiceError(message('textLooksLikeDice', { text: /^\S+/.exec(rest)?.[0] ?? rest, pos: from + 1 }));
    }
  }

  // Expressions

  private expr(): Node {
    this.enter();
    let left = this.term();
    for (;;) {
      const op = this.peekOperator(['+', '-']);
      if (!op) break;
      const right = this.term();
      left = { type: 'binary', op: op as BinaryOp, left, right, start: left.start, end: right.end };
    }
    this.depth--;
    return left;
  }

  private term(): Node {
    let left = this.unary();
    for (;;) {
      const op = this.peekOperator(['*', '/', '%'], true);
      if (!op) break;
      const right = this.unary();
      left = { type: 'binary', op: op as BinaryOp, left, right, start: left.start, end: right.end };
    }
    return left;
  }

  private unary(): Node {
    this.r.skipSpaces();
    const c = this.r.peek();
    if (c === '+' || c === '-') {
      this.enter();
      const start = this.r.i++;
      this.r.skipSpaces();
      const expr = this.unary();
      this.depth--;
      return { type: 'negate', sign: c, expr, start, end: expr.end };
    }
    return this.power();
  }

  private power(): Node {
    const base = this.labeled();
    if (!this.peekOperator(['**'])) return base;
    const exponent = this.unary();
    return { type: 'binary', op: '**', left: base, right: exponent, start: base.start, end: exponent.end };
  }

  /**
   * `label* primary label*`. The labels stay out of the node. A `[[...]]` that is
   * closed is a table or an inline roll, and it is looked for before each label: `[[fogo] 1d6` and
   * `1d6 [[fogo]` are still labels, because the link is not closed.
   */
  private labeled(): Node {
    this.r.skipSpaces();
    while (this.r.peek() === '[' && !this.linkAt(this.r.i)) {
      this.label();
      this.r.skipSpaces();
    }
    const node = this.primary();
    for (;;) {
      const save = this.r.i;
      this.r.skipSpaces();
      if (this.r.peek() !== '[') {
        this.r.i = save;
        break;
      }
      // A table or an inline roll after a value has no operator between them.
      if (this.linkAt(this.r.i)) this.unexpected(this.r.i);
      this.label();
    }
    return node;
  }

  private label(): void {
    const close = this.r.s.indexOf(']', this.r.i + 1);
    if (close < 0) throw new DiceError(message('missingBracket'));
    // The edges are trimmed, and a label of only spaces is empty; the positions do not change.
    const text = this.r.slice(this.r.i + 1, close).trim();
    this.r.i = close + 1;
    if (text !== '') this.lastLabel = { text, end: this.r.i };
  }

  private primary(): Node {
    const s = this.r.s;
    const c = s[this.r.i];
    if (c === undefined) throw new DiceError(message('endsEarly'));
    if (c === '(') return this.paren();
    if (c === '{') return this.group();
    if (c === '[') return this.link();
    if (isDigit(c) || (c === '.' && isDigit(s[this.r.i + 1]))) return this.numberOrDice();
    if (isNameStart(c)) {
      if (this.isDieStart(this.r.i, false)) return this.dice(null, this.r.i);
      return this.nameOrCall();
    }
    return this.unexpected(this.r.i);
  }

  /** The link that is closed at `i`, or null. */
  private linkAt(i: number): Link | null {
    const known = this.links.get(i);
    if (known !== undefined) return known;
    this.match ??= bracketMatches(this.r.s);
    const link = linkIn(this.r.s, i, this.match, this.functions, this.registry);
    this.links.set(i, link);
    return link;
  }

  /** A `[[...]]` that is closed at the cursor: an inline roll, which can be the quantity of dice (`[[2d6]]d5`), or a table. */
  private link(): Node {
    const link = this.linkAt(this.r.i);
    if (!link) return this.unexpected(this.r.i);
    if (!link.roll) return this.table(link);
    const start = this.r.i;
    const inline = this.inline();
    return this.isDieStart(this.r.i, true) ? this.dice(inline, start) : inline;
  }

  /**
   * `[[formula]]`, at the `[[`: the formula is read in place, so its errors are the ones of the formula, and
   * the next `]]` closes it.
   */
  private inline(): Node {
    const start = this.r.i;
    this.r.i += 2;
    this.enter();
    const expr = this.expr();
    this.r.skipSpaces();
    if (!this.r.startsWith(']]')) this.unexpected(this.r.i);
    this.r.i += 2;
    this.depth--;
    return { type: 'inline', expr, start, end: this.r.i };
  }

  /**
   * `[[target]]` or `[[target|column]]`. The target is a note, a section or both
   * (`Note`, `#Heading`, `Note#Heading`, `#^block`), and the column is a whole number
   * from 1. Anything else between the brackets is `tableShape`.
   */
  private table(link: Link): Node {
    const start = this.r.i;
    this.r.i = link.end;
    const { inside } = link;
    const shape = new DiceError(message('tableShape', { target: inside }));
    const bar = inside.indexOf('|');
    const target = (bar < 0 ? inside : inside.slice(0, bar)).trim();
    const hash = target.indexOf('#');
    // A table needs a note, or a section after the `#` (and after the `^` of a block).
    if (hash < 0 ? target === '' : target.slice(hash + 1).replace(/^\^/, '').trim() === '') throw shape;
    let column: number | null = null;
    if (bar >= 0) {
      const written = inside.slice(bar + 1).trim();
      column = /^\d+$/.test(written) ? Number(written) : 0;
      if (column < 1 || column > MAX_NUMBER) throw shape;
    }
    return { type: 'table', target, column, start, end: this.r.i };
  }

  private paren(): Node {
    const start = this.r.i++;
    const expr = this.expr();
    this.r.skipSpaces();
    this.expect(')');
    if (this.isDieStart(this.r.i, true)) return this.dice(expr, start);
    return { type: 'paren', expr, start, end: this.r.i };
  }

  private numberOrDice(): Node {
    const start = this.r.i;
    const text = this.r.readNumberText();
    const value = this.r.numberValue(text);
    const number: Node = { type: 'number', value, start, end: this.r.i };
    if (!this.isDieStart(this.r.i, true)) return number;
    if (text.includes('.')) throw new DiceError(message('wholeDice'));
    return this.dice(number, start);
  }

  private nameOrCall(): Node {
    const s = this.r.s;
    const start = this.r.i;
    const first = this.r.readName();
    let name = first;
    let j = this.r.i;
    while (s[j] === '.' && isNameStart(s[j + 1])) {
      j++;
      const from = j;
      while (isWord(s[j])) j++;
      name += '.' + s.slice(from, j);
    }
    let k = j;
    while (isSpace(s[k])) k++;
    if (s[k] !== '(') {
      return { type: 'name', name: first, start, end: start + first.length };
    }
    this.r.i = k + 1;
    const fn = this.functions.get(name);
    if (!fn) throw new DiceError(message('unknownFunction', { name, pos: start + 1 }));
    const args = this.args(')');
    const { min, max } = fn.args;
    if (args.length < min || (max !== null && args.length > max)) throw new DiceError(message('functionArgs', { name }));
    return { type: 'call', name, args, start, end: this.r.i };
  }

  private group(): Node {
    const start = this.r.i++;
    const args = this.args('}');
    const parts = this.modifiers(false);
    return { type: 'group', args, steps: this.steps(parts), modifiersAt: parts.first, start, end: this.r.i };
  }

  /** The arguments of a call or group, after the opener and up to the closer, which it consumes. */
  private args(close: ')' | '}'): Arg[] {
    const args: Arg[] = [];
    this.r.skipSpaces();
    if (close === ')' && this.r.peek() === ')') {
      this.r.i++;
      return args;
    }
    for (;;) {
      this.r.skipSpaces();
      args.push(this.arg());
      this.r.skipSpaces();
      if (this.r.peek() === ',') {
        this.r.i++;
        continue;
      }
      this.expect(close);
      return args;
    }
  }

  private arg(): Arg {
    const start = this.r.i;
    const expr = this.expr();
    const label = this.lastLabel && this.lastLabel.end === this.r.i ? this.lastLabel.text : undefined;
    return label === undefined ? { expr, start, end: this.r.i } : { expr, start, end: this.r.i, label };
  }

  // Dice

  /** Is there a die at `i`: a `d` that is not the start of a name such as `dex`? */
  private isDieStart(i: number, hasCount: boolean): boolean {
    const s = this.r.s;
    if (s[i] !== 'd' && s[i] !== 'D') return false;
    const n = s[i + 1];
    if (n === undefined) return true;
    if (isDigit(n) || n === '%' || n === '(') return true;
    if (n === 'f' || n === 'F') return hasCount || !isWord(s[i + 2]);
    return !isWord(n);
  }

  /** At the `d`; `count` is what was read before it, and `start` where the element began. */
  private dice(count: Node | null, start: number): Node {
    const s = this.r.s;
    this.r.i++;
    const c = s[this.r.i];
    let faces: Faces;
    if (isDigit(c)) {
      const value = this.r.readInteger() ?? 0;
      const noDice = count !== null && count.type === 'number' && count.value === 0;
      if (value === 0 && !noDice) throw new DiceError(message('noFaces'));
      faces = { kind: 'range', min: 1, max: value };
    } else if (c === '%') {
      this.r.i++;
      faces = { kind: 'range', min: 1, max: 100 };
    } else if (c === 'F' || c === 'f') {
      this.r.i++;
      faces = { kind: 'range', min: -1, max: 1 };
    } else if (c === '(') {
      this.r.i++;
      const expr = this.expr();
      this.r.skipSpaces();
      this.expect(')');
      faces = { kind: 'expr', expr };
    } else if (c === '[' && this.linkAt(this.r.i)?.roll) {
      faces = { kind: 'expr', expr: this.inline() };
    } else {
      throw new DiceError(message('missingFaces', { pos: start + 1 }));
    }
    const parts = this.modifiers(true);
    const fate = faces.kind === 'range' && faces.min === -1;
    return {
      type: 'dice',
      count,
      quantity: 'round',
      faces,
      critical: { faces: !fate, ...parts.critical },
      targets: fate ? 'index' : 'value',
      draw: parts.draw,
      steps: this.steps(parts),
      start,
      end: this.r.i,
    };
  }

  // Modifiers

  /**
   * The modifiers after a die or a group. Each one is found in the registry
   * and read by what it takes, with no case for a name: the modifiers of the
   * notation fill in the parts, and the external ones become a step.
   */
  private modifiers(isDie: boolean): Parts {
    const parts: Parts = {
      draw: { explode: null, rerolls: [] },
      critical: { success: [], failure: [] },
      keep: [],
      drop: [],
      custom: [],
      hits: [],
      misses: [],
      match: null,
      sort: null,
      first: null,
    };
    const seen = new Set<ModifierClass>();
    for (;;) {
      const start = this.r.i;
      const found = this.findModifier(isDie);
      if (!found) break;
      const { name, modifier } = found;
      const written = this.r.slice(start, start + name.length);
      parts.first ??= start;
      this.r.i += name.length;
      if (isExternal(modifier)) {
        if (!isDie && !modifier.groups) throw new DiceError(message('modifierGroup', { name: written }));
        const arg = this.readArg(modifier, written);
        parts.custom.push({ type: 'custom', name, modifier, number: arg.number, target: arg.target });
        continue;
      }
      if (modifier.once) {
        if (seen.has(modifier.once)) throw new DiceError(message('repeatedModifier', { name: written, pos: start + 1 }));
        seen.add(modifier.once);
      }
      if (modifier.after === 'success' && parts.hits.length === 0) throw new DiceError(message('failureAlone', { pos: start + 1 }));
      modifier.build(parts, this.readArg(modifier, written));
    }
    if (isWord(this.r.peek())) {
      const name = /^\w+/.exec(this.r.rest())?.[0] ?? '';
      throw new DiceError(message('unknownModifier', { name, pos: this.r.i + 1 }));
    }
    return parts;
  }

  /**
   * The modifier that starts at the cursor, or null. The run of letters that
   * starts here is tried in this order: the whole run is the name of an
   * external modifier (`khx`); it starts with a modifier of the notation, the
   * longest first (`khtop` is `kh` and then `top`); it starts with the name
   * of an external one, the longest first (`topkh1`). A symbol (`!`, `>`) is
   * always one of the notation.
   */
  private findModifier(isDie: boolean): Found | null {
    const { die, group, external } = this.modifierLookup;
    LETTERS.lastIndex = this.r.i;
    const letters = LETTERS.exec(this.r.s)?.[0].toLowerCase() ?? '';
    const whole = external.find(([name]) => name === letters);
    if (whole) return { name: whole[0], modifier: whole[1] };
    const builtIn = (isDie ? die : group).find(([name]) => this.r.startsWithIgnoreCase(name));
    if (builtIn) return { name: builtIn[0], modifier: builtIn[1] };
    const prefix = external.find(([name]) => letters.startsWith(name));
    return prefix ? { name: prefix[0], modifier: prefix[1] } : null;
  }

  /** What a modifier takes after its name: a whole number, a target, both or nothing. `written` is how the name was written. */
  private readArg(modifier: Modifier, written: string): { number: number | null; target: Target | null } {
    const { takes, required } = modifier;
    let number: number | null = null;
    if (takes === 'number' || takes === 'numberAndTarget') {
      number = this.r.readInteger();
      if (number === null && required) throw new DiceError(message('conditionNumber', { condition: written }));
    }
    const target = takes === 'target' || takes === 'numberAndTarget' ? this.modifierTarget(modifier, written) : null;
    return { number, target };
  }

  /** The target of a modifier. Without `bare`, it needs its comparison, as in `m2>4`. */
  private modifierTarget(modifier: Modifier, written: string): Target | null {
    if (isExternal(modifier)) return this.target(null, written, modifier.required);
    if (modifier.comparison) return this.target(modifier.comparison, written, true);
    if (modifier.bare) return this.target(null, written, modifier.required);
    const comparison = COMPARISONS.find((c) => this.r.startsWith(c));
    if (!comparison) {
      if (modifier.required) throw new DiceError(message('conditionNumber', { condition: written }));
      return null;
    }
    this.r.i += comparison.length;
    return this.target(comparison, comparison, true);
  }

  /** The steps in the order of this notation: keep, drop, the external ones, count, match and sort. */
  private steps(parts: Parts): Step[] {
    const steps: Step[] = [...parts.keep, ...parts.drop, ...parts.custom];
    if (parts.hits.length > 0) steps.push({ type: 'count', hits: parts.hits, misses: parts.misses, exclusive: false, fresh: false });
    if (parts.match) steps.push(parts.match);
    if (parts.sort) steps.push(parts.sort);
    return steps;
  }

  /**
   * A condition after a modifier: `[op] target`. With `op` already read, only
   * the target is left. `name` is what the error shows when the target is
   * missing; `required` says whether it may be missing.
   */
  private target(op: Comparison | null, name: string, required: boolean): Target | null {
    const start = op ? this.r.i - op.length : this.r.i;
    let written = op;
    if (!written) {
      written = COMPARISONS.find((c) => this.r.startsWith(c)) ?? null;
      if (written) {
        this.r.i += written.length;
        name = written;
      }
    }
    const value = this.targetValue();
    if (!value) {
      if (!required && !written) return null;
      throw new DiceError(message('conditionNumber', { condition: name }));
    }
    return { op: OPS[written ?? '='], value, start, end: this.r.i };
  }

  /** A target: a number (decimals included), an expression in parentheses or an inline roll. */
  private targetValue(): Node | null {
    const s = this.r.s;
    const c = s[this.r.i];
    if (isDigit(c) || (c === '.' && isDigit(s[this.r.i + 1]))) {
      const start = this.r.i;
      const value = this.r.readNumber();
      return { type: 'number', value, start, end: this.r.i };
    }
    if (c === '(') {
      this.r.i++;
      const expr = this.expr();
      this.r.skipSpaces();
      this.expect(')');
      return expr;
    }
    if (c === '[' && this.linkAt(this.r.i)?.roll) return this.inline();
    return null;
  }

  // Low level

  /** Reads one of the operators, after any spaces, and returns it; otherwise leaves the cursor where it was. */
  private peekOperator(ops: string[], notPower = false): string | null {
    const { r } = this;
    let j = r.i;
    while (isSpace(r.s[j])) j++;
    const op = ops.find((o) => r.startsWith(o, j));
    if (!op) return null;
    if (notPower && op === '*' && r.s[j + 1] === '*') return null;
    r.i = j + op.length;
    return op;
  }

  private enter(): void {
    if (++this.depth > MAX_DEPTH) throw new DiceError(message('tooDeep'));
  }

  private expect(close: ')' | '}'): void {
    if (this.r.done) throw new DiceError(message('missing', { close }));
    if (this.r.peek() !== close) this.unexpected(this.r.i);
    this.r.i++;
  }

  private unexpected(i: number): never {
    const c = this.r.s[i];
    if (c === undefined) throw new DiceError(message('endsEarly'));
    if (c === '^') throw new DiceError(message('usePower', { pos: i + 1 }));
    if (c === ')' && this.depth === 0) throw new DiceError(message('unmatchedClose'));
    throw new DiceError(message('unexpected', { char: String.fromCodePoint(this.r.s.codePointAt(i) ?? 0), pos: i + 1 }));
  }
}

/**
 * Reads a formula into a tree. `end` is where the formula stops and the free
 * text begins (`formula.length` when there is none). Throws a `DiceError`.
 */
export function parse(
  formula: string,
  functions: ReadonlyMap<string, { args: RollFunction['args'] }>,
  modifiers: ModifierRegistry = BUILT_IN_MODIFIERS,
): Formula {
  return new Parser(formula, functions, modifiers).run();
}
