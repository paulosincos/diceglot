/**
 * How the Dice Roller notation reads a formula: the tree, the places of its nodes, and the errors. The number in each name
 * is the rule of `specs/engines.md` that the test is about. What the trees are worth is in `roll.test.ts`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { DiceNode, FormulaNode, Step, Target } from '../src/ast.ts';
import { readContext } from '../src/context.ts';
import { INFINITE, obsidiandiceroller, parseFormula as readRaw } from '../src/diceroller/parser.ts';
import type { DicerollerDefaults } from '../src/diceroller/parser.ts';
import { DiceError } from '../src/errors.ts';
import { DEFAULT_LIMITS } from '../src/limits.ts';
import { english } from './helpers.ts';
import { parseFormula, read } from './read.ts';

const tree = (formula: string, defaults?: DicerollerDefaults): FormulaNode => parseFormula(formula, defaults).node;

/** A tree as a short text, with parentheses around each calculation: `1+2*3` is `(1 + (2 * 3))`. */
function shape(node: FormulaNode): string {
  switch (node.type) {
    case 'number':
      return String(node.value);
    case 'name':
      return node.name;
    case 'paren':
      return `<${shape(node.expr)}>`;
    case 'sign':
      return `${node.sign}{${shape(node.expr)}}`;
    case 'binary':
      return `(${shape(node.left)} ${node.op} ${shape(node.right)})`;
    case 'dice':
      return `${node.count ? shape(node.count) : ''}d${facesText(node)}`;
    default:
      throw new Error(`The notation has no ${node.type}.`);
  }
}

function facesText({ faces }: DiceNode): string {
  if (faces.type === 'range') return `${faces.min}..${faces.max}`;
  if (faces.type === 'list') return `[${faces.values.join(' ')}]`;
  return faces.type === 'digits' ? `digits ${faces.digits.join(' ')}` : faces.type;
}

function dice(formula: string, defaults?: DicerollerDefaults): DiceNode {
  const node = tree(formula, defaults);
  assert.equal(node.type, 'dice', formula);
  return node as DiceNode;
}

const targetText = ({ op, value }: Target): string => `${op}${shape(value)}`;

function stepText(step: Step): string {
  const after = (targets: readonly Target[]): string => targets.map((target) => ` ${targetText(target)}`).join('');
  switch (step.type) {
    case 'explode':
      return `${step.merge ? 'merge' : 'explode'} ${step.times}${after(step.targets)}`;
    case 'reroll':
      return `reroll ${step.times}${after(step.targets)}`;
    case 'keep':
    case 'drop':
      return `${step.type} ${step.which} ${step.count}`;
    case 'sort':
      return `sort ${step.order}`;
    case 'count':
      return `count${after(step.successes)}${step.failures.length > 0 ? ` less${after(step.failures)}` : ''}`;
    default:
      return step.type;
  }
}

/** The steps of a term, in the order they act. */
const steps = (formula: string): string[] => dice(formula).steps.map(stepText);

/** The code of the error of a formula, and its values. */
function refused(formula: string): [code: string, vars: object] {
  try {
    parseFormula(formula);
  } catch (e) {
    assert.ok(e instanceof DiceError, formula);
    return [e.detail.code, e.detail.vars];
  }
  return assert.fail(`${JSON.stringify(formula)} was read`);
}

const code = (formula: string): string => refused(formula)[0];

/** The part of the formula that a node covers. */
const written = (formula: string, { start, end }: { start: number; end: number }): string => formula.slice(start, end);

// Rule 1: what does not count, and the places

test('dice roller 1: spaces, tabs, line ends and braces do not count, even inside a number or a name', () => {
  for (const formula of ['12d8-de', ' 1 2 d 8 - d e ', '{12d8}-{de}', '1\t2d\n8-d{}e']) assert.equal(shape(tree(formula)), '(12d1..8 - de)', JSON.stringify(formula));
});

test('dice roller 1: a node goes from its first character to just past its last one, in the text as it was written', () => {
  const formula = '  { 3 d 8 k h 2 } *  (  a b + 7 ) ';
  const node = tree(formula);
  assert.ok(node.type === 'binary' && node.right.type === 'paren' && node.right.expr.type === 'binary');
  assert.equal(written(formula, node), '3 d 8 k h 2 } *  (  a b + 7 )');
  assert.equal(written(formula, node.left), '3 d 8 k h 2');
  assert.equal(written(formula, node.right), '(  a b + 7 )');
  assert.equal(written(formula, node.right.expr.left), 'a b');
  assert.equal(written(formula, node.right.expr.right), '7');
});

