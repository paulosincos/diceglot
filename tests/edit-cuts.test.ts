/**
 * Where `edit` cuts a sum, and how a roll joins the parts again, for notations that write a sum in other ways: with no
 * change, the parts are the formula again, and when that cannot be, the whole formula is one part.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, DiceError, message, random, signs } from './all.ts';
import type { DiceEngine, FormulaNode, Notation, NotationRules, Operator, Outcome, ReadContext, RollPart } from './all.ts';

/** How a notation writes its operators: what a sign of the sum is, and a pattern for what may come after a term. */
interface Style {
  name: string;
  signs: Record<string, '+' | '-'>;
  /** A note after a term, or after a sign. */
  note?: RegExp;
  /** Is a number alone refused, as in a notation where every formula starts with a die? */
  needsDie?: boolean;
  /** Does `>>` take no sign beside it, and no more than one pair of parentheses? */
  strictCount?: boolean;
  noParentheses?: boolean;
  /** Is there a `>` between two sums, after everything else? `closed` says that the notation tells the engine so. */
  compares?: 'closed' | 'silent';
  /** Is the whole formula inside one call, which hides its sum? */
  hides?: boolean;
  rules?: NotationRules;
  comment?: boolean;
}

/**
 * A small notation with dice, numbers, a sign, `*`, `%`, parentheses, `//` (a division that rounds down) and `>>` (a count of the
 * dice over a number). The last two are calls, as in the notations of other packages.
 */
function notationOf(style: Style): Notation {
  const words = Object.keys(style.signs).sort((a, b) => b.length - a.length);
  const read = (text: string, { build }: ReadContext): { tree: FormulaNode; end: number; closed?: boolean } => {
    let at = 0;
    const fail = (): never => {
      throw new DiceError(at >= text.length ? message('endsEarly') : message('unexpected', { char: text[at], pos: at + 1 }));
    };
    const skip = (): void => {
      for (;;) {
        while (text[at] === ' ') at++;
        const note = style.note && new RegExp(style.note.source, 'y');
        if (!note) return;
        note.lastIndex = at;
        const found = note.exec(text);
        if (!found) return;
        at += found[0].length;
      }
    };
    const take = (word: string): boolean => {
      if (!text.startsWith(word, at)) return false;
      at += word.length;
      return true;
    };
    const signAt = (): '+' | '-' | null => {
      const word = words.find((one) => text.startsWith(one, at));
      if (word === undefined) return null;
      at += word.length;
      return style.signs[word];
    };
    let counts = 0;
    let operators = 0;
    const atom = (): FormulaNode => {
      skip();
      const start = at;
      if (text[at] === '-' || text[at] === '+') {
        const sign = text[at++] as '+' | '-';
        const expr = atom();
        return build.sign({ sign, expr, start, end: expr.end });
      }
      if (!style.noParentheses && take('(')) {
        const before = [counts, operators];
        const expr = comparison();
        skip();
        if (!take(')')) fail();
        [counts, operators] = before;
        return build.paren({ expr, start, end: at });
      }
      const found = /(\d+)(?:d(\d+)(?:>>(\d+))?)?/y;
      found.lastIndex = at;
      const [all, count, faces, over] = found.exec(text) ?? fail();
      at += all.length;
      const number = (value: string, from: number): FormulaNode => build.number({ value: Number(value), start: from, end: from + value.length });
      if (faces === undefined) return number(count, start);
      const dice = build.dice({ count: number(count, start) as never, faces: Number(faces), start, end: start + count.length + 1 + faces.length });
      if (over === undefined) return dice;
      counts++;
      return build.call({ name: 'over', args: [dice, number(over, at - over.length)].map((expr) => ({ expr, start: expr.start, end: expr.end })), start, end: at });
    };
    const product = (): FormulaNode => {
      let left = atom();
      for (;;) {
        const back = at;
        while (text[at] === ' ') at++;
        if (take('//')) {
          const right = atom();
          left = build.call({ name: 'whole', args: [left, right].map((expr) => ({ expr, start: expr.start, end: expr.end })), start: left.start, end: right.end });
        } else if (text[at] === '*' || text[at] === '%') {
          const op = text[at++] as Operator;
          left = build.binary({ op, left, right: atom() });
        } else {
          at = back;
          return left;
        }
        operators++;
      }
    };
    const sum = (): FormulaNode => {
      let left = product();
      for (;;) {
        const back = at;
        skip();
        const op = signAt();
        if (op === null) {
          at = back;
          return left;
        }
        operators++;
        left = build.binary({ op, left, right: product() });
      }
    };
    const comparison = (): FormulaNode => {
      const left = sum();
      skip();
      if (!style.compares || !take('>')) return left;
      const right = sum();
      return build.call({ name: 'over', args: [left, right].map((expr) => ({ expr, start: expr.start, end: expr.end })), start: left.start, end: right.end });
    };
    const inside = comparison();
    const tree = style.hides ? build.call({ name: 'all', args: [{ expr: inside, start: inside.start, end: inside.end }], start: inside.start, end: inside.end }) : inside;
    const closed = style.compares === 'closed' ? tree.type === 'call' && text.includes(' > ') : undefined;
    skip();
    const end = at;
    if (style.strictCount && counts > 0 && operators > 0) throw new DiceError(message('twoResults', { example: '(2d6>>3)+1' } as never));
    if (style.needsDie && !/d/.test(text)) throw new DiceError(message('unexpected', { char: text[0], pos: 1 }));
    if (at < text.length && !(style.comment && text[at] === '#')) fail();
    return { tree, end, ...(closed === undefined ? {} : { closed }) };
  };
  return {
    name: style.name,
    read,
    rules: style.rules,
    functions: {
      all: { args: { min: 1, max: 1 }, evaluate: ([x]) => x.number().value },
      whole: { args: { min: 2, max: 2 }, evaluate: ([a, b]) => { const [x, y] = [a.number(), b.number()]; return { items: [{ value: { kind: 'number', value: Math.floor(x.value / y.value) }, dice: [...x.item.dice, ...y.item.dice] }] }; } },
      over: { args: { min: 2, max: 2 }, evaluate: ([a, b]) => { const [x, y] = [a.number(), b.number()]; return { items: [{ value: { kind: 'number', value: x.item.dice.filter((die) => die.value > y.value).length }, dice: x.item.dice }] }; } },
    },
  };
}

