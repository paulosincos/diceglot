import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import type { DiceNode, Node } from '../src/ast.ts';
import { DiceError } from '../src/errors.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { ROLL20_RULES, parse } from '../src/roll20/parser.ts';
import { english } from './helpers.ts';

const FUNCTIONS = BUILT_IN;

const readJson = (name: string): unknown => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

interface Case {
  group: string;
  formula: string;
  error?: string;
  vars?: Record<string, string | number>;
}
interface Parity {
  refused: { formula: string; error: string }[];
  documented: { formula: string }[];
  recorded: { formula: string }[];
  extensions: { formula: string }[];
}

const cases = (readJson('notation-cases.json') as { cases: Case[] }).cases;
const parity = readJson('parity-roll20.json') as Parity;

const message = (key: string, vars?: Record<string, string | number>): string => english(key, vars);
const shown = (formula: string): string => (formula.length > 60 ? `${formula.slice(0, 57)}... (${formula.length} chars)` : formula);

/** Is `text` the message `key` with some values? Every placeholder matches anything. */
function isMessageOf(key: string, text: string): boolean {
  const pattern = message(key, {})
    .replace(/[.*+?^$()|[\]\\]/g, (c) => `\\${c}`)
    .replace(/\\?\{\w+\\?\}/g, '.*');
  return new RegExp(`^${pattern}$`, 's').test(text);
}

/** The message the parser gives for a formula, or null when it reads it. */
function failure(formula: string): string | null {
  try {
    parse(formula, FUNCTIONS);
    return null;
  } catch (e) {
    if (e instanceof DiceError) return e.message;
    throw e;
  }
}

/** Every formula must be read; the failures name the formula. */
function readsAll(formulas: string[]): void {
  const failures = formulas.map((formula) => ({ formula, error: failure(formula) })).filter((f) => f.error !== null);
  assert.deepEqual(failures, []);
}

// The cases of the spec

const syntaxErrors = cases.filter((c) => c.group === 'erros de sintaxe');
const freeTextErrors = cases.filter((c) => c.group === 'texto livre' && c.error);
const readable = cases.filter((c) => !syntaxErrors.includes(c) && !freeTextErrors.includes(c));

for (const c of [...syntaxErrors, ...freeTextErrors]) {
  test(`${c.group}: ${shown(c.formula)} gives ${c.error}`, () => {
    assert.ok(c.error);
    assert.equal(failure(c.formula), message(c.error, c.vars));
  });
}

test('the formulas of every other case are read without an error', () => {
  assert.ok(readable.length > 200);
  readsAll(readable.map((c) => c.formula));
});

test('the documented Roll20 formulas are read', () => {
  assert.equal(parity.documented.length, 85);
  readsAll(parity.documented.map((c) => c.formula));
});

test('the recorded Roll20 formulas are read', () => {
  assert.equal(parity.recorded.length, 1619);
  readsAll(parity.recorded.map((c) => c.formula));
});

test('the extensions are read', () => {
  assert.equal(parity.extensions.length, 59);
  readsAll(parity.extensions.map((c) => c.formula));
});

test('the refused formulas the parser can see fail with the key of the file; the others are read', () => {
  const rollTime = ['error.divZero', 'error.notFinite', 'error.unknownName'];
  const wrong = parity.refused
    .map((r) => ({ formula: r.formula, expected: rollTime.includes(r.error) ? null : r.error, got: failure(r.formula) }))
    .filter((r) => (r.expected === null ? r.got !== null : r.got === null || !isMessageOf(r.expected, r.got)));
  assert.deepEqual(wrong, []);
});

// Trees written by hand: positions, labels and the order of the modifiers

const p = (formula: string) => parse(formula, FUNCTIONS);
const num = (value: number, start: number, end: number): Node => ({ type: 'number', value, start, end });

/** A die as the parser writes it when nothing but the count and the faces were written. */
const plainDie = (count: Node | null, faces: DiceNode['faces'], start: number, end: number): DiceNode => ({
  type: 'dice',
  count,
  quantity: 'round',
  faces,
  critical: { faces: true, success: [], failure: [] },
  targets: 'value',
  draw: { explode: null, rerolls: [] },
  steps: [],
  start,
  end,
});

test('a die with a bonus', () => {
  assert.deepEqual(p('2d6+3'), {
    end: 5,
    rules: ROLL20_RULES,
    node: {
      type: 'binary',
      op: '+',
      start: 0,
      end: 5,
      left: plainDie(num(2, 0, 1), { kind: 'range', min: 1, max: 6 }, 0, 3),
      right: num(3, 4, 5),
    },
  });
});