test('dice roller 1: the count, the conditions and their values have the places where they are written', () => {
  const formula = ' 6 d10 ! > 1 d4 = 9';
  const node = dice(formula);
  const [explode] = node.steps;
  assert.ok(node.count && explode.type === 'explode');
  assert.equal(written(formula, node.count), '6');
  assert.deepEqual(explode.targets.map((target) => written(formula, target)), ['> 1 d4', '= 9']);
  assert.deepEqual(explode.targets.map((target) => written(formula, target.value)), ['1 d4', '9']);
});

test('dice roller 1: the position of an error counts the spaces and the braces', () => {
  assert.deepEqual(refused(' { 2 } $'), ['unexpected', { char: '$', pos: 8 }]);
  assert.deepEqual(refused('3 d 8 { w o }'), ['unknownModifier', { name: 'wo', pos: 9 }]);
});

test('dice roller 1: there is no free text, and what is not a character of the notation is shown whole', () => {
  assert.deepEqual(refused('2d8 # fire'), ['unexpected', { char: '#', pos: 5 }]);
  assert.deepEqual(refused('9 \u{1F3B2}'), ['unexpected', { char: '\u{1F3B2}', pos: 3 }]);
  assert.equal(code('2d8 fire'), 'unknownModifier');
  // The reading does not say where it ends: it is always the end of the text.
  assert.equal(readRaw('2d8  ', readContext()).end, undefined);
});

test('dice roller 1: a formula with nothing that counts is empty', () => {
  for (const formula of ['', ' \t', '{}', '{ { } }']) assert.equal(code(formula), 'empty', JSON.stringify(formula));
});

// Rule 2: the operators

test('dice roller 2: the operators of the same strength go from the left', () => {
  assert.equal(shape(tree('9-4+2-a')), '(((9 - 4) + 2) - a)');
  assert.equal(shape(tree('8/4*2/5')), '(((8 / 4) * 2) / 5)');
});

test('dice roller 2: * and / are stronger than + and -', () => {
  assert.equal(shape(tree('1-2*3+8/4')), '((1 - (2 * 3)) + (8 / 4))');
});

test('dice roller 2: ^ is the strongest, and goes from the right', () => {
  assert.equal(shape(tree('5*4^3^2-1')), '((5 * (4 ** (3 ** 2))) - 1)');
});

test('dice roller 2: a sign is weaker than ^ and stronger than *', () => {
  assert.equal(shape(tree('-3^2')), '-{(3 ** 2)}');
  assert.equal(shape(tree('-3*2')), '(-{3} * 2)');
  assert.equal(shape(tree('4--+3')), '(4 - -{3})');
});

test('dice roller 2: a ^ can have a sign after it, which takes the next ^ too', () => {
  assert.equal(shape(tree('2^-3^4*5')), '((2 ** -{(3 ** 4)}) * 5)');
});

test('dice roller 2: parentheses go before everything, and are in the tree', () => {
  assert.equal(shape(tree('(7-(2+1))*a')), '(<(7 - <(2 + 1)>)> * a)');
  assert.equal(shape(tree('-(3)^2')), '-{(<3> ** 2)}');
});

test('dice roller 2: a number can have decimals, with or without a digit before the point', () => {
  assert.equal(shape(tree('2.25+.5')), '(2.25 + 0.5)');
  assert.deepEqual(refused('4.'), ['unexpected', { char: '.', pos: 2 }]);
  assert.deepEqual(refused('.'), ['unexpected', { char: '.', pos: 1 }]);
});

test('dice roller 2: a formula that stops where a value is needed ends too early', () => {
  for (const formula of ['5*', '-', '3^', '(', '2d8+(4-', '7/ {}']) assert.equal(code(formula), 'endsEarly', formula);
});

test('dice roller 2: an operator that is not one, or that is in the place of a value, is unexpected', () => {
  assert.deepEqual(refused('6*/2'), ['unexpected', { char: '/', pos: 3 }]);
  assert.deepEqual(refused('6 % 4'), ['unexpected', { char: '%', pos: 3 }]);
  assert.deepEqual(refused('^2'), ['unexpected', { char: '^', pos: 1 }]);
});

