/** Small things of the calculations, the names, the texts and the dice, each one with what it gave before. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { calculate, createEngine, formatNumber, isName, obsidiandiceroller, plain, random, rpgdiceroller, signs } from './all.ts';
import type { Notation, RollFunction } from './all.ts';

test('a number is rounded the same way with and without a sign', () => {
  for (const [number, text] of [[0.125, '0.13'], [2.675, '2.68'], [1 / 3, '0.33'], [0.001, '0'], [1.5, '1.5'], [7, '7'], [1e21, '1e+21']] as const) {
    assert.equal(formatNumber(number), text);
    assert.equal(formatNumber(-number), text === '0' ? '0' : `-${text}`);
  }
  assert.equal(formatNumber(-0), '0');
});

test('a remainder with the sign of the second number is never past 0', () => {
  for (let i = -300; i <= 300; i++) {
    for (const b of [0.1, 0.3, 0.7, 3, 7, -0.1, -0.3, -3]) {
      const rest = calculate('%', i / 10, b, 'divisor');
      assert.ok(b > 0 ? rest >= 0 && rest < b + 1e-9 : rest <= 0 && rest > b - 1e-9, `${i / 10}%${b} is ${rest}`);
    }
  }
  const rpg = createEngine({ notation: rpgdiceroller });
  assert.deepEqual(['-7%3', '7%-3', '6%-3', '1.7%0.1', '5.5%2'].map((formula) => rpg.rollTotal(formula) + 0), [2, -2, 0, 0, 1.5]);
  // What the library gives for a number this big (compromise C13).
  assert.equal(rpg.rollTotal('1000000000*1000000000%7'), 0);
});

test('a group cannot use a calculation that is valid only with the dice that stay (compromise C14)', () => {
  const engine = createEngine({ notation: rpgdiceroller });
  const draws = () => ({ random: random.sequence([0.99, 0.5, 0.2, 0.2]) });
  const group = engine.tryRoll('{sqrt(10-4d6)}kh1', draws());
  assert.ok(!group.ok && group.error.code === 'notFinite');
  assert.equal(engine.rollTotal('sqrt(10-4d6kh1)', draws()), 2);
});

test('isName is false for every short word that a notation of the package reads as a die', () => {
  assert.deepEqual(['F', 'dF', 'd6', 'dS', 'd20x'].map(isName), [false, false, false, false, false]);
  assert.deepEqual(['f', 'G', 'FF', 'Fire', 'aF', '_'].map(isName), [true, true, true, true, true, true]);
  const engine = createEngine({ notation: obsidiandiceroller, resolve: () => 1000, random: () => 0 });
  const letters = 'dDFfSskx16_';
  const words = [...letters, ...[...letters].flatMap((a) => [...letters].map((b) => a + b))];
  for (const word of words.filter(isName)) assert.equal(engine.rollTotal(`${word}+10`), 1010, word);
});

test('the text of a list of results with symbols says where each one ends', () => {
  const three: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([arg]) => ({ items: [1, 2, 3].flatMap(() => arg.roll().items) }) };
  const list: Notation = {
    ...signs,
    name: 'list',
    functions: { three },
    read: (text, context) => {
      const at = { start: 0, end: text.length };
      return { tree: context.build.call({ name: 'three', args: [{ expr: signs.read(text, context).tree, ...at }], ...at }) };
    },
  };
  const outcome = createEngine({ notation: list }).roll('1g1y', { random: random.sequence([0.2, 0.3, 0, 0, 0.9, 0.6]) });
  assert.ok(outcome.text.endsWith(' = 3 Sun; -; 1 Sun, 3 Moon'), outcome.text);
  // One result alone has no mark, and a list of numbers is as before.
  assert.doesNotMatch(createEngine({ notation: signs }).roll('1g1y', { random: () => 0 }).text, /[-;]/);
  assert.match(createEngine({ notation: plain }).roll('repeat(2, 1d6)', { random: random.sequence([0, 0.99]) }).text, / = 1, 6$/);
});

/** A notation that gives one die, whatever the text is. */
const die = (input: (build: Parameters<Notation['read']>[1]['build']) => Omit<Parameters<Parameters<Notation['read']>[1]['build']['dice']>[0], 'start' | 'end'>): Notation => ({
  name: 'die',
  read: (text, { build }) => ({ tree: build.dice({ ...input(build), start: 0, end: text.length }) }),
});

