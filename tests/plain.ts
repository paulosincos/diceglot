/**
 * A notation that is only for the tests: `plain`. It writes everything the engine can roll (dice with every kind of step,
 * groups, functions, names, tables, expressions rolled on their own), so the tests of the engine do not depend on a
 * notation of another product. It is not a notation to copy: it accepts more than it should, and explains little.
 *
 *   formula  := expr [mark text]           mark: spaces, or one of , ; : . \ and spaces
 *   expr     := value (op value)*          op: + - * / % **
 *   value    := number | name | name '(' args ')' | '(' expr ')' | '{' args '}' step* | dice | '[[' ... ']]'
 *   dice     := [value] 'd' (number | '%' | 'F' | '(' expr ')') step*
 *   label    := '[' text ']'               before or after a value; at the end of an argument, it names its results
 */
import { DiceError, MAX_NUMBER, TextReader, hasDiceOrCall, isDigit, isNameStart, isWord, message } from '../src/index.ts';
import type { Comparison, DiceModifier, DiceNode, Faces, FormulaArg, FormulaNode, Notation, Operator, ReadContext, Reading, Reroll, StepInput, Target } from '../src/index.ts';

/** What a word after a die does. */
interface Word {
  takes: 'nothing' | 'count' | 'target' | 'countAndTarget';
  groups?: true;
  once?: string;
  does(to: Acts, count: number | null, target: Target | null): void;
}

/** What the words of a die, or of a group, add up. */
interface Acts {
  first: number | null;
  explode: DiceNode['draw']['explode'];
  rerolls: Reroll[];
  critical: { successes: Target[]; failures: Target[] };
  successes: Target[];
  failures: Target[];
  steps: { rank: number; step: StepInput }[];
}

const KEEP = 1, DROP = 2, CUSTOM = 3, COUNT = 4, MATCH = 5, SORT = 6;

const explode = (merge: boolean, penetrate: boolean): Word => ({ takes: 'target', once: 'explode', does: (to, _, target) => void (to.explode = { merge, penetrate, times: Infinity, targets: target ? [target] : [] }) });
const reroll = (once: boolean): Word => ({ takes: 'target', does: (to, _, target) => void to.rerolls.push({ times: once ? 1 : Infinity, targets: target ? [target] : [] }) });
const pick = (type: 'keep' | 'drop', which: 'high' | 'low'): Word => ({ takes: 'count', groups: true, does: (to, count) => void to.steps.push({ rank: type === 'keep' ? KEEP : DROP, step: { type, which, count: count ?? 1 } }) });
const mark = (list: 'successes' | 'failures'): Word => ({ takes: 'target', does: (to, _, target) => void (target && to.critical[list].push(target)) });
const sort = (order: 'asc' | 'desc'): Word => ({ takes: 'nothing', once: 'sort', does: (to) => void to.steps.push({ rank: SORT, step: { type: 'sort', order } }) });
const match = (gives: 'sum' | 'matches'): Word => ({ takes: 'countAndTarget', once: 'match', does: (to, count, target) => void to.steps.push({ rank: MATCH, step: { type: 'match', gives, count: count ?? 2, target } }) });

const WORDS: Readonly<Record<string, Word>> = {
  '!!': explode(true, false),
  '!p': explode(false, true),
  '!': explode(false, false),
  ro: reroll(true),
  r: reroll(false),
  cs: mark('successes'),
  cf: mark('failures'),
  sa: sort('asc'),
  sd: sort('desc'),
  s: sort('asc'),
  mt: match('matches'),
  m: match('sum'),
  kh: pick('keep', 'high'),
  kl: pick('keep', 'low'),
  k: pick('keep', 'high'),
  dh: pick('drop', 'high'),
  dl: pick('drop', 'low'),
  d: pick('drop', 'low'),
  f: { takes: 'target', groups: true, does: (to, _, target) => void (target && to.failures.push(target)) },
};
const NAMES = Object.keys(WORDS).sort((a, b) => b.length - a.length);

/** `>` and `<` include the target. */
const COMPARISONS: readonly [string, Comparison][] = [['>=', '>='], ['<=', '<='], ['>', '>='], ['<', '<='], ['=', '=']];

class Plain {
  private readonly r: TextReader;
  private readonly to: ReadContext;
  private depth = 0;
  private label: { text: string; end: number } | null = null;

  constructor(text: string, to: ReadContext) {
    this.r = new TextReader(text);
    this.to = to;
  }