test('dice roller 2: a value right after another one is unexpected', () => {
  assert.deepEqual(refused('4(5)'), ['unexpected', { char: '(', pos: 2 }]);
  assert.deepEqual(refused('(5)4'), ['unexpected', { char: '4', pos: 4 }]);
  assert.deepEqual(refused('max(4)'), ['unexpected', { char: '(', pos: 4 }]);
});

test('dice roller 2: a parenthesis that is not closed, or that was not opened', () => {
  for (const formula of ['(8', '2*(3+(4)', '(8 ? 1)', '(2d8+7(4))']) assert.equal(code(formula), 'missingClose', formula);
  for (const formula of ['8)', '(8))', ')', '()', '3+(2*)']) assert.equal(code(formula), 'unmatchedClose', formula);
});

test('dice roller 2: a name has letters without accents, digits and _, and starts with no digit', () => {
  for (const name of ['str', '_x', 'Level_12', 'F2', 'Fog', 'e']) assert.deepEqual(tree(`${name} `), { type: 'name', name, start: 0, end: name.length });
  assert.deepEqual(refused('for\u00e7a'), ['unexpected', { char: '\u00e7', pos: 4 }]);
});

// Rule 3: parentheses beside dice

test('dice roller 3: parentheses before a d are the number of dice', () => {
  const formula = '(2*b)d10';
  const node = dice(formula);
  assert.equal(shape(node), '<(2 * b)>d1..10');
  assert.deepEqual([node.start, node.end], [0, 8]);
  assert.ok(node.count && written(formula, node.count) === '(2*b)');
  assert.equal(shape(tree('(1d3)dF')), '<1d1..3>d-1..1');
});

test('dice roller 3: modifiers after the parentheses of a lone die go to the die, after the ones it has', () => {
  assert.deepEqual(steps('(5d8dl)kh2'), ['drop low 1', 'keep high 2']);
  assert.deepEqual(steps('(5d8!)r<3u'), ['explode 1', 'reroll 1 <3', 'unique']);
  const formula = ' ( 5d8 ) k2 +1';
  const node = tree(formula);
  assert.ok(node.type === 'binary' && node.left.type === 'dice');
  assert.equal(written(formula, node.left), '( 5d8 ) k2');
});

test('dice roller 3: a repeated modifier after the parentheses replaces the one inside', () => {
  assert.deepEqual(steps('(5d8!2s)!=7'), ['explode 1 =7', 'sort asc']);
});

test('dice roller 3: modifiers can go after parentheses that already had some', () => {
  assert.deepEqual(steps('((6d8)dh1)dl2'), ['drop high 1', 'drop low 2']);
});

test('dice roller 3: dl and dh after a lone die in parentheses are modifiers, and any other d is a die', () => {
  assert.deepEqual(steps('(5d8)dh2'), ['drop high 2']);
  assert.equal(shape(tree('(5d8)d4')), '<5d1..8>d1..4');
  assert.equal(shape(tree('(5d8)d')), '<5d1..8>d1..100');
});

test('dice roller 3: parentheses with nothing after them stay in the tree', () => {
  assert.equal(shape(tree('(5d8)+(d4)')), '(<5d1..8> + <d1..4>)');
});

test('dice roller 3: a calculation, or a die with a condition, takes nothing after its parentheses', () => {
  assert.deepEqual(refused('(5d8+2)kh1'), ['unexpected', { char: 'k', pos: 8 }]);
  assert.deepEqual(refused('(5d8<4)kl1'), ['unexpected', { char: 'k', pos: 8 }]);
  assert.deepEqual(refused('(-5d8)!'), ['unexpected', { char: '!', pos: 7 }]);
  assert.deepEqual(refused('(5d8)<4'), ['unexpected', { char: '<', pos: 6 }]);
  assert.deepEqual(refused('(+5d8)kl1'), ['unexpected', { char: 'k', pos: 7 }]);
});

// Rule 4: the dice

test('dice roller 4: what a die leaves out is one die and 100 faces', () => {
  assert.equal(shape(tree('d12')), 'd1..12');
  assert.equal(shape(tree('7d')), '7d1..100');
  assert.equal(shape(tree('d+D')), '(d1..100 + d1..100)');
  assert.equal(shape(tree('2D%')), '2d1..100');
});