test('spaces stay out of the ends of the nodes', () => {
  const { node, end } = p('  1d20 +  5  ');
  assert.equal(end, 11);
  assert.deepEqual([node.start, node.end], [2, 11]);
  assert.ok(node.type === 'binary');
  assert.deepEqual([node.left.start, node.left.end], [2, 6]);
  assert.deepEqual([node.right.start, node.right.end], [10, 11]);
});

test('modifiers fill in the parts of the die, with the positions of their targets', () => {
  const { node } = p('4d6kh3r1!>5');
  assert.ok(node.type === 'dice');
  assert.deepEqual(node.steps, [{ type: 'keep', which: 'high', count: 3, ties: 'first', skipLone: false }]);
  // Roll20 includes the target in `>` and `<`, so the tree says `>=`.
  assert.deepEqual(node.draw, {
    explode: { mode: 'add', target: { op: '>=', value: num(5, 10, 11), start: 9, end: 11 } },
    rerolls: [{ once: false, target: { op: '=', value: num(1, 7, 8), start: 7, end: 8 } }],
  });
  assert.equal(node.end, 11);
});

test('modifiers are read longest first', () => {
  const kinds = (formula: string): string[] => {
    const { node } = p(formula);
    assert.ok(node.type === 'dice');
    const { explode, rerolls } = node.draw;
    const steps = node.steps.flatMap((step) => {
      switch (step.type) {
        case 'sort':
          return [step.order === 'desc' ? 'sd' : 'sa'];
        case 'match':
          return [step.distinct ? 'mt' : 'm'];
        case 'keep':
          return [step.which === 'high' ? 'kh' : 'kl'];
        case 'drop':
          return [step.which === 'high' ? 'dh' : 'dl'];
        case 'count':
          return [...step.hits.map(() => 'success'), ...step.misses.map(() => 'failure')];
        default:
          return [step.type];
      }
    });
    return [
      ...(explode ? [{ add: '!', merge: '!!', penetrate: '!p' }[explode.mode]] : []),
      ...rerolls.map((r) => (r.once ? 'ro' : 'r')),
      ...steps,
      ...node.critical.success.map(() => 'critical'),
      ...node.critical.failure.map(() => 'critical'),
    ];
  };
  assert.deepEqual(kinds('3d6!!'), ['!!']);
  assert.deepEqual(kinds('3d6!p'), ['!p']);
  assert.deepEqual(kinds('3d6ro1r2'), ['ro', 'r']);
  assert.deepEqual(kinds('3d6mt2'), ['mt']);
  assert.deepEqual(kinds('3d6dhdl'), ['dh', 'dl']);
  assert.deepEqual(kinds('4d6dl1s'), ['dl', 'sa']);
  assert.deepEqual(kinds('4d6S'), ['sa']);
  assert.deepEqual(kinds('3d6>4f1cs6cf1'), ['success', 'failure', 'critical', 'critical']);
  assert.deepEqual(kinds('2D6KH1'), ['kh']);
});

test('a die with a calculated count and faces', () => {
  const { node } = p('(1d4)d(2+4)');
  assert.ok(node.type === 'dice');
  assert.equal(node.count?.type, 'dice');
  assert.deepEqual([node.start, node.end], [0, 11]);
  assert.equal(node.faces.kind, 'expr');
  if (node.faces.kind === 'expr') assert.deepEqual([node.faces.expr.start, node.faces.expr.end], [7, 10]);
});

test('the kinds of faces', () => {
  const faces = (formula: string) => {
    const { node } = p(formula);
    assert.ok(node.type === 'dice');
    return node.faces;
  };
  assert.deepEqual(faces('d20'), { kind: 'range', min: 1, max: 20 });
  assert.deepEqual(faces('2d%'), { kind: 'range', min: 1, max: 100 });
  assert.deepEqual(faces('4dF'), { kind: 'range', min: -1, max: 1 });
  assert.deepEqual(faces('dF'), { kind: 'range', min: -1, max: 1 });
  assert.deepEqual(faces('0d0'), { kind: 'range', min: 1, max: 0 });
  assert.equal(p('dex').node.type, 'name');
  assert.equal(p('dF2').node.type, 'name');
});

test('a name followed by a parenthesis is a function, even after a space', () => {
  const { node } = p('max(1d8, 1d6)+2');
  assert.ok(node.type === 'binary' && node.left.type === 'call');
  assert.equal(node.left.name, 'max');
  assert.deepEqual(
    node.left.args.map((a) => [a.start, a.end]),
    [
      [4, 7],
      [9, 12],
    ],
  );
  assert.deepEqual([node.left.start, node.left.end], [0, 13]);
  assert.equal(failure('dex (oi)'), message('error.unknownFunction', { name: 'dex', pos: 1 }));
  assert.equal(p('max').node.type, 'name');
});