  formula(): Required<Reading> {
    const { length } = this.to.limits;
    if (this.r.text.length > length) throw new DiceError(message('tooLong', { max: length }));
    this.r.skipSpaces();
    if (this.r.done) throw new DiceError(message('empty'));
    const tree = this.sum();
    const end = this.r.position;
    // A free text comes after a space, or after a mark and a space, and does not look like a die.
    const mark = /^(?:\s|[,;:.\\]+(?:\s|$))+/.exec(this.r.rest())?.[0] ?? '';
    this.r.position += mark.length;
    if (!this.r.done && !(mark !== '' && isNameStart(this.r.peek()) && !/^d\d/.test(this.r.rest()))) throw this.r.unexpected();
    return { tree, end };
  }

  /** The operators of one level, from the loosest: a loop, so a long chain does not go deep. */
  private chain(ops: readonly Operator[], next: () => FormulaNode): FormulaNode {
    let left = next();
    for (;;) {
      const save = this.r.position;
      this.r.skipSpaces();
      const op = ops.find((one) => this.r.startsWith(one) && !(one === '*' && this.r.startsWith('**')));
      if (!op) {
        this.r.position = save;
        return left;
      }
      this.r.position += op.length;
      left = this.to.build.binary({ op, left, right: next() });
    }
  }

  private sum = (): FormulaNode => this.deeper(() => this.chain(['+', '-'], () => this.chain(['*', '/', '%'], this.signed)));

  private deeper<T>(read: () => T): T {
    if (++this.depth > this.to.limits.depth) throw new DiceError(message('tooDeep'));
    const got = read();
    this.depth--;
    return got;
  }

  private signed = (): FormulaNode => {
    this.r.skipSpaces();
    const start = this.r.position;
    const sign = this.r.peek();
    if (sign === '+' || sign === '-') {
      this.r.position++;
      const expr = this.deeper(this.signed);
      return this.to.build.sign({ sign, expr, start, end: expr.end });
    }
    const base = this.labeled();
    const save = this.r.position;
    this.r.skipSpaces();
    if (!this.r.startsWith('**')) {
      this.r.position = save;
      return base;
    }
    this.r.position += 2;
    return this.to.build.binary({ op: '**', left: base, right: this.signed() });
  };

  /** Where the `[[` at the cursor closes, or null. */
  private close(): number | null {
    if (!this.r.startsWith('[[')) return null;
    let open = 0;
    for (let i = this.r.position; i < this.r.text.length; i++) {
      if (this.r.text[i] === '[') open++;
      else if (this.r.text[i] === ']' && --open === 0) return this.r.text[i - 1] === ']' ? i + 1 : null;
    }
    return null;
  }

  private labels(): void {
    for (;;) {
      const save = this.r.position;
      this.r.skipSpaces();
      if (this.r.peek() !== '[' || this.close() !== null) {
        this.r.position = save;
        return;
      }
      const end = this.r.text.indexOf(']', this.r.position);
      if (end < 0) throw new DiceError(message('missingBracket'));
      const text = this.r.slice(this.r.position + 1, end).trim();
      this.r.position = end + 1;
      if (text !== '') this.label = { text, end: end + 1 };
    }
  }

  private labeled(): FormulaNode {
    this.labels();
    this.r.skipSpaces();
    const node = this.value();
    this.labels();
    return node;
  }

  private value(): FormulaNode {
    const { r } = this;
    const { build } = this.to;
    const start = r.position;
    const c = r.peek();
    if (c === '{') {
      r.position++;
      const args = this.args('}');
      const acts = this.acts(false);
      return build.group({ args, steps: this.steps(acts), stepsStart: acts.first, start, end: r.position });
    }
    let node: FormulaNode;
    if (c === '(') {
      r.position++;
      const expr = this.sum();
      this.expect(')');
      if (this.isDie(true)) return this.dice(expr, start);
      return build.paren({ expr, start, end: r.position });
    } else if (c === '[') {
      node = this.link();
    } else if (isDigit(c) || (c === '.' && isDigit(r.peek(1)))) {
      const value = r.readNumber();
      node = build.number({ value, start, end: r.position });
    } else if (isNameStart(c)) {
      return this.isDie(false) ? this.dice(null, start) : this.word();
    } else {
      throw r.unexpected();
    }
    if (!this.isDie(true)) return node;
    if (node.type === 'number' && !Number.isInteger(node.value)) throw new DiceError(message('wholeDice'));
    return this.dice(node, start);
  }

