import assert from 'node:assert/strict';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { INFINITE, parseFormula as parseTree } from '../src/diceroller/parser.ts';
import type { Node, Target } from '../src/ast.ts';
import { roll } from '../src/index.ts';

const parseFormula = (formula: string): Node => parseTree(formula).node;
/** Like `parseFormula`, but gives the reason instead of throwing. */
const tryParse = (formula: string): { node: Node } | { error: string } => {
  try {
    return { node: parseFormula(formula) };
  } catch (e) {
    if (e instanceof DiceError) return { error: e.message };
    throw e;
  }
};

/** A condition as the old tree showed it: a `never` is a `-=`, which only a condition inside `!` and `r` can carry. */
const condition = (target: Target): string => `${target.op === 'never' ? 'neg' : target.op}${shape(target.value)}`;

/** A compact text form of the tree, to compare shapes without spans. */
function shape(node: Node): string {
  switch (node.type) {
    case 'number':
      return String(node.value);
    case 'name':
      return `$${node.name}`;
    case 'paren':
      return `(${shape(node.expr)})`;
    case 'negate':
      return `neg(${shape(node.expr)})`;
    case 'binary':
      return `[${shape(node.left)} ${node.op === '**' ? '^' : node.op} ${shape(node.right)}]`;
    case 'dice': {
      const d = node.faces;
      const die =
        d.kind === 'range'
          ? d.min === -1 && d.max === 1 && !node.critical.faces
            ? 'dF'
            : d.min === 1
              ? `d${d.max}`
              : `d[${d.min}..${d.max}]`
          : d.kind === 'list'
            ? `d{${d.values.join(',')}}`
            : d.kind === 'digits'
              ? `d${d.digits.join('')}%`
              : 'dS';
      let conds = '';
      const mods = node.steps
        .map((step) => {
          switch (step.type) {
            case 'keep':
              return `k${step.which[0]}${step.count}`;
            case 'drop':
              return `d${step.which[0]}${step.count}`;
            case 'explode':
              return `${step.merge ? '!!' : '!'}${step.times}${step.targets.map(condition).join('')}`;
            case 'reroll':
              return `r${step.times}${step.targets.map(condition).join('')}`;
            case 'sort':
              return `s${step.order}`;
            case 'unique':
              return 'u';
            case 'count':
              conds = [...step.hits, ...step.misses].map((target) => (step.misses.includes(target) ? `neg${shape(target.value)}` : condition(target))).join('');
              return '';
            default:
              return '';
          }
        })
        .filter((text) => text !== '')
        .join(' ');
      return `${node.count ? shape(node.count) : ''}${die}${mods ? ` ${mods}` : ''}${conds ? ` ?${conds}` : ''}`;
    }
    default:
      throw new Error(`The Dice Roller notation does not write a ${node.type}.`);
  }
}

const p = (formula: string) => shape(parseFormula(formula));
const err = (formula: string) => {
  const r = tryParse(formula);
  assert.ok('error' in r, `expected "${formula}" to fail`);
  return r.error;
};

test('numbers and arithmetic with precedence', () => {
  assert.equal(p('7'), '7');
  assert.equal(p('2.5'), '2.5');
  assert.equal(p('.5'), '0.5');
  assert.equal(p('1+2*3'), '[1 + [2 * 3]]');
  assert.equal(p('(1+2)*3'), '[([1 + 2]) * 3]');
  assert.equal(p('8/4/2'), '[[8 / 4] / 2]');
  assert.equal(p('10-3-2'), '[[10 - 3] - 2]');
  assert.equal(p('2^3^2'), '[2 ^ [3 ^ 2]]');
  assert.equal(p('2*3^2'), '[2 * [3 ^ 2]]');
});

test('unary signs, including runs Dice Roller collapses', () => {
  assert.equal(p('-3'), 'neg(3)');
  assert.equal(p('+3'), '3');
  assert.equal(p('1--2'), '[1 - neg(2)]');
  assert.equal(p('1+-2'), '[1 + neg(2)]');
  assert.equal(p('1-+2'), '[1 - 2]');
  assert.equal(p('-2^2'), 'neg([2 ^ 2])');
  assert.equal(p('2^-1'), '[2 ^ neg(1)]');
  assert.equal(p('-1d6'), 'neg(1d6)');
});