const PLUS = { '+': '+', '-': '-' } as const;
const engineOf = (style: Partial<Style>): DiceEngine => createEngine({ notation: notationOf({ name: 'small', signs: PLUS, ...style }) });
const NONE = (): number => {
  throw new Error('a die was rolled');
};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const texts = (parts: readonly RollPart[]): string[] => parts.map(({ op, text }) => `${op}${text}`);

/** Rolls and edits a formula with no change, in the four ways, and gives the texts of the parts. */
function same(engine: DiceEngine, formula: string, seed = 7): string[] {
  const first = engine.roll(formula, { random: random.seeded(seed) });
  const parts = copy(engine.edit(first));
  for (const redistribute of ['none', 'samePart', 'removed', 'all'] as const) {
    const again: Outcome = engine.roll(parts, { random: NONE, redistribute });
    assert.deepEqual([again.total, again.draws], [first.total, first.draws], `${formula} (${redistribute})`);
    assert.ok(engine.preview(parts, { redistribute }).every((part) => part.dice.every((die) => die.state === 'kept')), formula);
  }
  return texts(parts);
}

test('a sign that is not + or - is found by the tree, or the whole formula is one part', () => {
  // The part cannot have a sign that the roll does not write.
  const words = engineOf({ signs: { '&': '+', plus: '+', minus: '-' } });
  assert.deepEqual(same(words, '2d6 & 3d6'), ['+2d6 & 3d6']);
  assert.deepEqual(same(words, '2d6 plus 3d6 minus 1'), ['+2d6 plus 3d6 minus 1']);
  // With the two ways to write it, the roll would read the parts, but `edit` cannot see where one ends.
  const both = engineOf({ signs: { ...PLUS, '−': '-', plus: '+' } });
  assert.deepEqual(same(both, '2d6 + 1 − 3d6'), ['+2d6 + 1 − 3d6']);
  assert.deepEqual(same(both, '2d6 + 1 - 3d6'), ['+2d6', '+1', '-3d6']);
});

test('a sign inside a note is not the sign of the sum', () => {
  const quoted = engineOf({ note: /"[^"]*"/ });
  assert.deepEqual(same(quoted, '2d6 "fire + ice" + 3d6'), ['+2d6 "fire + ice"', '+3d6']);
  assert.deepEqual(same(quoted, '2d6 "a-b" - 3d6 "c+d" + 1'), ['+2d6 "a-b"', '-3d6 "c+d"', '+1']);
  const labels = engineOf({ note: /\[[^\]]*\]/ });
  assert.deepEqual(same(labels, '2d6 [fire + ice] + [cold-iron] 3d6'), ['+2d6 [fire + ice]', '+[cold-iron] 3d6']);
  // A note before and after the sign, that no way to look for it can tell.
  assert.deepEqual(same(quoted, '2d6 "a+b" + "c+d" 3d6'), ['+2d6 "a+b" + "c+d" 3d6']);
});

