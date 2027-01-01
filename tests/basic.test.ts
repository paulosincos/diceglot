/**
 * The basic notation (docs/notations/basic.md, decision D78): the usual arithmetic, with dice in it. What it refuses
 * matters as much as what it reads.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { basic, createEngine, obsidiandiceroller, random, rpgdiceroller } from '../src/index.ts';
import type { Outcome } from '../src/index.ts';
import { faces, script } from './helpers.ts';

const engine = createEngine({ notation: basic });

const rolled = (formula: string, ...numbers: number[][]): Outcome => engine.roll(formula, { random: script(...numbers) });

/** The code of the error of a formula, with the position it says, or null when it reads. */
function wrong(formula: string): string | null {
  const result = engine.tryRoll(formula);
  if (result.ok) return null;
  const { code, vars } = result.error as { code: string; vars?: { pos?: number } };
  return vars?.pos === undefined ? code : `${code} ${vars.pos}`;
}

test('it reads dice and whole numbers, added and subtracted', () => {
  assert.equal(rolled('1d6+2', faces(6, 4)).text, '1d6+2 = [4]+2 = 6');
  assert.equal(rolled('d20', faces(20, 13)).text, 'd20 = [13] = 13');
  assert.equal(rolled('2D6', faces(6, 4, 5)).text, '2D6 = [4, 5] = 9');
  assert.equal(rolled('1d8 + 2d6 - 1', faces(8, 7), faces(6, 2, 3)).text, '1d8 + 2d6 - 1 = [7] + [2, 3] - 1 = 11');
  assert.equal(rolled('5').total, 5);
  assert.equal(rolled('0d6').total, 0);
  assert.equal(rolled('d100', faces(100, 73)).total, 73);
});

test('it multiplies and divides, before it adds and subtracts', () => {
  assert.equal(rolled('2+3*4').total, 14);
  assert.equal(rolled('20-6/2*3').total, 11);
  assert.equal(rolled('8/2/2').total, 2);
  assert.equal(rolled('1d6 * 10 + 1d4', faces(6, 3), faces(4, 2)).text, '1d6 * 10 + 1d4 = [3] * 10 + [2] = 32');
  assert.equal(rolled('-2*3+1').total, -5);
});

test('a division is not rounded, and one by zero is an error', () => {
  assert.equal(rolled('7/2').total, 3.5);
  assert.equal(rolled('1d6/2', faces(6, 3)).text, '1d6/2 = [3]/2 = 1.5');
  assert.equal(rolled('1d6/2*2', faces(6, 3)).total, 3);
  for (const formula of ['1/0', '1d6/(2-2)', '0*(1/0)']) assert.equal(wrong(formula), 'divZero', formula);
});

test('parentheses say what comes first, and take a sum with its sign', () => {
  assert.equal(rolled('(1d6+2)*2', faces(6, 3)).text, '(1d6+2)*2 = ([3]+2)*2 = 10');
  assert.equal(rolled('10-(3-2)').total, 9);
  assert.equal(rolled('8/(2/2)').total, 8);
  assert.equal(rolled('2*(-1d4 + 5)', faces(4, 3)).total, 4);
  assert.equal(rolled('-(1d4+1)', faces(4, 3)).total, -4);
  assert.equal(rolled(' ( ( 1d6 ) ) / ( 2 ) ', faces(6, 4)).total, 2);
});

test('Safeguard S6: 99 parentheses roll, and 100 are too deep, with no deep stack', () => {
  const nested = (levels: number): string => `${'('.repeat(levels)}1${')'.repeat(levels)}`;
  assert.equal(rolled(nested(99)).total, 1);
  assert.equal(wrong(nested(100)), 'tooDeep');
  const long = engine.with({ limits: { length: 10_000 } }).tryRoll('('.repeat(10_000));
  assert.equal(long.ok ? null : long.error.code, 'tooDeep');
  const shallow = engine.with({ limits: { depth: 2 } });
  assert.equal(shallow.roll('(1)+(2)*(3)').total, 7);
  assert.equal(shallow.tryRoll('((1))').ok, false);
});

test('the calculation goes from left to right, and a sign can be the first', () => {
  assert.equal(rolled('10-3-2').total, 5);
  assert.equal(rolled('10-3+2').total, 9);
  assert.equal(rolled('-1d4+10', faces(4, 3)).text, '-1d4+10 = -[3]+10 = 7');
  assert.equal(rolled('+1d4', faces(4, 3)).total, 3);
  assert.equal(rolled('- 2 + 5').total, 3);
});