test('labels name the results of an argument only when they end it', () => {
  const { node } = p('each({1d20+5[Ataque], 2d6+3 [Dano], 1d4[A]+1, [B] 1d6})');
  assert.ok(node.type === 'call');
  const group = node.args[0].expr;
  assert.ok(group.type === 'group');
  assert.deepEqual(
    group.args.map((a) => a.label),
    ['Ataque', 'Dano', undefined, undefined],
  );
  assert.equal(node.args[0].label, undefined);
  const formula = 'each({1d20+5[Ataque], 2d6+3 [Dano], 1d4[A]+1, [B] 1d6})';
  assert.deepEqual(
    group.args.map((a) => formula.slice(a.start, a.end)),
    ['1d20+5[Ataque]', '2d6+3 [Dano]', '1d4[A]+1', '[B] 1d6'],
  );
});

test('the labels of the whole formula stay out of the nodes but inside the end', () => {
  const { node, end } = p('[Fogo]2d6[]+3 [x]');
  assert.equal(end, 17);
  assert.ok(node.type === 'binary');
  assert.deepEqual([node.start, node.end], [6, 13]);
  assert.deepEqual([node.left.start, node.left.end], [6, 9]);
  assert.equal(p('2d6[Fogo]').end, 9);
});

test('an empty label does not name an argument', () => {
  const { node } = p('max(1d6[A][], 2)');
  assert.ok(node.type === 'call');
  assert.equal(node.args[0].label, undefined);
});

test('a label loses the spaces at its edges, and a label of only spaces is empty', () => {
  const formula = 'max(1d6[ Ataque ], 2d6[ ], 3[A][  ], 4[ B ])';
  const { node } = p(formula);
  assert.ok(node.type === 'call');
  assert.deepEqual(
    node.args.map((a) => a.label),
    ['Ataque', undefined, undefined, 'B'],
  );
  // Only the label changes: the positions still cover what was written.
  assert.deepEqual(
    node.args.map((a) => formula.slice(a.start, a.end)),
    ['1d6[ Ataque ]', '2d6[ ]', '3[A][  ]', '4[ B ]'],
  );
  const whole = p('[ ]2d6[ ]');
  assert.deepEqual([whole.node.start, whole.node.end, whole.end], [3, 6, 9]);
});

test('unary signs, powers and the other operators', () => {
  const { node } = p('-2**2');
  assert.deepEqual(node, {
    type: 'negate',
    sign: '-',
    start: 0,
    end: 5,
    expr: { type: 'binary', op: '**', start: 1, end: 5, left: num(2, 1, 2), right: num(2, 4, 5) },
  });
  const right = p('2**3**2').node;
  assert.ok(right.type === 'binary' && right.right.type === 'binary');
  assert.equal(p('5--2').node.type, 'binary');
  assert.equal(p('+1d6+3').node.type, 'binary');
  const rem = p('7 % 3 * 2').node;
  assert.ok(rem.type === 'binary' && rem.op === '*' && rem.left.type === 'binary' && rem.left.op === '%');
});

test('a group has its arguments and its modifiers', () => {
  const { node, end } = p('{4d6+2, 3d8}kh1>3');
  assert.equal(end, 17);
  assert.ok(node.type === 'group');
  assert.equal(node.args.length, 2);
  assert.deepEqual(
    node.steps.map((step) => step.type),
    ['keep', 'count'],
  );
  assert.equal(node.modifiersAt, 12);
  const [, count] = node.steps;
  assert.ok(count.type === 'count');
  assert.deepEqual(
    count.hits.map((target) => [target.start, target.end]),
    [[15, 17]],
  );
  assert.deepEqual([node.start, node.end], [0, 17]);
  assert.equal(failure('{2d6}!'), message('error.unexpected', { char: '!', pos: 6 }));
  assert.equal(failure('{2d6}s'), message('error.unknownModifier', { name: 's', pos: 6 }));
});

test('the end of the formula, with free text after it', () => {
  assert.equal(p('1d20+5').end, 6);
  assert.equal(p('1d20+5   ').end, 6);
  assert.equal(p('1d20+5 Iniciativa').end, 6);
  assert.equal(p('1d20+5, fogo').end, 6);
  assert.equal(p('1d20+5: fogo').end, 6);
  assert.equal(p('1d20+5; fogo').end, 6);
  assert.equal(p('1d20+5. fogo').end, 6);
  assert.equal(p('1d20+5\\+5 de bônus').end, 6);
  assert.equal(p('1d20+5 \\ +5 de bônus').end, 6);
  assert.equal(p('1d20 dex').end, 4);
  assert.equal(p('1d20 - 1 dex').end, 8);
  assert.equal(p('2d6 r').end, 3);
});

