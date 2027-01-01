/**
 * The notation of Dice Roller, the Obsidian plugin (docs/notations/diceroller.md).
 *
 * A formula is read in two passes. The first takes out what does not count (spaces and braces) and remembers where each
 * character was. The second is one loop with two lists, the values and what waits for a value: how strong each operator
 * is comes from a table, and no reading is inside another one, so a deep formula takes no stack.
 *
 * Safeguard S41 (docs/safeguards.md): the meaning is the one of Dice Roller 11.4.2, with the differences of its page.
 */
import { DiceError, MAX_NUMBER, TextReader, isDigit, isNameStart, isSpace, isWord, message } from '../kit.ts';
import type { Comparison, Faces, FormulaNode, Notation, NotationRules, Operator, ReadContext, Reading, Span, StepInput, Target } from '../kit.ts';

/** What holds for every formula of this notation. */
export const DICEROLLER_RULES: NotationRules = { highlight: 'all', averageOfCount: 'ignoreCount', countsSavedFormulas: false, savedConstantAs: 'total' };

// Safeguard S48 (docs/safeguards.md): what has no end stops at 100 times, as in Dice Roller.
/** The most times that a die explodes, or is rolled again: what `i` means, and the cap of a written number. */
export const INFINITE = 100;

interface OperatorEntry {
  written: string;
  op: Operator;
  strength: number;
  fromRight?: true;
}

const OPERATORS: readonly OperatorEntry[] = [
  { written: '+', op: '+', strength: 1 },
  { written: '-', op: '-', strength: 1 },
  { written: '*', op: '*', strength: 2 },
  { written: '/', op: '/', strength: 2 },
  { written: '^', op: '**', strength: 4, fromRight: true },
];
/** Between `*` and `^`, so `-2^2` is -4. */
const SIGN_STRENGTH = 3;

/** What waits for the value after it. `at` is a place in the text that counts. */
type Waiting = { type: 'open'; at: number } | { type: 'sign'; sign: '+' | '-'; at: number; strength: number } | { type: 'operator'; op: Operator; strength: number };

/** Each comparison, with the ways to write it. `never` takes a success away in a count, and is never true in `!` and `r`. */
const SPELLINGS: Record<Comparison, readonly string[]> = {
  '=': ['='],
  '!=': ['=!'],
  '>': ['>'],
  '>=': ['>=', '=>'],
  '<': ['<'],
  '<=': ['<=', '=<'],
  never: ['-=', '=-'],
};
/** The longest ones go first, because `>` starts `>=`. */
const CONDITIONS: (readonly [written: string, op: Comparison])[] = [];
for (const op of Object.keys(SPELLINGS) as Comparison[]) for (const written of SPELLINGS[op]) CONDITIONS.push([written, op]);
CONDITIONS.sort(([a], [b]) => b.length - a.length);

/** What a modifier does: it throws dice again some times, it keeps or drops some dice, or it is a step with nothing to read. */
type Modifier =
  | { kind: string; repeats: (times: number, targets: readonly Target[]) => StepInput }
  | { type: 'keep' | 'drop'; which: 'high' | 'low' }
  | { kind: string; step: StepInput };

/** A name goes before the ones it starts with. Of two modifiers of one `kind`, only the last one counts. */
const MODIFIERS: readonly (readonly [name: string, modifier: Modifier])[] = [
  ['!!', { kind: 'merge', repeats: (times, targets) => ({ type: 'explode', merge: true, times, targets }) }],
  ['!', { kind: 'explode', repeats: (times, targets) => ({ type: 'explode', times, targets }) }],
  ['r', { kind: 'reroll', repeats: (times, targets) => ({ type: 'reroll', times, targets }) }],
  ['kh', { type: 'keep', which: 'high' }],
  ['kl', { type: 'keep', which: 'low' }],
  ['k', { type: 'keep', which: 'high' }],
  ['dh', { type: 'drop', which: 'high' }],
  ['dl', { type: 'drop', which: 'low' }],
  ['sa', { kind: 'sort', step: { type: 'sort', order: 'asc', sorts: 'dice' } }],
  ['sd', { kind: 'sort', step: { type: 'sort', order: 'desc', sorts: 'dice' } }],
  ['s', { kind: 'sort', step: { type: 'sort', order: 'asc', sorts: 'dice' } }],
  ['u', { kind: 'unique', step: { type: 'unique' } }],
];