test('dice roller 4: a die has what the engine needs for its count: it is cut, and a negative one subtracts', () => {
  const { rounding, negativeCount, compares, draw, critical } = dice('(9/2)d8');
  assert.deepEqual({ rounding, negativeCount, compares, draw }, { rounding: 'truncate', negativeCount: 'subtract', compares: 'value', draw: { explode: null, rerolls: [] } });
  assert.deepEqual(critical, { extremes: true, successes: [], failures: [] });
});

test('dice roller 4: the Fate die is dF, or an F alone', () => {
  for (const [formula, expected] of [['3dF', '3d-1..1'], ['dF', 'd-1..1'], ['F', 'd-1..1'], ['F*2', '(d-1..1 * 2)']]) assert.equal(shape(tree(formula)), expected, formula);
  // It has no highlight, and a die that only has the same faces has one.
  assert.equal(dice('dF').critical.extremes, false);
  assert.equal(dice('F').critical.extremes, false);
  assert.equal(dice('d[-1-1]').critical.extremes, true);
});

test('dice roller 4: dS is rolled one at a time', () => {
  for (const formula of ['dS', '1dS']) assert.equal(dice(formula).faces.type, 'stunt', formula);
  assert.equal(dice('dS', { count: 4 }).count, null);
  for (const formula of ['3dS', '0dS', '(1)dS', '(a)dS']) assert.equal(code(formula), 'stuntOne', formula);
});

test('dice roller 4: a % after the faces makes a die for each digit', () => {
  assert.deepEqual(dice('d48%').faces, { type: 'digits', digits: [4, 8] });
  assert.deepEqual(dice('2d308%').faces, { type: 'digits', digits: [3, 0, 8] });
  // Zeros on the left are not dice.
  assert.deepEqual(dice('d008%').faces, { type: 'digits', digits: [8] });
  assert.deepEqual(dice('d00%').faces, { type: 'digits', digits: [0] });
});

test('dice roller 4: two faces between brackets are the ends, and more are the faces themselves', () => {
  for (const formula of ['d[2,9]', 'd[2-9]', 'd[9,2]', 'd[ 9 - 2 ]']) assert.deepEqual(dice(formula).faces, { type: 'range', min: 2, max: 9 }, formula);
  assert.deepEqual(dice('d[-7--4]').faces, { type: 'range', min: -7, max: -4 });
  assert.deepEqual(dice('d[-0,4]').faces, { type: 'range', min: 0, max: 4 });
  assert.deepEqual(dice('3d[8,2,-1,2]').faces, { type: 'list', values: [8, 2, -1, 2] });
});

test('dice roller 4: faces between brackets that are not a list or a range', () => {
  for (const inside of ['', '6', '2,', '2-', 'x,3', '1.5,3', '2-4-6', '2,4-6']) assert.deepEqual(refused(`d[${inside}]`), ['facesShape', { inside }]);
  assert.equal(code('d[2,9+1'), 'missingBracket');
});

test('dice roller 4: with no count, a d before a letter is a name', () => {
  for (const name of ['dwarf', 'dkh1', 'd_', 'dFx', 'dF2', 'dSx', 'dd6']) assert.equal(tree(name).type, 'name', name);
  assert.deepEqual(refused('4dwarf'), ['unknownModifier', { name: 'warf', pos: 3 }]);
});

test('dice roller 4: a die has at least one face, and a written count is a whole number', () => {
  for (const formula of ['d0', '4d0', '4d000']) assert.equal(code(formula), 'noFaces', formula);
  for (const formula of ['2.5d8', '.5d8']) assert.equal(code(formula), 'wholeDice', formula);
  assert.equal(shape(tree('2.0d8')), '2d1..8');
  // The `-` is not of the faces.
  assert.equal(shape(tree('2d-8')), '(2d1..100 - 8)');
});

// Rule 5: the modifiers

test('dice roller 5: explode, explode-and-combine and reroll, with counts and "infinite"', () => {
  assert.deepEqual(steps('4d8!'), ['explode 1']);
  assert.deepEqual(steps('4d8!!6'), ['merge 6']);
  assert.deepEqual(steps('4d8r2'), ['reroll 2']);
  // Safeguard S48 (docs/safeguards.md): 100 is the most, for `i` and for a number.
  assert.equal(INFINITE, 100);
  for (const times of ['i', '100', '101', '1000000000']) assert.deepEqual([steps(`4d8!${times}`), steps(`4d8!!${times}`), steps(`4d8r${times}`)], [['explode 100'], ['merge 100'], ['reroll 100']], times);
});