test('spaces go around the operators and at the two ends, and stay in the text', () => {
  assert.equal(rolled('  1d6  +\t2 ', faces(6, 4)).total, 6);
  assert.equal(rolled(' - 1d6 ', faces(6, 4)).total, -4);
  assert.deepEqual(['1 d6', '1d 6', '1d6 2', '1 2'].map(wrong), ['unexpected 3', 'missingFaces 2', 'unexpected 5', 'unexpected 3']);
});

test('what is not arithmetic with dice is an error that says where', () => {
  const cases: [string, string][] = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['1d6+', 'endsEarly'],
    ['-', 'endsEarly'],
    ['1d6 + ', 'endsEarly'],
    ['1d', 'missingFaces 2'],
    ['d', 'missingFaces 1'],
    ['1d+2', 'missingFaces 2'],
    ['1d +2', 'missingFaces 2'],
    ['3 + 2d-1', 'missingFaces 6'],
    ['1d0', 'noFaces'],
    ['d%', 'unexpected 2'],
    ['4dF', 'unexpected 3'],
    ['4d6kh3', 'unexpected 4'],
    ['1d6!', 'unexpected 4'],
    ['5d6>=4', 'unexpected 4'],
    ['1d6*', 'endsEarly'],
    ['(', 'endsEarly'],
    ['(1d6', 'missingClose'],
    ['(1d6+2', 'missingClose'],
    ['(1d6 x', 'unexpected 6'],
    ['()', 'unexpected 2'],
    ['(1+)', 'unexpected 4'],
    [')', 'unmatchedClose'],
    ['1+)', 'unmatchedClose'],
    ['1d6)', 'unmatchedClose'],
    ['(1d)', 'missingFaces 3'],
    ['2d*3', 'missingFaces 2'],
    ['*2', 'unexpected 1'],
    ['2**3', 'unexpected 3'],
    ['2*-3', 'unexpected 3'],
    ['2(3)', 'unexpected 2'],
    ['(1)(2)', 'unexpected 4'],
    ['(1+1)d6', 'unexpected 6'],
    ['2x3', 'unexpected 2'],
    ['2×3', 'unexpected 2'],
    ['6÷2', 'unexpected 2'],
    ['7%2', 'unexpected 2'],
    ['2^3', 'unexpected 2'],
    ['1d(6)', 'unexpected 3'],
    ['1d6d6', 'unexpected 4'],
    ['1.5', 'unexpected 2'],
    ['1d6+-2', 'unexpected 5'],
    ['--2', 'unexpected 2'],
    ['max(1, 2)', 'unexpected 1'],
    ['{1d6}', 'unexpected 1'],
    ['1d6 # attack', 'unexpected 5'],
    ['1d6[fire]', 'unexpected 4'],
    ['strength+1', 'unexpected 1'],
    ['1000000001', 'tooLarge'],
    ['1d1000000001', 'tooLarge'],
    ['10001d6', 'tooManyDice'],
    ['1+'.repeat(600), 'tooLong'],
  ];
  for (const [formula, code] of cases) assert.equal(wrong(formula), code, JSON.stringify(formula));
});

test('the functions, the modifiers and the names of a program do not get in', () => {
  const more = engine.with({ functions: { add: { one: { args: { min: 0, max: 0 }, evaluate: () => 1 } } }, modifiers: { add: { top: { takes: 'nothing', apply: () => undefined } } }, resolve: () => 3 } as never);
  for (const formula of ['one()', '2d6top', 'strength']) assert.equal(more.tryRoll(formula).ok, false, formula);
  assert.equal(more.roll('1d1+1').total, 2);
});

test('a formula that another notation reads is suggested, and no error suggests this one', () => {
  const all = createEngine({ notation: [basic, rpgdiceroller, obsidiandiceroller] });
  const more = all.tryRoll('4d6kh3');
  assert.ok(!more.ok && more.notation === 'basic' && more.otherNotation === 'obsidiandiceroller');
  // RPG Dice Roller has no `D`, and this notation has.
  const upper = createEngine({ notation: [rpgdiceroller, basic] }).tryRoll('2D6');
  assert.ok(!upper.ok && upper.otherNotation === undefined);
  assert.equal(createEngine({ notation: ['auto', rpgdiceroller, basic] }).roll('1d6+2').notation, 'rpgdiceroller');
});