test('spaces and braces are ignored, as in Dice Roller', () => {
  assert.equal(p(' 3 d 4 + 3 '), '[3d4 + 3]');
  assert.equal(p('{1d20}+5'), '[1d20 + 5]');
  assert.equal(p('1d12 + 1d10 + 5'), '[[1d12 + 1d10] + 5]');
  assert.equal(p('3 4'), '34');
});

test('standard dice, with count and faces omitted', () => {
  assert.equal(p('1d2'), '1d2');
  assert.equal(p('3D4'), '3d4');
  assert.equal(p('d20'), 'd20');
  assert.equal(p('D8'), 'd8');
  assert.equal(p('3d'), '3d100');
  assert.equal(p('d'), 'd100');
  assert.equal(p('2d+1'), '[2d100 + 1]');
  assert.equal(p('d+d'), '[d100 + d100]');
});

test('percentile, Fudge, stunt and custom-percent dice', () => {
  assert.equal(p('d%'), 'd100');
  assert.equal(p('4d%'), '4d100');
  assert.equal(p('4dF'), '4dF');
  assert.equal(p('dF'), 'dF');
  assert.equal(p('1dS'), '1dS');
  assert.equal(p('dS'), 'dS');
  assert.equal(p('1d66%'), '1d66%');
  assert.equal(p('2d7367%'), '2d7367%');
});

test('a Fudge die with a count is read before the modifiers that follow it', () => {
  assert.equal(p('4dFkh2'), '4dF kh2');
  assert.equal(p('4dFr'), '4dF r1');
  assert.equal(p('4dFdl1'), '4dF dl1');
  assert.equal(p('(1d4)dFkh1'), '(1d4)dF kh1');
  assert.equal(p('3d6>1dFu'), '3d6 u ?>1dF');
  // Without a count the letter still makes a name, and an unknown letter after the face is a modifier that does not exist.
  assert.equal(p('dFoo'), '$dFoo');
  assert.equal(err('4dFx'), 'Unknown modifier "x" at position 4.');
});

test('custom faces: ranges and lists', () => {
  assert.equal(p('1d[3,5]'), '1d[3..5]');
  assert.equal(p('1d[3, 5]'), '1d[3..5]');
  assert.equal(p('4d[7,8]'), '4d[7..8]');
  assert.equal(p('1d[5,3]'), '1d[3..5]');
  assert.equal(p('1d[3-5]'), '1d[3..5]');
  assert.equal(p('1d[-2,2]'), '1d[-2..2]');
  assert.equal(p('1d[1,3,5]'), '1d{1,3,5}');
  assert.equal(p('2d[0,0,1]'), '2d{0,0,1}');
});

test('a group can be the number of dice', () => {
  assert.equal(p('(1d4)d6'), '(1d4)d6');
  assert.equal(p('(2+1)d6+1'), '[([2 + 1])d6 + 1]');
});

test('keep and drop modifiers default to 1', () => {
  assert.equal(p('2d20k'), '2d20 kh1');
  assert.equal(p('2d20kh'), '2d20 kh1');
  assert.equal(p('4d20k2'), '4d20 kh2');
  assert.equal(p('4d20kh2'), '4d20 kh2');
  assert.equal(p('2d20kl'), '2d20 kl1');
  assert.equal(p('4d20kl2'), '4d20 kl2');
  assert.equal(p('4d6dl'), '4d6 dl1');
  assert.equal(p('4d6dl1'), '4d6 dl1');
  assert.equal(p('4d6dh2'), '4d6 dh2');
  assert.equal(p('d20k'), 'd20 kh1');
  assert.equal(p('4dkh2'), '4d100 kh2');
});

