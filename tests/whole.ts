/**
 * Three notations that are only for the tests: they read a whole formula as one call, whose function throws the dice by
 * itself. So the engine sees no sum in the tree, and no dice before they are thrown. A formula gives the same kind of roll in all:
 *
 * - `whole` throws the dice of each term in its turn;
 * - `together` throws the first dice of all the terms at once, and then the explosions;
 * - `beside` is as `whole`, but a term written as in `2d6` stays out of the call: each run of other terms is a call of its own.
 *
 *   formula := [sign] term (sign term)*       sign: + or -
 *   term    := number | name | '[[' ... ']]' | [amount] 'd' (amount | '[' number (',' number)* ']') ['!']
 *   amount  := number | '(' name ')'         a name outside parentheses does not start with a `d`
 */
import { DiceError, message } from '../src/index.ts';
import type { FormulaArg, FormulaNode, Notation, ReadContext, RollFunction, RolledDie } from '../src/index.ts';

const AMOUNT = String.raw`\d+|\([a-z]+\)`;
const TERM = new RegExp(String.raw`\s*(?:(?<count>${AMOUNT})?d(?:(?<faces>${AMOUNT})|\[(?<list>\d+(?:,\d+)*)\])(?<explodes>!)?|(?<plain>\d+)|(?<name>[a-ce-z][a-z]*)|\[\[(?<table>[^\]]*)\]\])\s*`, 'y');

interface Term {
  minus: boolean;
  /** Where its sign is, or its start when it has none. */
  from: number;
  start: number;
  end: number;
  groups: Partial<Record<'count' | 'faces' | 'list' | 'explodes' | 'plain' | 'name' | 'table', string>>;
}

function termsOf(text: string): Term[] {
  const terms: Term[] = [];
  let at = 0;
  do {
    const sign = /\s*([+-]?)/y;
    sign.lastIndex = at;
    const [all, op] = sign.exec(text) as RegExpExecArray;
    if (terms.length > 0 && op === '') throw new DiceError(message('unexpected', { char: text[at], pos: at + 1 }));
    TERM.lastIndex = at + all.length;
    const found = TERM.exec(text);
    if (!found) throw new DiceError(at + all.length >= text.length ? message('endsEarly') : message('unexpected', { char: text[at + all.length], pos: at + all.length + 1 }));
    terms.push({ minus: op === '-', from: at, start: at + all.length, end: at + all.length + found[0].length, groups: { ...found.groups } });
    at += all.length + found[0].length;
  } while (at < text.length);
  return terms;
}

/** The names and the tables of a term, in order, each with where it is. */
function readsOf(text: string, { start, end }: Term): { name: string; table: boolean; start: number; end: number }[] {
  const found = [...text.slice(start, end).matchAll(/\[\[([^\]]*)\]\]|\(([a-z]+)\)|^\s*([a-ce-z][a-z]*)/g)];
  return found.map(({ index, 0: all, 1: table, 2: amount, 3: name }) => ({ name: table ?? amount ?? name, table: table !== undefined, start: start + index, end: start + index + all.length }));
}

const all = (together: boolean): RollFunction => ({
  args: { min: 1, max: Infinity },
  evaluate(args, ctx) {
    const text = args.map((arg) => arg.text).join('');
    // The arguments at the odd places are the names and the tables.
    let read = 1;
    const dice: RolledDie[] = [];
    const next = (): number => {
      const { value, item } = args[read].number();
      read += 2;
      dice.push(...item.dice);
      return value;
    };
    const amount = (given: string): number => (given.startsWith('(') ? next() : Number(given));
    let total = 0;
    const later: (() => void)[] = [];
    const faces: (number | readonly number[])[] = [];
    for (const { minus, groups } of termsOf(text)) {
      const add = (value: number): void => void (total += minus ? -value : value);
      if (groups.plain !== undefined) add(Number(groups.plain));
      else if (groups.name !== undefined || groups.table !== undefined) add(next());
      else {
        const count = amount(groups.count ?? '1');
        const sides = groups.list ? groups.list.split(',').map(Number) : amount(groups.faces as string);
        const highest = typeof sides === 'number' ? sides : Math.max(...sides);
        const own = Array.from({ length: count }, () => sides);
        const from = faces.push(...own) - count;
        const use = (fallen: readonly RolledDie[]): void => {
          for (const die of fallen) {
            dice.push(die);
            add(die.value);
            if (groups.explodes !== undefined && die.value === highest && highest > 1) use(ctx.throwDice([sides]));
          }
        };
        if (together) later.push(() => use(first.slice(from, from + count)));
        else use(ctx.throwDice(own));
      }
    }
    const first = together ? ctx.throwDice(faces) : [];
    for (const work of later) work();
    return { items: [{ value: { kind: 'number', value: total }, dice }] };
  },
});

/** Some terms of `text` as one call, with the sign of the first one. */
function callOf(text: string, terms: readonly Term[], { build }: ReadContext): FormulaNode {
  const args: FormulaArg[] = [];
  const between = (start: number, end: number): FormulaArg => ({ start, end, expr: build.number({ value: 0, start, end }) });
  const from = terms[0].from;
  const { end } = terms[terms.length - 1];
  let at = from;
  for (const term of terms) {
    for (const { table, name, start, end } of readsOf(text, term)) {
      args.push(between(at, start), { start, end, expr: table ? build.table({ name, start, end }) : build.name({ name, start, end }) });
      at = end;
    }
  }
  return build.call({ name: 'all', args: [...args, between(at, end)], start: from, end });
}

const notation = (name: string, read: (text: string, terms: readonly Term[], context: ReadContext) => FormulaNode, together = false): Notation => ({
  name,
  functions: { all: all(together) },
  read(text, context) {
    if (text.trim() === '') throw new DiceError(message('empty'));
    return { tree: read(text, termsOf(text), context) };
  },
});

/** Is it written as in `2d6`? */
const isPlain = ({ groups }: Term): boolean => /^\d+$/.test(groups.count ?? '') && /^\d+$/.test(groups.faces ?? '') && groups.explodes === undefined;

/** Is there a call of `beside` with terms of two of these parts, which are in order and not empty? */
export const sharesCall = (texts: readonly string[]): boolean =>
  texts.some((text, i) => {
    const before = i > 0 ? termsOf(texts[i - 1]).pop() : undefined;
    return before !== undefined && !isPlain(before) && !isPlain(termsOf(text)[0]);
  });

export const whole = notation('whole', callOf);
export const together = notation('together', callOf, true);
export const beside = notation('beside', (text, terms, context) => {
  const { build } = context;
  let left: FormulaNode | null = null;
  for (let i = 0; i < terms.length; ) {
    let node: FormulaNode;
    let op: '+' | '-' = '+';
    if (isPlain(terms[i])) {
      const { from, start, groups, minus } = terms[i++];
      const count = groups.count as string;
      const first = start + text.slice(start).indexOf(count);
      node = build.dice({ count: build.number({ value: Number(count), start: first, end: first + count.length }), faces: Number(groups.faces), start: first, end: first + count.length + 1 + (groups.faces as string).length });
      if (minus && left === null) node = build.sign({ sign: '-', expr: node, start: from, end: node.end });
      else if (minus) op = '-';
    } else {
      const from = i;
      while (i < terms.length && !isPlain(terms[i])) i++;
      // Its signs are in the call, so `1d6-2d6!+n` takes only the `2d6!` away.
      node = callOf(text, terms.slice(from, i), context);
    }
    left = left === null ? node : build.binary({ op, left, right: node });
  }
  return left as FormulaNode;
});
