// Records what the library RPG Dice Roller gives, for `tests/parity-rpgdiceroller.test.ts`. The library is not a
// dependency of diceglot: install it in a folder outside the repository and give the path of its folder.
//
//   npm install --prefix ../rdr @dice-roller/rpg-dice-roller@5.5.4
//   node scripts/record-rpg-dice-roller.mjs ../rdr/node_modules/@dice-roller/rpg-dice-roller
//
// It writes `recorded.json` and `recorded-more.json` in `tests/fixtures/rpgdiceroller/`, and the same version gives the
// same files. The formulas are ours: the ones written below, and random ones. Each case has the seed of its random
// numbers, how many of them the library used, and its total, which the library rounds to two decimals.
//
// The first file has the numbers of `numbers`, whose first one is always low for the seeds it uses, so the first die of a
// formula never shows a high face (C7). The second has the ones of `mulberry32`, which go over the whole range (D109).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Give the folder of the library: node scripts/record-rpg-dice-roller.mjs <folder>');
const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
const { DiceRoll, NumberGenerator } = await import(pathToFileURL(resolve(folder, 'lib/esm/bundle.js')).href);

/** The random numbers of a seed (Park and Miller). The test has the same function. */
function numbers(seed) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** The random numbers of a seed for the second file (mulberry32). Its test has the same function. */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let next;
let used;
let source = numbers;
NumberGenerator.generator.integer = (min, max) => {
  used++;
  // As the generator of the library does: `1d(5/2)` has two faces.
  const first = Math.floor(min);
  return first + Math.floor(next() * (Math.floor(max) - first + 1));
};

function roll(formula, seed) {
  next = source(seed);
  used = 0;
  try {
    return { total: new DiceRoll(formula).total, used };
  } catch (error) {
    return { error: error.name };
  }
}