test('what it reads gives the same roll as in the two other notations of the package', () => {
  const all = createEngine({ notation: [basic, rpgdiceroller, obsidiandiceroller] });
  const same = (formula: string, notations: readonly string[]): void => {
    for (let seed = 0; seed < 20; seed++) {
      const [own, ...others] = ['basic', ...notations].map((notation) => all.roll(formula, { notation, random: random.seeded(seed) }));
      for (const other of others) assert.deepEqual([other.total, other.breakdown, other.draws], [own.total, own.breakdown, own.draws], `${formula} ${other.notation} ${seed}`);
    }
  };
  for (const formula of ['1d6+2', 'd20', '1d8 + 2d6 - 1', '-1d4+10', '10-3-2', '3d10-1d4+7', '(1d6+2)*2', '1d6/2', '10/3', '((1d6+1)*2-3)/4 + 1d4', '-2*3', '-(1d6-3)*2']) same(formula, ['rpgdiceroller', 'obsidiandiceroller']);
  // What the page says that RPG Dice Roller refuses.
  for (const formula of ['2D6', '+1d6', '2*(+3)', '- 1d6', '2*(- 3)', '0d6', '02d6', '1d06']) {
    same(formula, ['obsidiandiceroller']);
    assert.equal(all.tryRoll(formula, { notation: 'rpgdiceroller' }).ok, false, formula);
  }
});

test('the average, and a highlight where one die is enough', () => {
  assert.equal(engine.rollTotal('2d6+3', { average: true }), 10);
  assert.equal(rolled('1d20+5', faces(20, 20)).highlight, 'max');
  assert.equal(rolled('2d6', faces(6, 1, 4)).highlight, 'min');
  assert.equal(rolled('2d6', faces(6, 1, 6)).highlight, 'mixed');
  assert.equal(rolled('5').highlight, null);
});

test('a roll can be edited: each part is read again, with its sign', () => {
  const parts = engine.edit(rolled('1d20 - 1d4 + 2', faces(20, 11), faces(4, 3)));
  assert.deepEqual(parts.map(({ op, text }) => `${op}${text}`), ['+1d20', '-1d4', '+2']);
  const again = engine.roll([parts[0], parts[1], { op: '+', text: '5' }], { random: script() });
  assert.equal(again.total, 13);
  const product = engine.edit(rolled('(1d6+2)*2 - 1d4/2', faces(6, 3), faces(4, 2)));
  assert.deepEqual(product.map(({ op, text }) => `${op}${text}`), ['+(1d6+2)*2', '-1d4/2']);
  assert.equal(engine.roll(product, { random: script() }).total, 9);
});

test('any text gives a result or a failure, and never an exception; what the grammar has always reads', () => {
  const next = random.seeded(78);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next.next() * list.length)];
  const pieces = ['1', '20', '0', 'd', 'D', 'd6', '2d8', '+', '-', ' ', '\t', '*', '/', '(', ')', '(1d6+2)', 'kh1', '.', '%', 'F', '🎲', '−', '\n'];
  // The grammar of the page in another way: every number or die is a V, and a sum in parentheses is a V too, from the inside out.
  const reads = (formula: string): boolean => {
    let left = formula.replace(/\d*d0*[1-9]\d*|\d+/gi, 'V');
    for (let before = ''; before !== left; ) {
      before = left;
      left = left.replace(/\(\s*([+-]\s*)?V(\s*[-+*/]\s*V)*\s*\)/, 'V');
    }
    return /^\s*([+-]\s*)?V(\s*[-+*/]\s*V)*\s*$/.test(left);
  };
  let read = 0;
  for (let i = 0; i < 5000; i++) {
    const formula = Array.from({ length: 1 + Math.floor(next.next() * 7) }, () => pick(pieces)).join('');
    const { ok } = engine.check(formula);
    assert.equal(ok, reads(formula), JSON.stringify(formula));
    const result = engine.tryRoll(formula, { random: () => 0.5 });
    // What reads also rolls, but for a division by zero.
    assert.equal(result.ok || result.error.code === 'divZero', ok, JSON.stringify(formula));
    if (ok) read++;
  }
  assert.ok(read > 300, `only ${read} formulas were right`);
});

test('a chain as long as the limit lets it reads with no deep stack', () => {
  assert.equal(engine.roll(`1${'+1'.repeat(499)}`).total, 500);
  const long = engine.with({ limits: { length: 10_000 } });
  assert.equal(long.roll(`1${'-1'.repeat(4999)}`).total, -4998);
  assert.equal(long.roll(`1${'*1'.repeat(4999)}`).total, 1);
});