test('explode, explode-and-combine and reroll, with counts and "infinite"', () => {
  assert.equal(p('2d20!'), '2d20 !1');
  assert.equal(p('2d4!3'), '2d4 !3');
  assert.equal(p('1d1!i'), `1d1 !${INFINITE}`);
  assert.equal(p('2d20!!'), '2d20 !!1');
  assert.equal(p('2d4!!3'), '2d4 !!3');
  assert.equal(p('1d1!!i'), `1d1 !!${INFINITE}`);
  assert.equal(p('2d20r'), '2d20 r1');
  assert.equal(p('2d4r3'), '2d4 r3');
  assert.equal(p('1d2ri'), `1d2 r${INFINITE}`);
  assert.equal(p('1d6!500'), `1d6 !${INFINITE}`);
  assert.equal(p('1d6!0'), '1d6 !1');
});

test('sort and unique', () => {
  assert.equal(p('4d6s'), '4d6 sasc');
  assert.equal(p('4d6sa'), '4d6 sasc');
  assert.equal(p('4d6sd'), '4d6 sdesc');
  assert.equal(p('4d6u'), '4d6 u');
  assert.equal(p('4d6sdl'), '4d6 sasc dl1');
});

test('modifiers chain in the order written', () => {
  assert.equal(p('4d6r!kh3'), '4d6 r1 !1 kh3');
  assert.equal(p('4d6dl1+2'), '[4d6 dl1 + 2]');
  assert.equal(p('2d20kh+2d20kl'), '[2d20 kh1 + 2d20 kl1]');
});

test('dice conditions count successes', () => {
  assert.equal(p('5d10>7'), '5d10 ?>7');
  assert.equal(p('5d10>=7'), '5d10 ?>=7');
  assert.equal(p('5d10=>7'), '5d10 ?>=7');
  assert.equal(p('5d10<3'), '5d10 ?<3');
  assert.equal(p('5d10<=3'), '5d10 ?<=3');
  assert.equal(p('5d10=<3'), '5d10 ?<=3');
  assert.equal(p('5d10=10'), '5d10 ?=10');
  assert.equal(p('5d10=!1'), '5d10 ?!=1');
  assert.equal(p('5d10>7-=1'), '5d10 ?>7neg1');
  assert.equal(p('5d10>7=-1'), '5d10 ?>7neg1');
  assert.equal(p('5d10>1d6'), '5d10 ?>1d6');
  assert.equal(p('5d10>=8+1'), '[5d10 ?>=8 + 1]');
});

test('a rolled target may omit its faces or choose them, when it has a count', () => {
  assert.equal(p('3d6>1d'), '3d6 ?>1d100');
  assert.equal(p('3d6>2d'), '3d6 ?>2d100');
  assert.equal(p('3d6>1d[1,3]'), '3d6 ?>1d3');
  assert.equal(p('3d6>1d[2,5]'), '3d6 ?>1d[2..5]');
  assert.equal(p('3d6>2d%'), '3d6 ?>2d100');
  assert.equal(p('3d6>1dF'), '3d6 ?>1dF');
  assert.equal(p('1d6!>2d'), '1d6 !1>2d100');
  // `d` and then `l` or `h` is a drop after the condition, not a target die.
  assert.equal(p('4d6>3dl1'), '4d6 dl1 ?>3');
  assert.equal(p('4d6>3dh1'), '4d6 dh1 ?>3');
  // Without a count the faces must be written, and `dS` is never the faces of a target.
  assert.match(err('3d6>d'), /needs a number/);
  assert.match(err('5d6>(1d4)'), /needs a number/);
  assert.match(err('5d6>dex'), /needs a number/);
  assert.match(err('3d6>d[1,3]'), /needs a number/);
  assert.match(err('3d6>1dS'), /Unknown modifier "dS"/);
});