// Written by hand: each one is read, with three seeds.
const FORMS = `
2d6 | d6 | 999d6 | 1d1000000000 | (2+1)d6 | ( 2 + 1 )d6 | (2+1)d(2*3) | 1d(2+4) | (5/2)d6 | 1d(5/2) | (2**2)d6 | (2^2)d6 | (-1+3)d6 | (1.5+1.5)d6 | (7%4)d6 | (-7%5)d6
4d% | (1+1)d% | 4dF | (1+1)dF | dF | dF.1 | 6dF.1 | dF.2 | 4dFkh2 | d%%2 | 4d%kh2 | 1d6%4 | 1d6 % 4 | 4dF.1!>0 | 4dFr | 4dFu | 4dFmin0 | 4dF>0f<0
-2 | -2.5 | 1.50 | 01 | 5--2 | 5+-2 | 5 - -2 | 2*-3 | 2**-1 | 2^-2^2 | -2**2 | -2^2 | (-2)**2 | 2 ** 3 | 2^3^2 | 7%4*2 | 2-3-4 | 12/3/2 | -7%3 | 7%-3 | 10/4 | 1+2*3 | (1+2)*3
{4d6} | {4d6}kh1 | {4d6,2d6}kh1 | { 4d6 , 2d6 }kh1 | floor({4d6}kh1) | {4d6}kh1+2 | ({4d6}kh1) | {1,2} | {1}kh1 | {4d6}>12 | {4d6}>13f<13 | {4d6,1d6}>3f<2 | {4d6}s | {4d6,1d4}sd | {2d6}kh1dl1 | {4d6}kh1kh2
{4d6+2d8}kh1 | {4d6+2d8}dl2 | {4d6+2d8,3d10}kh1 | {4d6+2d8,3d10}dh1 | {2d6+1d6}>9 | {2d6,2d6,2d6}kh2kl2 | {2d6*2,1d20}kl1 | {3d6,3d6,3d6}=10 | {4d6kh3,2d10!}k1 | {1d20,1d20}<>7
floor(2.5) | floor( 2.5 ) | max(1,2) | min(1,2) | pow(2,3) | round(2.5) | round(-2.5) | round(2.4) | floor(1d6/2) | ceil(1d6/4) | floor(floor(2.5)) | max(floor(1.5),2) | sqrt(16) | abs(-3) | sign(-3) | exp(1) | log(10) | sin(1) | cos(1) | tan(1) | max(2d6,1d10) | min(2d6,1d10) | pow(1d4,2)
(1d6) | ((1d6)) | ( 1d6 ) | (1d6+2)*3 | 2*(1d6-1d6) | 1d6-1d8-1d10 | 1d20/2
4d6kh1 | 4d6k1 | 4d6kl1 | 4d6dl1 | 4d6dh1 | 4d6d1 | 4d6kh1kh3 | 4d6kh1k3 | 4d6kh3dl2 | 4d6kh1kl1 | 1d20dl1 | 6d6dl1dh1 | 6d6kh4kl4
4d6! | 4d6!! | 4d6!p | 4d6!!p | 4d6!p! | 4d6!!! | 4d6!>3 | 4d6!=3 | 4d6!=3kh2 | 4d6!<>3 | 4d6!!=3 | 4d6!!!=3 | 4d6!>3!>4 | 4d6!p>4 | 4d6!!p>4 | 4d6!<2 | 4d6!>=5kh3
4d6r | 4d6ro | 4d6r=1 | 4d6ro<2 | 4d6ror | 4d6r<=3 | 4d6u | 4d6uo | 4d6u=1 | 4d6uo>2 | 6d6u | 6d6uo | 4d6s | 4d6sa | 4d6sd | 4d6sds | 4d6r!=3
4d6min2 | 4d6min-2 | 4d6min1.5 | 4d6max4 | 4d6min2max4 | 4d6max4min2 | 4d6max3! | 4d6min6! | 4d6min3r=3 | 4d6min2min4
4d6>3 | 4d6>=3 | 4d6<3 | 4d6<=3 | 4d6=3 | 4d6<>3 | 4d6>-1 | 4d6>1.5 | 4d6>3f<2 | 4d6>3f=1 | 4d6>3>4 | 4d6>3f<2>1 | 4d6>3kh2 | 4d6>1d6 | 4d6>1d2 | 4d6>3f>2 | 4d6!>=5kh3>4 | 4d6>3!
4d6cs>5 | 4d6cs=5 | 4d6cf<2 | 4d6cs>5cf<2 | 4d6cs | 4d6cf | 4d6cf>1cs=2 | 4d6!cs>4r=1
4d6 # hello | 4d6 // hello | 4d6 [hello] | 4d6[hello] | 4d6 /* hi */ | 4d6[a]+2 | 4d6 # hello + 2 | {4d6 [a]}kh1 [b] | 4d6kh1[a][b] | 4d6 [a] // b | (4d6 [a]) | floor(4d6 [a]) | {4d6 [a], 1d6 [b]} | 4d6 # a\\n+2 | 4d6\\n+2 | 1d6 [1d6]+1
`;

// Both refuse these.
const REFUSED = `
D6 | 2D6 | d | 1d | 02d6 | 0d6 | 2d06 | 2d0 | 1d(1d6) | (1/4)d6 | 1d(1-3) | (1-3)d6 | 1d(1/0) | (1d4)d6 | 1.5d6 | dF.3 | dF. | 4df | 1d20% | - 2 | +2 | .5 | 2. | - 1d6 | --2 | --1d6 | -+2 | 2* *3 | 2***3 | 1e3 | 1,000 | 2+
{4d6} kh1 | {4d6}! | {4d6}r | {{4d6}kh1} | {{4d6}kh1,1d6} | {(1+{4d6}kh1)} | {floor({4d6}kh1)} | {} | {4d6,} | {4d6}k | {4d6}cs>3 | {4d6}min2 | {4d6 | 4d6}
floor (2.5) | Floor(2.5) | floor(2,3) | floor() | max(1) | max(1,2,3) | pow(2) | foo(1) | floor(2.5)kh1 | 2(3) | (2)(3) | (1d6)kh1 | () | ( | (1d6 | 1d6) | dex | dex+1 | d6(2)
4d6kh | 4d6k | 4d6d | 4d6kh0 | 4d6dl0 | 4d6kh01 | 4d6 kh1 | 4d6kh1 dl1 | 4d6K1 | 4d6kh1.5 | 4d6kh(1+1) | 4d6!3 | 4d6! >3 | 4d6!pp | 4d6!P | 4d6r1 | 4d6R | 4d6u1 | 4d6sad | 4d6min | 4d6max | 4d6min(2) | 4d6min- | 4d6x
4d6=>3 | 4d6=<3 | 4d6==3 | 4d6> 3 | 4d6 >3 | 4d6> | 4d6>- | 4d6>3f1 | 4d6>3f | 4d6>3 f<2 | 4d6f<2 | 4d6>3f<2f<1 | 4d6>+3 | 4d6cs20 | 4d6CS>1
[hello]4d6 | /* hi */ 4d6 | 4d6 hello | {4d6}[a]kh1 | 4d6[a]kh1 | 4d6[a | 4d6/*a | # hi | 4d6 [a[b]] | 4d6 +[a] 2 | 4d6 \\\\ hi | 1d6 1d6
`;