test('dice roller 5: k, kh, kl, dl and dh take one die when there is no number', () => {
  assert.deepEqual(['k', 'kh', 'kl', 'dl', 'dh'].map((name) => steps(`4d8${name}`)[0]), ['keep high 1', 'keep high 1', 'keep low 1', 'drop low 1', 'drop high 1']);
  assert.deepEqual(['k3', 'kh0', 'kl2', 'dl12', 'dh2'].map((name) => steps(`4d8${name}`)[0]), ['keep high 3', 'keep high 0', 'keep low 2', 'drop low 12', 'drop high 2']);
});

test('dice roller 5: among equal dice the first one stays, and a lone die does not go', () => {
  assert.deepEqual(dice('4d8kh2dl1').steps, [
    { type: 'keep', which: 'high', count: 2, ties: 'first', skipLone: true, among: 'kept' },
    { type: 'drop', which: 'low', count: 1, ties: 'last', skipLone: true, among: 'kept' },
  ]);
});

test('dice roller 5: s, sa and sd sort the dice themselves', () => {
  assert.deepEqual(dice('4d8s').steps, [{ type: 'sort', order: 'asc', sorts: 'dice' }]);
  assert.deepEqual([steps('4d8sa'), steps('4d8sd'), steps('4d8u')], [['sort asc'], ['sort desc'], ['unique']]);
});

test('dice roller 5: an s before dl or dh is not an sd', () => {
  assert.deepEqual(steps('4d8sdl2'), ['sort asc', 'drop low 2']);
  assert.deepEqual(steps('4d8sdh'), ['sort asc', 'drop high 1']);
  assert.deepEqual(steps('4d8sddh'), ['sort desc', 'drop high 1']);
});

test('dice roller 5: the modifiers go in any order, and keep and drop act after the others', () => {
  assert.deepEqual(steps('6d8dl1u!kh3sdr'), ['unique', 'explode 1', 'sort desc', 'reroll 1', 'drop low 1', 'keep high 3']);
});

test('dice roller 5: each keep and each drop counts', () => {
  assert.deepEqual(steps('8d8kh6kh4dl1dl1'), ['keep high 6', 'keep high 4', 'drop low 1', 'drop low 1']);
});

test('dice roller 5: any other modifier that is repeated replaces the first one, in its place', () => {
  assert.deepEqual(steps('4d8r<4ur3=2'), ['reroll 3 =2', 'unique']);
  assert.deepEqual(steps('4d8s!sd'), ['sort desc', 'explode 1']);
  assert.deepEqual(steps('4d8uu'), ['unique']);
});

test('dice roller 5: ! and !! are two kinds', () => {
  assert.deepEqual(steps('4d8!!2!3'), ['merge 2', 'explode 3']);
  assert.deepEqual(steps('4d8!!!'), ['merge 1', 'explode 1']);
});

test('dice roller 5: zero times is once, as in Dice Roller', () => {
  for (const [zero, once] of [['4d8!0', '4d8!'], ['4d8!!0>2', '4d8!!>2'], ['4d8r0', '4d8r'], ['4d8r3r0', '4d8r']]) assert.deepEqual(steps(zero), steps(once), zero);
});

test('dice roller 5: the i can be before another modifier, and not before anything else', () => {
  assert.deepEqual(steps('4d8ridl1!iu'), ['reroll 100', 'explode 100', 'unique', 'drop low 1']);
  assert.deepEqual(refused('4d8ri5'), ['unknownModifier', { name: 'i5', pos: 5 }]);
  assert.deepEqual(refused('4d8!iw'), ['unknownModifier', { name: 'iw', pos: 5 }]);
});

// Rule 7: the conditions

test('dice roller 7: every way to write a condition', () => {
  const ways: [string, string][] = [['=', '='], ['<', '<'], ['>', '>'], ['>=', '>='], ['=>', '>='], ['<=', '<='], ['=<', '<='], ['=!', '!=']];
  for (const [text, op] of ways) assert.deepEqual(steps(`4d8${text}5`), [`count ${op}5`], text);
});