/** A term of dice as it is written, before it is a node: a parenthesis around it may add modifiers. */
interface Term {
  count: FormulaNode | null;
  faces: Faces;
  /** One for each kind, in the order of the first time. */
  acts: Map<string, StepInput>;
  /** `k` and `d`, which act after the others. */
  picks: StepInput[];
  successes: Target[];
  failures: Target[];
}

/** The Fate die. It is this object, and not one that is equal to it, that has no highlight: `d[-1-1]` has one. */
const FATE: Faces = { type: 'range', min: -1, max: 1 };

/** `dS` and `d66%` take no modifier and no condition, and have no highlight. */
const isRegular = ({ type }: Faces): boolean => type !== 'stunt' && type !== 'digits';

const isDie = (c: string | undefined): boolean => c === 'd' || c === 'D';

const newTerm = (count: FormulaNode | null, faces: Faces): Term => ({ count, faces, acts: new Map(), picks: [], successes: [], failures: [] });

const isCounted = ({ successes, failures }: Term): boolean => successes.length + failures.length > 0;

/** The text without what does not count, and the place that each character had. */
function cleaned(formula: string): { text: string; places: number[] } {
  let text = '';
  const places: number[] = [];
  for (let i = 0; i < formula.length; i++) {
    const c = formula[i];
    if (isSpace(c) || c === '{' || c === '}') continue;
    text += c;
    places.push(i);
  }
  return { text, places };
}

/** What is between the brackets of `d[...]`: two numbers are the ends of a range, and more are the faces themselves. */
function facesOf(inside: string): Faces {
  const ends = /^(-?\d+)-(-?\d+)$/.exec(inside);
  const written = ends ? ends.slice(1) : inside.split(',');
  if (written.length < 2 || !written.every((face) => /^-?\d+$/.test(face))) throw new DiceError(message('facesShape', { inside }));
  // The `+ 0` makes a 0 of `-0`.
  const values = written.map((face) => Number(face) + 0);
  // Safeguard S7 (docs/safeguards.md): a face has the limit of any other number, on both sides of 0.
  if (values.some((face) => Math.abs(face) > MAX_NUMBER)) throw new DiceError(message('faceTooLarge'));
  return values.length === 2 ? { type: 'range', min: Math.min(...values), max: Math.max(...values) } : { type: 'list', values };
}

/** One reading of one formula. */
class FormulaReader {
  /** Over the text that counts. `spanFrom` and `placeHere` turn its positions into the ones of the formula. */
  private readonly reader: TextReader;
  private readonly places: readonly number[];
  private readonly context: ReadContext;
  private readonly count: number;
  private readonly faces: number;
  private readonly values: FormulaNode[] = [];
  private readonly waiting: Waiting[] = [];
  /** How many signs and parentheses are waiting. */
  private open = 0;
  /** The dice that are nodes already, as they were written. */
  private readonly terms = new Map<FormulaNode, Term>();
  /** Where the first `+` is, for a value that had one before it: a calculation starts there. */
  private readonly pluses = new Map<FormulaNode, number>();

  constructor(formula: string, context: ReadContext, { count, faces }: DicerollerDefaults) {
    const { text, places } = cleaned(formula);
    this.reader = new TextReader(text);
    this.places = places;
    this.context = context;
    // Safeguard S63 (docs/safeguards.md): a default that is not a whole number from 1 to the largest one is the usual one.
    const usable = (value: number | undefined, usual: number): number => (value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_NUMBER ? value : usual);
    this.count = usable(count, 1);
    this.faces = usable(faces, 100);
  }

  // The operators

  read(): FormulaNode {
    const { reader } = this;
    if (reader.done) throw new DiceError(message('empty'));
    for (;;) {
      this.operand();
      while (reader.peek() === ')') this.close();
      if (reader.done) break;
      const operator = OPERATORS.find(({ written }) => reader.startsWith(written));
      // A parenthesis that is open hides what is wrong in it: the recorded errors say so (compromise C16, docs/compromises.md).
      if (!operator) throw this.isInside() ? new DiceError(message('missingClose')) : this.unexpected();
      const { op, strength, fromRight } = operator;
      // `2^3^2` is `2^(3^2)`: the first `^` keeps waiting.
      this.settle(fromRight ? strength + 1 : strength);
      this.waiting.push({ type: 'operator', op, strength });
      reader.position++;
    }
    this.settle(0);
    if (this.waiting.length > 0) throw new DiceError(message('missingClose'));
    return this.values[0];
  }