test('free text that looks like notation is an error unless it follows a backslash', () => {
  assert.equal(failure('4d6 kh3'), message('error.textLooksLikeDice', { text: 'kh3', pos: 5 }));
  assert.equal(failure('1d6 {oi}'), message('error.textLooksLikeDice', { text: '{oi}', pos: 5 }));
  assert.equal(failure('1d6   r<2 depois'), message('error.textLooksLikeDice', { text: 'r<2', pos: 7 }));
  assert.equal(failure('1d6, 2d4'), message('error.textLooksLikeDice', { text: '2d4', pos: 6 }));
  assert.equal(failure('1d6 \\ 4d6 kh3'), null);
  assert.equal(failure('1d6 2nd'), null);
  assert.equal(failure('1d6 d'), null);
  assert.equal(failure('1d6 dex'), null);
  assert.equal(failure('1d6 ro'), message('error.textLooksLikeDice', { text: 'ro', pos: 5 }));
});

test('the positions of the errors', () => {
  assert.equal(failure('1d20+5, (2d6'), message('error.textLooksLikeDice', { text: '(2d6', pos: 9 }));
  assert.equal(failure('2d6+max(1, 1d)'), message('error.missingFaces', { pos: 12 }));
  assert.equal(failure('1d6+foo(1)'), message('error.unknownFunction', { name: 'foo', pos: 5 }));
  assert.equal(failure('(1d6'), message('error.missing', { close: ')' }));
  assert.equal(failure('floor(1d6'), message('error.missing', { close: ')' }));
  assert.equal(failure('2d6!>'), message('error.conditionNumber', { condition: '>' }));
  assert.equal(failure('3d6>=3>4'), message('error.repeatedModifier', { name: '>', pos: 7 }));
  assert.equal(failure('4d6 d6'), message('error.textLooksLikeDice', { text: 'd6', pos: 5 }));
  assert.equal(failure('1 + * 2'), message('error.unexpected', { char: '*', pos: 5 }));
  assert.equal(failure('2d6 ^ 2'), message('error.textLooksLikeDice', { text: '^', pos: 5 }));
  assert.equal(failure('1.5d6'), message('error.wholeDice'));
  assert.equal(failure('1000000001'), message('error.tooLarge', { number: '1000000001' }));
  assert.equal(failure('1d1000000001'), message('error.tooLarge', { number: '1000000001' }));
});

test('1d0 is an error, 0d0 and a calculated 1d(0) are not', () => {
  assert.equal(failure('1d0'), message('error.noFaces'));
  assert.equal(failure('0d0'), null);
  assert.equal(failure('1d(0)'), null);
});

test('limits: length and depth', () => {
  assert.equal(failure('+1'.repeat(500)), null);
  assert.equal(failure('+1'.repeat(500) + '1'), message('error.tooLong', { max: 1000 }));
  assert.equal(failure(`${'('.repeat(99)}1${')'.repeat(99)}`), null);
  assert.equal(failure(`${'('.repeat(100)}1${')'.repeat(100)}`), message('error.tooDeep'));
  assert.equal(failure('-'.repeat(101) + '1'), message('error.tooDeep'));
  assert.equal(failure(`${'-'.repeat(99)}1`), null);
  assert.equal(failure(`${'{'.repeat(120)}1${'}'.repeat(120)}`), message('error.tooDeep'));
});

test('repeated modifiers: once only for explosion, success, sort and match', () => {
  assert.equal(failure('3d6!!p'), message('error.unknownModifier', { name: 'p', pos: 6 }));
  assert.equal(failure('3d6!p!'), message('error.repeatedModifier', { name: '!', pos: 6 }));
  assert.equal(failure('3d6sasd'), message('error.repeatedModifier', { name: 'sd', pos: 6 }));
  assert.equal(failure('3d6mmt'), message('error.repeatedModifier', { name: 'mt', pos: 5 }));
  assert.equal(failure('3d6r1r2ro3cs6cs5kh1kl1dh1dl1'), null);
  assert.equal(failure('3d6>3f1f2'), null);
  assert.equal(failure('3d6>2dh1f1'), null);
  assert.equal(failure('3d6f1>3'), message('error.failureAlone', { pos: 4 }));
});

// Writings the first measurement of the tests found loose