  private isDie(counted: boolean): boolean {
    const [d, next] = [this.r.peek()?.toLowerCase(), this.r.peek(1)];
    if (d !== 'd') return false;
    return isDigit(next) || next === '%' || next === '(' || (next === 'F' && (counted || !isWord(this.r.peek(2)))) || next === '[' || !isWord(next);
  }

  private word(): FormulaNode {
    const start = this.r.position;
    let name = this.r.readName();
    const end = this.r.position;
    while (this.r.peek() === '.' && isNameStart(this.r.peek(1))) {
      this.r.position++;
      name += `.${this.r.readName()}`;
    }
    if (this.r.peek() !== '(') {
      this.r.position = end;
      return this.to.build.name({ name: this.r.slice(start, end), start, end });
    }
    this.r.position++;
    if (!this.to.functions.has(name)) throw new DiceError(message('unknownFunction', { name, pos: start + 1 }));
    const args = this.args(')');
    return this.to.build.call({ name, args, start, end: this.r.position });
  }

  private args(close: ')' | '}'): FormulaArg[] {
    const args: FormulaArg[] = [];
    this.r.skipSpaces();
    if (close === ')' && this.r.peek() === close) {
      this.r.position++;
      return args;
    }
    for (;;) {
      this.r.skipSpaces();
      const start = this.r.position;
      const expr = this.sum();
      const end = this.r.position;
      args.push(this.label?.end === end ? { expr, start, end, label: this.label.text } : { expr, start, end });
      this.r.skipSpaces();
      if (this.r.peek() !== ',') break;
      this.r.position++;
    }
    this.expect(close);
    return args;
  }

  private expect(close: ')' | '}'): void {
    this.r.skipSpaces();
    this.r.expect(close);
  }