  /** The signs and the parentheses before a value, and the value. */
  private operand(): void {
    const { reader } = this;
    for (;;) {
      const at = reader.position;
      const c = reader.peek();
      if (c === '(') this.waiting.push({ type: 'open', at });
      else if (c === '+' || c === '-') this.waiting.push({ type: 'sign', sign: c, at, strength: SIGN_STRENGTH });
      else break;
      // Safeguard S6 (docs/safeguards.md): the formula is one level, and each sign and each parenthesis is one more.
      if (++this.open >= this.context.limits.depth) throw new DiceError(message('tooDeep'));
      reader.position++;
    }
    this.values.push(this.value());
  }

  /** Makes the nodes of what waits and is at least this strong, back to the last open parenthesis. */
  private settle(strength: number): void {
    const { build } = this.context;
    for (;;) {
      const last = this.waiting[this.waiting.length - 1];
      if (last === undefined || last.type === 'open' || last.strength < strength) return;
      this.waiting.pop();
      const right = this.values.pop() as FormulaNode;
      if (last.type === 'sign') {
        this.open--;
        if (last.sign === '+') {
          // It changes nothing, so it leaves no node. But `(+4d6)` is no longer a term alone, which could take modifiers.
          this.terms.delete(right);
          this.pluses.set(right, this.places[last.at]);
          this.values.push(right);
        } else {
          this.values.push(build.sign({ sign: '-', expr: right, start: this.places[last.at], end: right.end }));
        }
      } else {
        const left = this.values.pop() as FormulaNode;
        this.values.push(build.binary({ op: last.op, left, right, start: this.pluses.get(left) ?? left.start, end: right.end }));
      }
    }
  }

  private isInside(): boolean {
    return this.waiting.some(({ type }) => type === 'open');
  }

  /** A `)`, and what is right after it: the dice that it counts, or more modifiers of the only term in it. */
  private close(): void {
    const { reader } = this;
    this.settle(0);
    const opened = this.waiting.pop();
    if (opened?.type !== 'open') throw new DiceError(message('unmatchedClose'));
    this.open--;
    reader.position++;
    const expr = this.values.pop() as FormulaNode;
    const term = this.terms.get(expr);
    if (term && !isCounted(term) && this.modifier()) {
      this.modifiers(term);
      this.values.push(this.dice(term, opened.at));
      return;
    }
    const paren = this.context.build.paren({ expr, ...this.spanFrom(opened.at) });
    this.values.push(isDie(reader.peek()) ? this.term(paren, opened.at, false) : paren);
  }

  // The values

  private value(): FormulaNode {
    const { reader } = this;
    const { build } = this.context;
    const start = reader.position;
    const c = reader.peek();
    if (c === ')') throw new DiceError(message('unmatchedClose'));
    if (this.isNumber()) {
      const number = build.number({ value: reader.readNumber(), ...this.spanFrom(start) });
      if (!isDie(reader.peek())) return number;
      if (!Number.isInteger(number.value)) throw new DiceError(message('wholeDice'));
      return this.term(number, start, number.value === 1);
    }
    if (c === 'F' && !isWord(reader.peek(1))) {
      reader.position++;
      const fate = newTerm(this.usualCount(start), FATE);
      this.modifiers(fate);
      return this.dice(fate, start);
    }
    // With no count, a `d` before a letter starts a name, such as `dex`. `dF` and `dS` are dice when they end there.
    const next = reader.peek(1);
    if (isDie(c) && (!isNameStart(next) || ((next === 'F' || next === 'S') && !isWord(reader.peek(2))))) return this.term(null, start, true);
    if (!isNameStart(c)) throw this.unexpected();
    return build.name({ name: reader.readName(), ...this.spanFrom(start) });
  }

  private isNumber(): boolean {
    const c = this.reader.peek();
    return isDigit(c) || (c === '.' && isDigit(this.reader.peek(1)));
  }

  /** The die whose `d` is at the cursor, with all that is written after it. `isOne`: its count is left out, or is a written 1. */
  private term(count: FormulaNode | null, start: number, isOne: boolean): FormulaNode {
    this.reader.position++;
    const faces = this.facesHere(true);
    const isStunt = faces.type === 'stunt';
    if (isStunt && !isOne) throw new DiceError(message('stuntOne'));
    const term = newTerm(count ?? (isStunt ? null : this.usualCount(start)), faces);
    this.modifiers(term);
    return this.dice(term, start);
  }

  /** The count of a die that has none: null for one die, or a number that takes no place in the text. */
  private usualCount(at: number): FormulaNode | null {
    const place = this.places[at];
    return this.count === 1 ? null : this.context.build.number({ value: this.count, start: place, end: place });
  }