test('a notation that makes its modifiers again each time it reads still has its parts', () => {
  const fresh: Notation = {
    name: 'fresh',
    read(text, { build }) {
      const terms = [...text.matchAll(/(\d)d(\d)x?/g)].map(({ index, 0: all, 1: count, 2: faces }) =>
        build.dice({
          count: build.number({ value: Number(count), start: index, end: index + 1 }),
          faces: Number(faces),
          steps: all.endsWith('x') ? [{ type: 'custom', name: 'x', modifier: { takes: 'nothing', required: false, groups: false, average: false, apply: () => undefined }, number: null, target: null }] : [],
          start: index,
          end: index + all.length,
        }),
      );
      if (terms.length === 0) throw new DiceError(message('empty'));
      return { tree: terms.slice(1).reduce<FormulaNode>((left, right) => build.binary({ op: '+', left, right }), terms[0]) };
    },
  };
  assert.deepEqual(same(createEngine({ notation: fresh }), '2d6x+1d8x'), ['+2d6x', '+1d8x']);
});

test('a part that is not a formula alone keeps the whole formula in one part', () => {
  const dice = engineOf({ needsDie: true });
  assert.deepEqual(same(dice, '2d6+5'), ['+2d6+5']);
  assert.deepEqual(same(dice, '2d6-1d4'), ['+2d6', '-1d4']);
});

test('the sign of a part with an operator of the notation stays inside it, in parentheses', () => {
  const engine = engineOf({});
  assert.deepEqual(same(engine, '10 + -7 // 2'), ['+10', '+(-7 // 2)']);
  assert.deepEqual(same(engine, '10 - 7 // 2'), ['+10', '-(7 // 2)']);
  assert.deepEqual(same(engine, '20 + -1d6 // 2 * 3'), ['+20', '+(-1d6 // 2 * 3)']);
  // These are the same with the sign outside.
  assert.deepEqual(same(engine, '10 + -7 * 2 + -(7 // 2) - -1d6'), ['+10', '-7 * 2', '-(7 // 2)', '+1d6']);
  assert.deepEqual(same(engine, '10 + 7 // 2'), ['+10', '+7 // 2']);
  assert.deepEqual(same(engine, '10 + -7 % 4'), ['+10', '-7 % 4']);
  assert.deepEqual(same(engineOf({ rules: { remainderSign: 'divisor' } }), '10 + -7 % 4'), ['+10', '+(-7 % 4)']);
  // The parts can change places, and the total is still the same.
  const parts = engine.edit(engine.roll('10 - 7 // 2'));
  assert.equal(engine.roll([...parts].reverse()).total, 7);
  // With no parentheses in the notation, nobody can keep the sign there.
  assert.deepEqual(same(engineOf({ noParentheses: true }), '10 + -7 // 2'), ['+10 + -7 // 2']);
});

test('a part that takes no sign beside it is read in parentheses in a list', () => {
  const engine = engineOf({ strictCount: true });
  assert.equal(engine.tryRoll('7d10>>8+1').ok, false, 'the notation refuses it in a text');
  const first = engine.roll('7d10>>8', { random: random.seeded(3) });
  const parts = copy(engine.edit(first));
  assert.deepEqual(texts(parts), ['+7d10>>8']);
  const more = [...parts, { text: '2' }];
  assert.deepEqual(engine.preview(more).map((part) => part.dice.map((die) => die.state)), [Array(7).fill('kept'), []]);
  const got = engine.roll(more, { random: NONE });
  assert.deepEqual([got.formula, got.total], ['(7d10>>8)+2', (first.total ?? 0) + 2]);
  assert.ok(got.dice.every((die) => die.reused));
  assert.equal(engine.roll([{ text: '20' }, { op: '-', text: '3d6>>2' }, { text: '' }, { text: '1d6' }], { random: random.seeded(1) }).formula, '20-(3d6>>2)+1d6');
  assert.deepEqual(same(engine, got.formula), ['+(7d10>>8)', '+2']);
  // One part has no other beside it, and its text stays as it is.
  assert.equal(engine.roll(parts, { random: NONE }).formula, '7d10>>8');
  // With no parentheses in the notation, the error is the one of the sum.
  const error = engineOf({ strictCount: true, noParentheses: true }).tryRoll(more);
  assert.equal(!error.ok && error.error.code, 'twoResults');
});