test('a repeated modifier replaces the earlier one, at its place', () => {
  assert.equal(p('1d6!3!1'), '1d6 !1');
  assert.equal(p('4d6r<2r>5'), '4d6 r1>5');
  assert.equal(p('4d6!>5!<2'), '4d6 !1<2');
  assert.equal(p('4d6rr'), '4d6 r1');
  assert.equal(p('4d6ss'), '4d6 sasc');
  assert.equal(p('4d6sasd'), '4d6 sdesc');
  assert.equal(p('4d6sds'), '4d6 sasc');
  assert.equal(p('1d6uu'), '1d6 u');
  // The first place is kept: the explosion stays before the reroll, and the new conditions are the only ones.
  assert.equal(p('1d6!2r1!>4'), '1d6 !1>4 r1');
  assert.equal(p('1d6!!r!!3'), '1d6 !!3 r1');
  // `!` and `!!` are two kinds, and the keep and drop steps are never replaced.
  assert.equal(p('4d6!!!'), '4d6 !!1 !1');
  assert.equal(p('4d6!!2!3'), '4d6 !!2 !3');
  assert.equal(p('4d6kh3kh2'), '4d6 kh3 kh2');
  assert.equal(p('4d6dl1dl1'), '4d6 dl1 dl1');
  // What was written in the modifier that is replaced is still read, and its errors are still reported.
  assert.match(err('1d6!99999999999999999999!'), /too large/);
  assert.match(err('1d6!>99999999999999999999!'), /too large/);
  assert.match(err('1d6r>x r1'), /needs a number/);
});

test('conditions after explode or reroll belong to it, and chain', () => {
  assert.equal(p('1d4!=3'), '1d4 !1=3');
  assert.equal(p('1d4!i=!3'), `1d4 !${INFINITE}!=3`);
  assert.equal(p('1d4r<3'), '1d4 r1<3');
  assert.equal(p('1d4r<2>3'), '1d4 r1<2>3');
  // After a keep, conditions go back to the die.
  assert.equal(p('6d6!kh3>4'), '6d6 !1 kh3 ?>4');
});

test('a parenthesis with one dice term takes the modifiers after it', () => {
  assert.equal(p('(4d6)kh3'), '4d6 kh3');
  assert.equal(p('( 4d6 )kh3'), '4d6 kh3');
  assert.equal(p('(2d20)kl1+3'), '[2d20 kl1 + 3]');
  assert.equal(p('(4d6)dl1'), '4d6 dl1');
  assert.equal(p('(4d6)dh1'), '4d6 dh1');
  assert.equal(p('(4d6)!>5'), '4d6 !1>5');
  assert.equal(p('(4d6)r<2kh3>4'), '4d6 r1<2 kh3 ?>4');
  assert.equal(p('(4dF)kh2'), '4dF kh2');
  assert.equal(p('(d20)kh1'), 'd20 kh1');
  // The term runs from the parenthesis to the last modifier.
  const tree = parseTree('1+(4d6)kh3');
  assert.ok(tree.node.type === 'binary' && tree.node.right.start === 2 && tree.node.right.end === 10);
  // Anything else in the parenthesis, or a condition right after it, is not that.
  for (const formula of ['(4d6+1)kh3', '((4d6))kh3', '(+4d6)kh3', '(2d6)>3', '(2d6)=3', '(2d6)x', '(dex)kh3', '(1+2)kh3']) {
    assert.match(err(formula), /Unexpected "[!k>=x]"/, formula);
  }
  assert.match(err('(4d6)kh3x'), /Unknown modifier "x"/);
  assert.match(err('(1d66%)kh3'), /regular dice/);
  // A calculated count stays a count, and arithmetic stays arithmetic.
  assert.equal(p('(1d4)d6'), '(1d4)d6');
  assert.equal(p('(2d6)d6kh1'), '(2d6)d6 kh1');
  assert.equal(p('(1d4+1)d6'), '([1d4 + 1])d6');
  assert.equal(p('(4d6)+2'), '[(4d6) + 2]');
  assert.equal(p('(4d6)*2'), '[(4d6) * 2]');
  assert.equal(p('(4d6)'), '(4d6)');
});