test('a failure needs a target, and a target may start with a point', () => {
  assert.equal(failure('3d6>3f'), message('error.conditionNumber', { condition: 'f' }));
  assert.equal(failure('3d6>.5f'), message('error.conditionNumber', { condition: 'f' }));
  const { node, end } = p('3d6>.5');
  assert.equal(end, 6);
  assert.ok(node.type === 'dice');
  assert.deepEqual(node.steps, [{ type: 'count', hits: [{ op: '>=', value: num(0.5, 4, 6), start: 3, end: 6 }], misses: [], exclusive: false, fresh: false }]);
});

test('two operators in a row, and a function name with a point, are errors with a position', () => {
  assert.equal(failure('2* *3'), message('error.unexpected', { char: '*', pos: 4 }));
  assert.equal(failure('a.b(1)'), message('error.unknownFunction', { name: 'a.b', pos: 1 }));
  assert.equal(failure('a.b'), message('error.unexpected', { char: '.', pos: 2 }));
});

test('a separator ends the formula only when text follows it', () => {
  assert.equal(p('1d6, ').end, 3);
  assert.equal(failure('1d6,'), message('error.unexpected', { char: ',', pos: 4 }));
  assert.equal(failure('5d6m|avg'), message('error.unexpected', { char: '|', pos: 5 }));
});

test('k and d without a number have no count, and keep the highest and drop the lowest', () => {
  const kinds = (formula: string) => {
    const { node } = p(formula);
    assert.ok(node.type === 'dice');
    return node.steps;
  };
  // The tree says the one die the rules give.
  assert.deepEqual(kinds('4d6k'), [{ type: 'keep', which: 'high', count: 1, ties: 'first', skipLone: false }]);
  assert.deepEqual(kinds('4d6d'), [{ type: 'drop', which: 'low', count: 1, ties: 'first', skipLone: false }]);
});

test('the tree says the meaning of a die, so the evaluator does not have to know it', () => {
  const die = (formula: string): DiceNode => {
    const { node } = p(formula);
    assert.ok(node.type === 'dice');
    return node;
  };
  // A Fate die is compared by the position of the face, and has no critical by its faces.
  assert.deepEqual([die('4dF').targets, die('4dF').critical.faces], ['index', false]);
  assert.deepEqual([die('4d6').targets, die('4d6').critical.faces], ['value', true]);
  assert.equal(die('3d6!!>5').draw.explode?.mode, 'merge');
  assert.equal(die('3d6!p').draw.explode?.mode, 'penetrate');
  assert.deepEqual(die('3d6!').draw.explode, { mode: 'add', target: null });
  assert.equal(die('3d6cs6cf1').critical.success.length + die('3d6cs6cf1').critical.failure.length, 2);
  // The order of the steps is the one of Roll20, whatever the order written.
  assert.deepEqual(
    die('5d6sd>3m2dl1kh2').steps.map((step) => step.type),
    ['keep', 'drop', 'count', 'match', 'sort'],
  );
  assert.equal(p('1d6').rules, ROLL20_RULES);
});

test('a parenthesis is a count of dice when a die follows it directly, and Fate takes the count as a sign of a die', () => {
  assert.equal(failure('(2)dFx'), message('error.unknownModifier', { name: 'x', pos: 6 }));
  assert.equal(failure('2dFx'), message('error.unknownModifier', { name: 'x', pos: 4 }));
  assert.equal(p('(2)dF').node.type, 'dice');
  // After a space it is a plain parenthesis, and the rest is text.
  const spaced = p('(2) dFx');
  assert.equal(spaced.node.type, 'paren');
  assert.equal(spaced.end, 3);
});

test('a star after a division or a remainder is an unexpected character, not the start of a text', () => {
  assert.equal(failure('2/*3'), message('error.unexpected', { char: '*', pos: 3 }));
  assert.equal(failure('2%*3'), message('error.unexpected', { char: '*', pos: 3 }));
  assert.equal(failure('2 % * 3'), message('error.unexpected', { char: '*', pos: 5 }));
});

test('a number of 1,000,000,000 is read, and one more is too large', () => {
  for (const formula of ['1000000000', '1d1000000000', '3d6>1000000000', '3d6kh1000000000', '1000000000d1']) assert.equal(failure(formula), null, formula);
  assert.equal(failure('3d6>1000000001'), message('error.tooLarge', { number: '1000000001' }));
  assert.equal(failure('3d6kh1000000001'), message('error.tooLarge', { number: '1000000001' }));
  assert.equal(failure('1000000001d1'), message('error.tooLarge', { number: '1000000001' }));
});