test('dice roller 7: -= and =- take a success away', () => {
  assert.deepEqual(steps('4d8>5-=2'), ['count >5 less =2']);
  assert.deepEqual(steps('4d8=-2'), ['count less =2']);
  // A `-` alone is a calculation.
  assert.equal(shape(tree('4d8>5-2')), '(4d1..8 - 2)');
});

test('dice roller 7: after !, !! or r the conditions belong to it, and the negative one never matches', () => {
  assert.deepEqual(steps('4d8!>6=2'), ['explode 1 >6 =2']);
  assert.deepEqual(steps('4d8!!2=!3'), ['merge 2 !=3']);
  assert.deepEqual(steps('4d8ri-=3=-4'), ['reroll 100 never3 never4']);
});

test('dice roller 7: after any other modifier they count the dice, once and at the end', () => {
  assert.deepEqual(steps('4d8r<2kh2>5'), ['reroll 1 <2', 'keep high 2', 'count >5']);
  assert.deepEqual(steps('4d8>5sd=1k2-=3'), ['sort desc', 'keep high 2', 'count >5 =1 less =3']);
  const [count] = dice('4d8>5').steps;
  assert.ok(count.type === 'count');
  assert.deepEqual([count.rollTargets, count.counts, count.onBoth], ['perDie', 'dice', 'failure']);
});

test('dice roller 7: the value of a condition can be a simple die', () => {
  const ways: [string, string][] = [['d8', 'd1..8'], ['3d4', '3d1..4'], ['d%', 'd1..100'], ['dF', 'd-1..1'], ['2dF', '2d-1..1'], ['2d', '2d1..100'], ['1d[2,5]', '1d2..5'], ['1d20%', '1ddigits 2 0']];
  for (const [text, die] of ways) assert.deepEqual(steps(`4d8>${text}`), [`count >${die}`], text);
});

test('dice roller 7: a modifier after the value of a condition is of the dice that are counted', () => {
  assert.deepEqual(steps('4d8>1d6kl2'), ['keep low 2', 'count >1d1..6']);
  assert.deepEqual(steps('4d8>5dl1'), ['drop low 1', 'count >5']);
  assert.deepEqual(steps('4d8!>5dh1'), ['explode 1 >5', 'drop high 1']);
});

test('dice roller 7: a condition needs a whole number or a die with something that makes it one', () => {
  for (const [formula, condition] of [['4d8>', '>'], ['4d8=!str', '=!'], ['4d8r<=(3)', '<='], ['4d8>d', '>'], ['4d8<dFx', '<'], ['4d8=-.5', '=-'], ['4d8>-3', '>']]) {
    assert.deepEqual(refused(formula), ['conditionNumber', { condition }], formula);
  }
  assert.deepEqual(refused('4d8>2.5'), ['unexpected', { char: '.', pos: 6 }]);
  assert.equal(code('4d8>1d0'), 'noFaces');
});

test('dice roller 7: a number that is not dice takes no condition', () => {
  assert.deepEqual(refused('5>3'), ['unexpected', { char: '>', pos: 2 }]);
  assert.deepEqual(refused('str=3'), ['unexpected', { char: '=', pos: 4 }]);
});

// Rule 8: what cannot be there

test('dice roller 8: digit dice and stunt dice take no modifier', () => {
  for (const formula of ['d48%!', '2d48%kh1', 'd48%>4sd', 'd48%ri5', 'dS!!', '1dS!>4', '(d48%)k']) assert.equal(code(formula), 'modifiersRegular', formula);
});

test('dice roller 8: digit dice and stunt dice take no condition', () => {
  for (const formula of ['d48%>40', '3d48%-=11', 'dS<4', '1dS=1+2']) assert.equal(code(formula), 'conditionsRegular', formula);
});

test('dice roller 8: other letters or digits after a die are an unknown modifier, with their position', () => {
  assert.deepEqual(refused('3d8w'), ['unknownModifier', { name: 'w', pos: 4 }]);
  assert.deepEqual(refused('7+3d8!>4 top_2+1'), ['unknownModifier', { name: 'top_2', pos: 10 }]);
  assert.deepEqual(refused('3d8d5'), ['unknownModifier', { name: 'd5', pos: 4 }]);
  assert.deepEqual(refused('3d8KH2'), ['unknownModifier', { name: 'KH2', pos: 4 }]);
  assert.deepEqual(refused('3d48%5'), ['unknownModifier', { name: '5', pos: 6 }]);
  // The S of a stunt die ends there: this one is of 100 faces.
  assert.deepEqual(refused('1dSu'), ['unknownModifier', { name: 'Su', pos: 3 }]);
});