// The library gives something else, or refuses what we read, on purpose. \`here\` is our total, or the code of our error.
const DIFFERENCES = [
  ['4d6min3max3kh5', 12, 'keeps the dice there are; the library keeps only 1'],
  ['4d6min3max3dh5', 0, 'drops the dice there are; the library drops only 1'],
  ['{1d6min3max3,2d6min3max3}kh3', 9, 'the same in a group'],
  ['(1-1)d6', 'unexpected', 'no dice is an error; the library rolls 1'],
  ['4dFmin-1max-1^2', 16, 'the base of the power is the total; the library puts the text -4^2 in its place'],
  ['1/0', 'divZero', 'a division by zero is an error in every notation; the library gives Infinity'],
  ['7%0', 'divZero', 'the same for a remainder; the library gives 7'],
  ['sqrt(0-1)', 'notFinite', 'not a real number; the library gives 0'],
  ['log(0)', 'notFinite', 'not a finite number; the library gives -Infinity'],
  ['(0-8)^(1/3)', 'notFinite', 'not a real number; the library takes the real part of a complex one'],
  ['10/3', 3.3333333333333335, 'a total is not rounded; the library rounds it to 2 decimals'],
  ['{max(1d6min2max2,1)+1d6min6}kh1', 8, 'a pick of a group does not reach the dice inside max, min or pow'],
  ['1000d6', null, 'the limit of dice is the one of the configuration, and not 999'],
  ['(3)d6', null, 'any calculation of numbers can be the count or the faces'],
  ['(1+(1+1))d(6)', null, 'the same, with parentheses inside'],
  ['-1d6', null, 'a minus can come before anything, and not only before a number'],
  ['2-(-(1d6)^2)*-{1d6}', null, 'the same'],
  [' 4d6 ', null, 'spaces around the formula do not matter'],
  ['2[b]+(4d6) [a]', null, 'a label can come after any term, and not only after dice and groups'],
  ['4d6 # ', null, 'a label or a comment can be empty'],
  ['1d1!', 1001, 'a die of one face can explode, up to 1000 times'],
];

// Random formulas. They stay away from what is in the list above, so every one of them must give the same here.
let rnd = numbers(20261222);
const pick = (list) => list[Math.floor(rnd() * list.length)];
const int = (from, to) => from + Math.floor(rnd() * (to - from + 1));
const maybe = (chance, make) => (rnd() < chance ? make() : '');
const target = (faces) => pick(['=', '>', '<', '>=', '<=', '<>']) + int(1, faces);
const picks = (count) => pick(['k', 'kh', 'kl', 'd', 'dl', 'dh']) + int(1, count);
const modifier = (count, faces) =>
  pick([
    () => pick(['!', '!!', '!p', '!!p']) + maybe(0.5, () => pick(['=', '>=']) + int(Math.ceil(faces / 2) + 1, faces)),
    () => pick(['r', 'ro']) + maybe(0.6, () => pick(['=', '<', '<=']) + int(1, Math.ceil(faces / 2))),
    () => pick(['u', 'uo']) + maybe(0.4, () => target(faces)),
    () => picks(count),
    () => picks(count),
    () => `min${int(1, faces)}`,
    () => `max${int(1, faces)}`,
    () => target(faces) + maybe(0.5, () => `f${target(faces)}`),
    () => pick(['s', 'sa', 'sd']),
    () => pick(['cs', 'cf']) + maybe(0.8, () => target(faces)),
  ])();