  /** `[[...]]`: rolled on its own when it is a formula with something to roll or to work out, and a table when it is not. */
  private link(): FormulaNode {
    const start = this.r.position;
    const end = this.close();
    if (end === null) throw this.r.unexpected();
    const inside = this.r.slice(start + 2, end - 2);
    if (this.rolls(inside)) {
      this.r.position += 2;
      const expr = this.deeper(this.sum);
      this.r.skipSpaces();
      if (this.r.position !== end - 2) throw this.r.unexpected();
      this.r.position = end;
      return this.to.build.inline({ expr, start, end });
    }
    this.r.position = end;
    const [name, column, ...more] = inside.split('|').map((part) => part.trim());
    const wanted = column === undefined ? null : /^\d+$/.test(column) ? Number(column) : 0;
    if (name === '' || /#\^?$/.test(name) || more.length > 0 || (wanted !== null && (wanted < 1 || wanted > MAX_NUMBER))) throw new DiceError(message('tableShape', { target: inside }));
    return this.to.build.table({ name, column: wanted, start, end });
  }

  private rolls(inside: string): boolean {
    if (inside.includes('[[')) return true;
    if (/[|#]/.test(inside)) return false;
    try {
      const { tree, end } = new Plain(inside, this.to).formula();
      return end === inside.trimEnd().length && (hasDiceOrCall(tree) || (tree.type === 'binary' && /^[\d\s+*%]+$/.test(inside)));
    } catch (e) {
      if (e instanceof DiceError) return false;
      throw e;
    }
  }

  private dice(count: FormulaNode | null, start: number): FormulaNode {
    const { r } = this;
    r.position++;
    let faces: Faces;
    if (r.peek() === '%' || r.peek() === 'F') faces = r.text[r.position++] === '%' ? { type: 'range', min: 1, max: 100 } : { type: 'range', min: -1, max: 1 };
    else if (r.peek() === '(') {
      r.position++;
      faces = { type: 'expr', expr: this.sum() };
      this.expect(')');
    } else if (r.startsWith('[[') && this.close() !== null) faces = { type: 'expr', expr: this.link() };
    else {
      const max = r.readInteger();
      if (max === null) throw new DiceError(message('missingFaces', { pos: start + 1 }));
      if (max === 0 && !(count?.type === 'number' && count.value === 0)) throw new DiceError(message('noFaces'));
      faces = { type: 'range', min: 1, max };
    }
    const acts = this.acts(true);
    const fate = faces.type === 'range' && faces.min < 0;
    return this.to.build.dice({
      count,
      faces,
      critical: { extremes: !fate, ...acts.critical },
      compares: fate ? 'position' : 'value',
      draw: { explode: acts.explode, rerolls: acts.rerolls },
      steps: this.steps(acts),
      start,
      end: r.position,
    });
  }

  private steps({ steps, successes, failures }: Acts): StepInput[] {
    const all = successes.length > 0 ? [...steps, { rank: COUNT, step: { type: 'count' as const, successes, failures } }] : steps;
    return [...all].sort((a, b) => a.rank - b.rank).map(({ step }) => step);
  }

  /** The words after a die or a group, in any order. */
  private acts(die: boolean): Acts {
    const { r } = this;
    const acts: Acts = { first: null, explode: null, rerolls: [], critical: { successes: [], failures: [] }, successes: [], failures: [], steps: [] };
    const seen = new Set<string>();
    const once = (what: string, name: string, at: number): void => {
      if (seen.has(what)) throw new DiceError(message('repeatedModifier', { name, pos: at + 1 }));
      seen.add(what);
    };
    for (;;) {
      const start = r.position;
      const letters = /^[a-z]*/i.exec(r.slice(start, start + 40))?.[0].toLowerCase() ?? '';
      const added = [...this.to.modifiers].filter(([name]) => letters.startsWith(name)).sort((a, b) => b[0].length - a[0].length);
      const own = NAMES.find((name) => r.startsWithIgnoreCase(name) && (die || WORDS[name].groups));
      if (COMPARISONS.some(([written]) => r.startsWith(written))) {
        once('success', r.peek() ?? '', start);
        acts.successes.push(this.target('', true) as Target);
      } else if (added.length > 0 && (added[0][0] === letters || !own)) {
        this.added(acts, added[0], die);
      } else if (own) {
        const word = WORDS[own];
        r.position += own.length;
        if (own === 'f' && acts.successes.length === 0) throw new DiceError(message('failureAlone', { pos: start + 1 }));
        if (word.once) once(word.once, own, start);
        const count = word.takes === 'count' || word.takes === 'countAndTarget' ? r.readInteger() : null;
        const target = word.takes === 'target' || (word.takes === 'countAndTarget' && /[<>=]/.test(r.peek() ?? '')) ? this.target(own, ['f', 'cs', 'cf'].includes(own)) : null;
        word.does(acts, count, target);
      } else {
        if (isWord(r.peek())) throw new DiceError(message('unknownModifier', { name: /^\w+/.exec(r.rest())?.[0] ?? '', pos: start + 1 }));
        return acts;
      }
      acts.first ??= start;
    }
  }

  /** A modifier of the program. */
  private added(acts: Acts, [name, modifier]: [string, DiceModifier], die: boolean): void {
    const written = this.r.slice(this.r.position, this.r.position + name.length);
    this.r.position += name.length;
    if (!die && !modifier.groups) throw new DiceError(message('modifierGroup', { name: written }));
    const number = modifier.takes === 'number' ? this.r.readInteger() : null;
    if (modifier.takes === 'number' && modifier.required && number === null) throw new DiceError(message('conditionNumber', { condition: written }));
    const target = modifier.takes === 'target' ? this.target(written, modifier.required) : null;
    acts.steps.push({ rank: CUSTOM, step: { type: 'custom', name, modifier, number, target } });
  }

  /** `[comparison] value`: without the comparison, it is "equal to". */
  private target(name: string, required: boolean): Target | null {
    const start = this.r.position;
    const found = COMPARISONS.find(([written]) => this.r.startsWith(written));
    this.r.position += found?.[0].length ?? 0;
    const at = this.r.position;
    let value: FormulaNode | null = null;
    if (isDigit(this.r.peek()) || this.r.peek() === '.') value = this.to.build.number({ value: this.r.readNumber(), start: at, end: this.r.position });
    else if (this.r.peek() === '(') {
      this.r.position++;
      value = this.sum();
      this.expect(')');
    } else if (this.r.startsWith('[[') && this.close() !== null) value = this.link();
    if (value) return { op: found?.[1] ?? '=', value, start, end: this.r.position };
    if (!required && !found) return null;
    throw new DiceError(message('conditionNumber', { condition: found?.[0] ?? name }));
  }
}

export const plain: Notation = {
  name: 'plain',
  rules: { commentMark: /^[\s,;:.\\]+/ },
  read: (text, context) => new Plain(text, context).formula(),
  modifierNames: [...NAMES, ...COMPARISONS.map(([written]) => written)],
  suggestsOthers: true,
  canBeSuggested: true,
};