// Rule 9: the defaults

test('dice roller 9: the defaults are what a die leaves out, and nothing else', () => {
  const defaults = { count: 3, faces: 12 };
  assert.deepEqual(['d', 'd8', '2d', 'F', 'd%', '1d8', '(a)d'].map((formula) => shape(tree(formula, defaults))), ['3d1..12', '3d1..8', '2d1..12', '3d-1..1', '3d1..100', '1d1..8', '<a>d1..12']);
  const [count] = dice('4d8>d6=1d', defaults).steps;
  assert.equal(stepText(count), 'count >3d1..6 =1d1..12');
});

test('dice roller 9: a default count takes no place in the text', () => {
  const node = dice('  d8', { count: 2 });
  assert.deepEqual(node.count, { type: 'number', value: 2, start: 2, end: 2 });
  assert.deepEqual([node.start, node.end], [2, 4]);
});

test('dice roller 9: a default that is not a whole number from 1 to the largest one is the usual one (Safeguard S63)', () => {
  for (const bad of [0, -2, 1.5, NaN, Infinity, 1_000_000_001]) assert.equal(shape(readRaw('d', readContext(), { count: bad, faces: bad }).tree), 'd1..100', String(bad));
  assert.equal(shape(readRaw('d', readContext(), { count: 1_000_000_000, faces: 1 }).tree), '1000000000d1..1');
  assert.equal(shape(readRaw('d', readContext()).tree), 'd1..100');
});

// Rule 10: the safeguards

test('dice roller 10: the length is checked before anything else, spaces included (Safeguards S5 and S21)', () => {
  assert.deepEqual(refused(`${' '.repeat(1000)}$`), ['tooLong', { max: 1000 }]);
  assert.equal(shape(tree(`${' '.repeat(999)}7`)), '7');
  // The parser looks at it by itself too, and not only the engine.
  const context = readContext({ limits: { length: 4 } });
  assert.throws(() => readRaw('1+2+3', context), { message: english('tooLong', { max: 4 }) });
  assert.equal(readRaw('1+23', context).tree.type, 'binary');
});

test('dice roller 10: 99 parentheses, or signs, are read, and one more level is too deep (Safeguard S6)', () => {
  const nested = (n: number): string => `${'('.repeat(n)}4${')'.repeat(n)}`;
  assert.equal(tree(nested(99)).type, 'paren');
  assert.equal(code(nested(100)), 'tooDeep');
  assert.equal(tree(`${'-'.repeat(99)}4`).type, 'sign');
  assert.equal(code(`${'-'.repeat(50)}${nested(50)}`), 'tooDeep');
  assert.equal(tree(`${'-'.repeat(50)}${nested(49)}`).type, 'sign');
});

test('dice roller 10: a level that ended does not count, and a chain of operators is one level (Safeguard S6)', () => {
  const limits = { ...DEFAULT_LIMITS, depth: 3 };
  const within = (formula: string): string => shape(read(obsidiandiceroller, formula, undefined, undefined, limits).node);
  assert.equal(within('((1))+((2))-(-3)*--4'), '((<<1>> + <<2>>) - (<-{3}> * -{-{4}}))');
  assert.throws(() => within('((-1))'), { message: english('tooDeep') });
  assert.equal(tree(`${'2^'.repeat(499)}2`).type, 'binary');
});

test('dice roller 10: the largest number is 1 000 000 000, wherever it is written (Safeguard S7)', () => {
  for (const formula of ['1000000000', '1000000000d2', 'd1000000000', '4d8k1000000000', '4d8>1000000000', 'd[-1000000000,1000000000]']) assert.ok(tree(formula), formula);
  for (const formula of ['1000000001', '1000000001d2', 'd1000000001', 'd1000000001%', '4d8k1000000001', '4d8!1000000001', '4d8>1000000001']) assert.deepEqual(refused(formula), ['tooLarge', { number: '1000000001' }], formula);
  for (const formula of ['d[1,1000000001]', 'd[-1000000001-5]', 'd[1,2,1000000001]']) assert.equal(code(formula), 'faceTooLarge', formula);
});