test('a part that takes nothing beside it is in parentheses in a list, and its dice are not rolled again', () => {
  const engine = engineOf({ compares: 'closed' });
  const first = engine.roll('3d6 > 3', { random: random.sequence([0.9, 0.1, 0.9]) });
  assert.equal(first.total, 2);
  const parts = copy(engine.edit(first));
  const roll = (list: RollPart[]): [string, number | null, boolean[]] => {
    const { formula, total, dice } = engine.roll(list, { random: () => 0.99 });
    return [formula, total, dice.map((die) => die.reused === true)];
  };
  const kept = [true, true, true];
  // In the target, the 4 would leave no die over it.
  assert.deepEqual(roll([...parts, { text: '1d4' }]), ['(3d6 > 3)+1d4', 6, [...kept, false]]);
  assert.deepEqual(roll([{ text: '1d4' }, ...parts]), ['1d4+(3d6 > 3)', 6, [false, ...kept]]);
  assert.deepEqual(roll([{ text: '5' }, { ...parts[0], op: '-' }, { text: '1d6 > 2' }]), ['5-(3d6 > 3)+(1d6 > 2)', 4, [...kept, false]]);
  assert.deepEqual(roll([{ ...parts[0], op: '-' }]), ['-(3d6 > 3)', -2, kept]);
  // With nothing beside it, the text stays as it is.
  assert.deepEqual(roll(parts), ['3d6 > 3', 2, kept]);
  assert.deepEqual(roll([...parts, { text: '' }]), ['3d6 > 3', 2, kept]);
  assert.deepEqual(engine.preview([...parts, { text: '1d4' }]).map((part) => part.dice.map((die) => die.state)), [Array(3).fill('kept'), ['new']]);
  assert.deepEqual(same(engine, '(3d6 > 3)+1d4'), ['+(3d6 > 3)', '+1d4']);
  // The engine cannot know it alone: what follows goes in the target, as in a text.
  assert.equal(engineOf({ compares: 'silent' }).roll([{ text: '3d6 > 3' }, { text: '4' }], { random: () => 0.99 }).formula, '3d6 > 3+4');
  // With no parentheses in the notation, the list is an error, and never another formula.
  const error = engineOf({ compares: 'closed', noParentheses: true }).tryRoll([{ text: '3d6 > 3' }, { text: '4' }]);
  assert.ok(!error.ok && error.error.code === 'part');
  // The place is the one in the text of the part, with no parentheses of the engine.
  const last: Notation = {
    ...notationOf({ name: 'last', signs: PLUS, compares: 'closed' }),
    read(text, context) {
      const at = text.indexOf('>');
      if (at >= 0 && /[()]/.test(text)) throw new DiceError(message('unexpected', { char: '>', pos: at + 1 }));
      return notationOf({ name: 'last', signs: PLUS, compares: 'closed' }).read(text, context);
    },
  };
  const placed = createEngine({ notation: last }).tryRoll([{ text: '4' }, { text: '3d6 > 3' }]);
  assert.equal(!placed.ok && placed.error.text, 'Part 2: ">" does not fit at position 5.');
  // With another part that takes no sign, the two are in parentheses.
  assert.equal(engineOf({ compares: 'closed', strictCount: true }).roll([{ text: '3d6 > 3' }, { text: '2d6>>3' }], { random: () => 0.99 }).formula, '(3d6 > 3)+(2d6>>3)');
});

test('the sign at the start of a closed formula is of its first term, and not of the whole formula', () => {
  for (const hides of [false, true]) {
    const engine = engineOf({ compares: 'closed', hides });
    const first = engine.roll('-2+3d6 > 3', { random: random.sequence([0.9, 0.1, 0.9]) });
    assert.equal(first.total, 2);
    const parts = copy(engine.edit(first));
    const again = engine.roll(parts, { random: NONE });
    assert.deepEqual([again.total, again.dice.every((die) => die.reused)], [2, true], again.formula);
    assert.equal(engine.roll([{ ...parts[0], op: '-' }], { random: NONE }).total, -2);
    assert.equal(engine.roll([...parts, { text: '1d4' }], { random: () => 0.99 }).total, 6);
    // The same for a text that a person writes.
    assert.equal(engine.roll([{ text: ' -2+3d6 > 3' }], { random: () => 0.99 }).formula, '-2+3d6 > 3');
    assert.equal(engine.roll([{ op: '-', text: '-2+3d6 > 3' }, { text: '1' }], { random: () => 0.99 }).formula, '-(-2+3d6 > 3)+1');
  }
});