test('build refuses a new throw of digits and stunts (Safeguard S68)', () => {
  const roll = (input: Parameters<typeof die>[0]) => createEngine({ notation: die(input), random: random.seeded(1) }).roll('x');
  for (const faces of [{ type: 'digits', digits: [6, 6] }, { type: 'stunt' }] as const) {
    const refused = (what: string): RegExp => new RegExp(`^TypeError: The notation gave a wrong dice: dice of the type "${faces.type}" do not take "${what}"\\.$`);
    assert.throws(() => roll(() => ({ faces, draw: { explode: { times: 1 } } })), refused('explode'));
    assert.throws(() => roll(() => ({ faces, draw: { rerolls: [{ times: 1 }] } })), refused('reroll'));
    for (const type of ['explode', 'reroll', 'unique', 'uniqueInTurn'] as const) assert.throws(() => roll(() => ({ faces, steps: [{ type }] as never })), refused(type));
    assert.ok(Number.isInteger(roll(() => ({ faces, steps: [{ type: 'keep', which: 'high', count: 1 }] })).total));
  }
});

test('a modifier of the program cannot throw digits again', () => {
  const again = { takes: 'nothing', required: false, groups: false, average: true, apply: (dice: { kept: readonly unknown[]; reroll(piece: unknown): void }) => dice.kept.forEach((piece) => dice.reroll(piece)) } as never;
  const notation: Notation = { ...die(() => ({ faces: { type: 'digits', digits: [6, 6] }, steps: [{ type: 'custom', name: 'again', modifier: again, number: null, target: null }] as never })) };
  const engine = createEngine({ notation, random: random.seeded(1) });
  const result = engine.tryRoll('x');
  assert.ok(!result.ok && result.error.code === 'functionFailed' && result.error.text.includes('cannot be rolled again'));
  assert.equal(engine.rollTotal('x', { average: true }), 38.5);
});

test('a die with no faces is an error, and none of them is 0', () => {
  const roll = (faces: Parameters<Parameters<Notation['read']>[1]['build']['dice']>[0]['faces'], count: number) =>
    createEngine({ notation: die((build) => ({ count: build.number({ value: count, start: 0, end: 1 }), faces })) }).tryRoll('x');
  for (const faces of [0, -3, { type: 'range', min: 6, max: 1 } as const]) {
    const result = roll(faces, 1);
    assert.ok(!result.ok && result.error.code === 'noFaces', JSON.stringify(faces));
    const none = roll(faces, 0);
    assert.ok(none.ok && none.total === 0, JSON.stringify(faces));
  }
  const one = roll({ type: 'range', min: 4, max: 4 }, 1);
  assert.ok(one.ok && one.total === 4);
});

test('calculated faces under 1 are an error, whatever the fraction of the count does', () => {
  for (const rounding of ['round', 'truncate'] as const) {
    for (const value of [0, -4]) {
      const engine = createEngine({
        notation: die((build) => ({ count: build.number({ value: 3, start: 0, end: 1 }), rounding, faces: { type: 'expr', expr: build.binary({ op: '-', left: build.number({ value: 0, start: 0, end: 1 }), right: build.number({ value: -value, start: 0, end: 1 }) }) } })),
      });
      const result = engine.tryRoll('x');
      assert.ok(!result.ok && result.error.code === 'noFaces', `${rounding} ${value}`);
    }
  }
});