test('a lone F is one Fudge die, and a name that starts with F is still a name', () => {
  assert.equal(p('F'), 'dF');
  assert.equal(p('F+2'), '[dF + 2]');
  assert.equal(p('2*F'), '[2 * dF]');
  assert.equal(p('F!'), 'dF !1');
  assert.equal(p('(F)'), '(dF)');
  for (const name of ['Foo', 'F1', 'F_x', 'fogo', 'Fd6', 'Fa']) assert.equal(p(name), `$${name}`);
  assert.equal(p('dF'), 'dF');
  assert.equal(p('dFoo'), '$dFoo');
  assert.equal(p('4dF'), '4dF');
  assert.equal(p('F+Foo'), '[dF + $Foo]');
});

test('names: saved formulas and numbers, not dice', () => {
  assert.equal(p('str'), '$str');
  assert.equal(p('1d20+dex'), '[1d20 + $dex]');
  assert.equal(p('dex'), '$dex');
  assert.equal(p('dFoo'), '$dFoo');
  assert.equal(p('d20+bonus_2'), '[d20 + $bonus_2]');
  assert.equal(p('1d6*field2 + field'), '[[1d6 * $field2] + $field]');
});

test('the README examples of Dice Roller all parse', () => {
  for (const f of [
    '1d2',
    '3d4 + 3',
    '1d12 + 1d10 + 5',
    '3d4+3d4-(3d4 * 1d4) - 2^1d7',
    '1d[3,5]',
    '4d[7, 8]',
    '1d[20, 20]',
    '2d%',
    '2d20k',
    '4d20kh2',
    '2d20dh',
    '2d20!',
    '1d1!!i',
    '2d4r3',
    '1d66%',
    '1d4!=3',
    '1d4r<2>3',
    '2d6+3',
  ]) {
    assert.ok('node' in tryParse(f), f);
  }
});

test('spans point into the formula as written', () => {
  const node = parseFormula('2d6 + 1d4kh1');
  assert.equal(node.type, 'binary');
  if (node.type !== 'binary') return;
  assert.deepEqual([node.left.start, node.left.end], [0, 3]);
  assert.deepEqual([node.right.start, node.right.end], [6, 12]);
  const spaced = parseFormula('3 d 4');
  assert.deepEqual([spaced.start, spaced.end], [0, 5]);
});

test('readable errors', () => {
  assert.match(err(''), /empty/);
  assert.match(err('   '), /empty/);
  assert.match(err('1+'), /ends too early/);
  assert.match(err('(1+2'), /Missing "\)"/);
  assert.match(err('1+2)'), /Unmatched/);
  assert.match(err(')'), /Unmatched/);
  assert.match(err('1d0'), /at least one face/);
  assert.match(err('1d[3]'), /should look like/);
  assert.match(err('1d[a,b]'), /should look like/);
  assert.match(err('1d[3,5'), /Missing "\]"/);
  assert.match(err('2.5d6'), /whole number/);
  assert.match(err('2dS'), /one at a time/);
  assert.match(err('1d66%kh'), /regular dice/);
  assert.match(err('1dS!'), /regular dice/);
  assert.match(err('1d66%>3'), /regular dice/);
  assert.match(err('1d6x'), /Unknown modifier "x"/);
  assert.match(err('1d6>'), /needs a number/);
  assert.match(err('2 $ 3'), /Unexpected "\$" at position 3/);
  assert.match(err('99999999999d6'), /too large/);
  assert.match(err('1d99999999999'), /too large/);
  assert.match(err('1d[1,99999999999]'), /too large/);
});

test('the fixed Dice Roller messages are typed, and say their English text; the program that calls translates them', () => {
  const cases: [string, string, string][] = [
    ['1d0', 'noFaces', 'A die needs at least one face.'],
    ['1d[1,99999999999]', 'faceTooLarge', 'A face is too large.'],
  ];
  for (const [formula, code, text] of cases) {
    assert.throws(
      () => parseFormula(formula),
      (e) => e instanceof DiceError && e.detail.code === code && e.detail.text === text && e.message === text,
      formula,
    );
  }
});