test('a part that is wrong alone is still the error, with its place', () => {
  const error = engineOf({ strictCount: true }).tryRoll([{ text: '3d6>>2' }, { text: '2d' }]);
  assert.ok(!error.ok && error.error.code === 'part');
  assert.equal(error.error.text, 'Part 2: "d" does not fit at position 2.');
});

test('the comment after the formula is in no part, for dice of symbols too', () => {
  assert.deepEqual(same(engineOf({ comment: true }), '2d6+1 # a+b'), ['+2d6', '+1']);
  assert.deepEqual(same(engineOf({ comment: true, needsDie: true }), '2d6+1 # a+b'), ['+2d6+1']);
  const noted: Notation = {
    ...signs,
    name: 'noted',
    read(text, context) {
      const [dice] = text.split(';');
      return { ...signs.read(dice, context), end: dice.trimEnd().length };
    },
  };
  const engine = createEngine({ notation: noted });
  const parts = engine.edit(engine.roll('2go ; to hit', { random: random.seeded(1) }));
  assert.deepEqual(texts(parts), ['+2go']);
  assert.equal(engine.roll([...parts, { text: '2r' }], { random: random.seeded(1) }).formula, '2go 2r');
});

test('parts of dice of symbols stay apart, and an error says the part it is in', () => {
  const engine = createEngine({ notation: signs });
  const count = (list: RollPart[]): number => engine.roll(list, { random: random.seeded(1) }).draws.length;
  // Side by side with nothing between them, the last two would be 12 dice.
  assert.equal(count([{ text: '2g' }, { text: 'y' }, { text: '2r' }]), 5);
  const error = engine.tryRoll([{ text: '2g' }, { text: '' }, { text: '1y$' }]);
  assert.ok(!error.ok && error.error.code === 'part');
  assert.equal(error.error.text, 'Part 3: "$" does not fit at position 3.');
  const digits = engine.tryRoll([{ text: '2g1' }, { text: '2y' }]);
  assert.equal(digits.ok, false, 'a number with no die does not take the number of the next part');
});

test('a mistake of the notation is not taken for a part that does not read', () => {
  const inner = notationOf({ name: 'small', signs: PLUS, strictCount: true });
  let wrong: RegExp | null = null;
  const engine = createEngine({
    notation: {
      ...inner,
      read(text, context) {
        if (wrong?.test(text)) throw new RangeError('a mistake');
        return inner.read(text, context);
      },
    },
  });
  const [count] = engine.edit(engine.roll('3d6>>2', { random: random.seeded(1) }));
  const sum = engine.roll('1d6+2', { random: random.seeded(1) });
  const list = [count, { text: '2d4' }];
  for (const [text, go] of [
    [/^2$/, () => engine.edit(sum)],
    [/^3d6>>2\+1$/, () => engine.preview(list)],
    [/^\(/, () => engine.preview(list)],
  ] as const) {
    wrong = null;
    go();
    wrong = text;
    assert.throws(go, /^RangeError: a mistake$/, String(text));
  }
  const side = createEngine({
    notation: {
      ...signs,
      read: () => {
        throw new RangeError('a mistake');
      },
    },
  });
  assert.throws(() => side.preview([{ text: 'g' }, { text: 'y' }]), /^RangeError: a mistake$/);
});

test('a notation where a space changes a number keeps the formula in one part', () => {
  const spaced: Notation = {
    name: 'spaced',
    read(text, { build }) {
      const [, count, faces, plus, number] = /^(\d)d(\d)(?:( ?)\+ ?(\d))?$/.exec(text) ?? [];
      if (count === undefined) return { tree: build.number({ value: Number(text), start: 0, end: text.length }) };
      const dice = build.dice({ count: build.number({ value: Number(count), start: 0, end: 1 }), faces: Number(faces), start: 0, end: 3 });
      if (number === undefined) return { tree: dice };
      return { tree: build.binary({ op: '+', left: dice, right: build.number({ value: Number(number) * (plus === ' ' ? 10 : 1), start: text.length - 1, end: text.length }) }) };
    },
  };
  const engine = createEngine({ notation: spaced });
  assert.deepEqual(same(engine, '1d6 + 2'), ['+1d6 + 2']);
  assert.deepEqual(same(engine, '1d6+2'), ['+1d6', '+2']);
});