  /** What comes after the `d`. The die of a condition is never a `dS`. */
  private facesHere(canBeStunt: boolean): Faces {
    const { reader } = this;
    const c = reader.peek();
    const max = reader.readInteger();
    if (max !== null) {
      if (reader.peek() === '%') {
        reader.position++;
        // The number has no zeros on its left, so `d06%` is one digit.
        return { type: 'digits', digits: [...String(max)].map(Number) };
      }
      if (max === 0) throw new DiceError(message('noFaces'));
      return { type: 'range', min: 1, max };
    }
    if (c === '[') {
      const end = reader.text.indexOf(']', reader.position);
      if (end < 0) throw new DiceError(message('missingBracket'));
      const inside = reader.slice(reader.position + 1, end);
      reader.position = end + 1;
      return facesOf(inside);
    }
    if (c === '%' || c === 'F' || (canBeStunt && c === 'S' && !isWord(reader.peek(1)))) {
      reader.position++;
      return c === '%' ? { type: 'range', min: 1, max: 100 } : c === 'F' ? FATE : { type: 'stunt' };
    }
    return { type: 'range', min: 1, max: this.faces };
  }

  /** The node of a term that starts at `start` and ends at the cursor. */
  private dice(term: Term, start: number): FormulaNode {
    const { count, faces, acts, picks, successes, failures } = term;
    const steps = [...acts.values(), ...picks];
    if (isCounted(term)) steps.push({ type: 'count', successes, failures, onBoth: 'failure', rollTargets: 'perDie' });
    const node = this.context.build.dice({ count, faces, rounding: 'truncate', negativeCount: 'subtract', critical: { extremes: isRegular(faces) && faces !== FATE }, steps, ...this.spanFrom(start) });
    this.terms.set(node, term);
    return node;
  }

  // The modifiers and the conditions

  /** The modifier at the cursor. The `sd` of `sdl1` is an `s` and a `dl1`. */
  private modifier(): (typeof MODIFIERS)[number] | undefined {
    const { reader } = this;
    return MODIFIERS.find(([name]) => reader.startsWith(name) && !(name === 'sd' && this.isDrop(1)));
  }

  /** Is there a `dh` or a `dl` this far from the cursor? */
  private isDrop(offset: number): boolean {
    const at = this.reader.position + offset;
    return this.reader.startsWith('dh', at) || this.reader.startsWith('dl', at);
  }

  /** Adds to the term the modifiers at the cursor, and the conditions that count its dice. */
  private modifiers(term: Term): void {
    const { reader } = this;
    for (;;) {
      const found = this.modifier();
      if (found) {
        if (!isRegular(term.faces)) throw new DiceError(message('modifiersRegular'));
        reader.position += found[0].length;
        this.modify(term, found[1]);
        continue;
      }
      const targets = this.conditions();
      if (targets.length === 0) break;
      for (const target of targets) {
        if (target.op === 'never') term.failures.push({ ...target, op: '=' });
        else term.successes.push(target);
      }
    }
    if (isWord(reader.peek())) {
      const pos = this.placeHere() + 1;
      throw new DiceError(message('unknownModifier', { name: reader.readName(), pos }));
    }
    if (!isRegular(term.faces) && isCounted(term)) throw new DiceError(message('conditionsRegular'));
  }

  /** Reads what a modifier has after its name, and adds it. */
  private modify({ acts, picks }: Term, modifier: Modifier): void {
    if ('step' in modifier) {
      acts.set(modifier.kind, modifier.step);
    } else if ('repeats' in modifier) {
      const times = this.times();
      const targets = this.conditions();
      acts.set(modifier.kind, modifier.repeats(times, targets));
    } else {
      const { type, which } = modifier;
      // Among equal dice the first one stays, so a drop takes the last.
      picks.push({ type, which, count: this.reader.readInteger() ?? 1, ties: type === 'keep' ? 'first' : 'last', skipLone: true });
    }
  }

  /** How many times, after `!`, `!!` or `r`: once when nothing or 0 is written. */
  private times(): number {
    const { reader } = this;
    if (reader.peek() !== 'i') return Math.min(reader.readInteger() || 1, INFINITE);
    // The `i` ends there, or another modifier is next. The one of `rix` and of `ri2` starts an unknown modifier.
    reader.position++;
    if (!isWord(reader.peek()) || this.modifier()) return INFINITE;
    reader.position--;
    return 1;
  }