test('a condition keeps the text it was written with, spaces inside included', () => {
  const texts = (formula: string) => {
    const node = parseFormula(formula);
    assert.ok(node.type === 'dice');
    const text = (target: Target) => formula.slice(target.start, target.end);
    const counted = node.steps.flatMap((step) => (step.type === 'count' ? [...step.hits, ...step.misses].map(text) : []));
    const owned = node.steps.flatMap((step) => (step.type === 'explode' || step.type === 'reroll' ? [step.targets.map(text)] : []));
    return [counted, owned];
  };
  assert.deepEqual(texts('3d6>=4'), [['>=4'], []]);
  assert.deepEqual(texts('3d6 >= 4  !  > 1d6'), [['>= 4'], [['> 1d6']]]);
  assert.deepEqual(texts('3d6 -= 2 r =! 3'), [['-= 2'], [['=! 3']]]);
});

test('an i is "infinitely" also before another modifier, and nothing else after it', () => {
  assert.equal(p('4d6rikh3'), `4d6 r${INFINITE} kh3`);
  assert.equal(p('4d6!idl1'), `4d6 !${INFINITE} dl1`);
  for (const formula of ['4d6!!ir', '4d6ris', '4d6riu', '4d6rir', '4d6ridh1']) assert.ok('node' in tryParse(formula), formula);
  for (const formula of ['4d6rix', '4d6ri3', '4d6rid6']) assert.ok('error' in tryParse(formula), formula);
});

test('a parenthesis around a dice term with modifiers takes the modifiers after it, as one list', () => {
  assert.equal(p('(4d6!)kh3'), '4d6 !1 kh3');
  assert.equal(p('(4d6r)kh3'), '4d6 r1 kh3');
  assert.equal(p('(4d6!>5)kh3'), '4d6 !1>5 kh3');
  assert.equal(p('(4d6kh3)!'), '4d6 !1 kh3');
  assert.equal(p('(4d6kh3)kh2'), '4d6 kh3 kh2');
  assert.equal(p('(4d6dl1)dl1'), '4d6 dl1 dl1');
  // The modifiers outside follow the rule of a repeat: the last replaces the earlier one in its place.
  assert.equal(p('(4d6!)!'), '4d6 !1');
  assert.equal(p('(4d6!3)!'), '4d6 !1');
  assert.equal(p('(4d6!)!!'), '4d6 !1 !!1');
  assert.equal(p('(4d6!)r<2kh3>4'), '4d6 !1 r1<2 kh3 ?>4');
  // A condition of the term inside is still not allowed, nor one right after the parenthesis.
  for (const formula of ['(4d6>3)kh2', '(4d6!)>3', '(4d6kh3>2)kh2']) {
    assert.match(err(formula), /Unexpected "[>k]"/, formula);
  }
  assert.match(err('(4d6!)x'), /Unexpected "x"/);
  assert.match(err('(1d66%!)kh3'), /regular dice/);
  // The term runs from the parenthesis to the last modifier.
  const tree = parseTree('1+(4d6!)kh3');
  assert.ok(tree.node.type === 'binary' && tree.node.right.start === 2 && tree.node.right.end === 11);
  const last = parseTree('(4d6!)!').node;
  assert.deepEqual([last.start, last.end], [0, 7]);
});

test('a parenthesis around a dice term with modifiers rolls as the term written without it', () => {
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pairs = [
    ['(4d6!)kh3', '4d6!kh3'],
    ['(4d6r)kh3', '4d6rkh3'],
    ['(4d6!>5)dl1', '4d6!>5dl1'],
    ['(4d6kh3)!', '4d6kh3!'],
    ['(6d6!<2)!', '6d6!<2!'],
    ['(4d6r<2)kh3+1', '4d6r<2kh3+1'],
  ];
  for (const [wrapped, plain] of pairs) {
    for (let seed = 1; seed <= 300; seed++) {
      const a = roll(wrapped, { notation: 'diceroller', random: seeded(seed) });
      const b = roll(plain, { notation: 'diceroller', random: seeded(seed) });
      assert.deepEqual([a.value, a.breakdown, a.highlight], [b.value, b.breakdown, b.highlight], `${wrapped} against ${plain}, seed ${seed}`);
    }
  }
});