function dice() {
  const count = int(1, 6);
  const [text, faces] = pick([
    [`d${int(4, 20)}`, 6],
    ['d6', 6],
    ['d8', 8],
    ['d10', 10],
    ['d20', 20],
    ['d%', 100],
    ['dF', 1],
    ['dF.1', 1],
  ]);
  let formula = count + text;
  for (let left = pick([0, 1, 1, 2, 2, 3, 4]); left > 0; left--) formula += faces === 1 ? pick([picks(count), 'r', '>0', 'sd', 'cs']) : modifier(count, faces);
  return formula;
}
function group() {
  const size = pick([1, 1, 2, 3]);
  let formula = `{${Array.from({ length: size }, () => dice() + maybe(0.4, () => pick(['+', '-', '*']) + dice())).join(', ')}}`;
  // A group with one expression has at least one die, and one with many has its expressions.
  for (let left = pick([0, 1, 1, 2]); left > 0; left--) formula += pick([() => picks(size), () => picks(size), () => target(20) + maybe(0.5, () => `f${target(20)}`), () => 's'])();
  return formula;
}
function formula() {
  const term = () => pick([dice, dice, dice, group, () => String(int(-9, 20)), () => `(${dice()}-${dice()})`, () => `${pick(['floor', 'ceil', 'round', 'abs', 'sign'])}(${dice()}/${int(2, 5)})`, () => `${pick(['max', 'min'])}(${dice()}, ${dice()})`, () => `${int(1, 3)}^${int(1, 4)}`])();
  let text = term();
  for (let left = pick([0, 0, 1, 1, 2]); left > 0; left--) text += pick(['+', ' + ', '-', '*']) + term();
  return text + maybe(0.15, () => pick(['/2', '%7', ' / 4']));
}

const listOf = (text) => text.trim().split(/\s*(?: \||\n)\s*/).map((form) => form.replaceAll('\\n', '\n').replaceAll('\\\\', '\\'));
let cases = [];
const refused = listOf(REFUSED);
for (const text of refused) if (!roll(text, 1).error) throw new Error(`The library reads ${JSON.stringify(text)}.`);
/** Keeps what the library gives; false when it refuses the formula. */
function record(text, seed) {
  const got = roll(text, seed);
  if (got.error) return false;
  // More dice than the usual limit of a roll here.
  if (got.used > 5000) return true;
  if (!Number.isFinite(got.total)) throw new Error(`${JSON.stringify(text)} gives ${got.total}.`);
  cases.push([text, seed, got.used, got.total === 0 ? 0 : got.total]);
  return true;
}
listOf(FORMS).forEach((text, i) => {
  for (let k = 0; k < 3; k++) if (!record(text, 1000 + i * 3 + k)) throw new Error(`The library refuses ${JSON.stringify(text)}.`);
});
// Some random formulas are not valid by chance, such as an `f` that comes after something else than a target.
for (let i = 0; i < 1500; i++) {
  const text = formula();
  if (!record(text, 100000 + i)) refused.push(text);
}
const differences = DIFFERENCES.map(([text, here, why]) => {
  const got = roll(text, 1);
  return { formula: text, seed: 1, library: got.error ?? (Number.isFinite(got.total) ? got.total : String(got.total)), here, why };
});

const lines = (list) => list.map((item) => `    ${JSON.stringify(item)}`).join(',\n');
const file = join(import.meta.dirname, '../tests/fixtures/rpgdiceroller/recorded.json');
writeFileSync(file, `{\n  "library": "@dice-roller/rpg-dice-roller",\n  "version": ${JSON.stringify(version)},\n  "cases": [\n${lines(cases)}\n  ],\n  "refused": [\n${lines(refused)}\n  ],\n  "differences": [\n${lines(differences)}\n  ]\n}\n`);
console.log(`${cases.length} cases, ${refused.length} refused, ${differences.length} differences.`);

// The second file: the same formulas written by hand, and other random ones, with the other numbers.
source = mulberry32;
rnd = mulberry32(20270101);
cases = [];
listOf(FORMS).forEach((text, i) => {
  for (let k = 0; k < 3; k++) if (!record(text, 1000 + i * 3 + k)) throw new Error(`The library refuses ${JSON.stringify(text)}.`);
});
for (let i = 0; i < 1500; i++) record(formula(), 100000 + i);
const more = join(import.meta.dirname, '../tests/fixtures/rpgdiceroller/recorded-more.json');
writeFileSync(more, `{\n  "library": "@dice-roller/rpg-dice-roller",\n  "version": ${JSON.stringify(version)},\n  "cases": [\n${lines(cases)}\n  ]\n}\n`);
console.log(`${cases.length} more cases.`);