  /** All the conditions at the cursor. */
  private conditions(): Target[] {
    const { reader } = this;
    const targets: Target[] = [];
    for (;;) {
      const start = reader.position;
      const found = CONDITIONS.find(([written]) => reader.startsWith(written));
      if (!found) return targets;
      const [condition, op] = found;
      reader.position += condition.length;
      const value = this.target();
      if (!value) throw new DiceError(message('conditionNumber', { condition }));
      targets.push({ op, value, ...this.spanFrom(start) });
    }
  }

  /** What a condition compares with: a whole number, or a die with no modifiers. Null when there is none. */
  private target(): FormulaNode | null {
    const { reader } = this;
    const start = reader.position;
    const value = reader.readInteger();
    let count: FormulaNode | null;
    if (value !== null) {
      count = this.context.build.number({ value, ...this.spanFrom(start) });
      // The `d` of `>3dl1` is of the modifier.
      if (!isDie(reader.peek()) || this.isDrop(0)) return count;
    } else {
      // With no count, the `d` needs its faces.
      const next = reader.peek(1);
      if (!isDie(reader.peek()) || !(isDigit(next) || next === '%' || (next === 'F' && !isWord(reader.peek(2))))) return null;
      count = this.usualCount(start);
    }
    reader.position++;
    return this.dice(newTerm(count, this.facesHere(false)), start);
  }

  // The places

  /** From `start` to the cursor, in the formula as it was written: the end is just past the last character that counts. */
  private spanFrom(start: number): Span {
    return { start: this.places[start], end: this.places[this.reader.position - 1] + 1 };
  }

  private placeHere(): number {
    return this.places[this.reader.position];
  }

  /** The error of what is at the cursor, with its place in the formula. */
  private unexpected(): DiceError {
    const { reader } = this;
    if (reader.done) return reader.unexpected();
    const char = String.fromCodePoint(reader.text.codePointAt(reader.position) as number);
    return new DiceError(message('unexpected', { char, pos: this.placeHere() + 1 }));
  }
}

/** Reads `formula`, or throws a `DiceError`. What is left out of `defaults` is one die, and 100 faces. */
export function parseFormula(formula: string, context: ReadContext, defaults: DicerollerDefaults = {}): Reading {
  const { length } = context.limits;
  // Safeguard S5 and Safeguard S21 (docs/safeguards.md): the length as written, before any other work.
  if (formula.length > length) throw new DiceError(message('tooLong', { max: length }));
  return { tree: new FormulaReader(formula, context, defaults).read() };
}

/**
 * What a Dice Roller die that leaves out its count or its faces has: whole numbers from 1 up to 1 000 000 000.
 *
 * @category Notations
 */
export interface DicerollerDefaults {
  /** The number of dice when a die has no count. */
  count?: number;
  /** The number of faces when a die has no faces. */
  faces?: number;
}

/**
 * The notation of Dice Roller, with its defaults.
 *
 * @category Notations
 */
export interface DiceRollerNotation extends Notation {
  /** The same notation, where a die that leaves out its count or its faces has these. What is not given stays as it was. */
  with(defaults: DicerollerDefaults): DiceRollerNotation;
}

/** Safeguard S63 (docs/safeguards.md): a default is a whole number from 1 to 1 000 000 000. A key that is `undefined` is not given. */
function checkedDefaults(given: DicerollerDefaults): DicerollerDefaults {
  if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new TypeError('The defaults must be an object.');
  const defaults: DicerollerDefaults = {};
  for (const [name, value] of Object.entries(given) as [string, unknown][]) {
    if (name !== 'count' && name !== 'faces') throw new TypeError(`The defaults have an unknown key "${name}". The keys are: count, faces.`);
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_NUMBER) throw new RangeError(`${name} must be a whole number from 1 up to ${MAX_NUMBER}; it is ${JSON.stringify(value)}.`);
    defaults[name] = value;
  }
  return defaults;
}

const reading = (defaults: DicerollerDefaults): DiceRollerNotation => ({
  name: 'obsidiandiceroller',
  read: (formula, context) => parseFormula(formula, context, defaults),
  rules: DICEROLLER_RULES,
  suggestsOthers: true,
  canBeSuggested: true,
  with: (given) => reading({ ...defaults, ...checkedDefaults(given) }),
});

/**
 * The notation of Dice Roller, the Obsidian plugin. `obsidiandiceroller.with({ faces: 20 })` changes what a die has when it leaves
 * its count or its faces out.
 *
 * @category Notations
 */
export const obsidiandiceroller: DiceRollerNotation = /* @__PURE__ */ reading({});
