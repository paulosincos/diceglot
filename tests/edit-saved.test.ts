/**
 * What a program saved as JSON with diceglot 2.6.0 still opens and can be edited. Its parts do not say the notation of a saved
 * formula, and its results do (D117, C22 in docs/compromises.md).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, obsidiandiceroller, plain, rpgdiceroller } from './all.ts';
import type { Outcome, Resolved, RollPart } from './all.ts';
import { faces, script } from './helpers.ts';

/** `(attack+level+1d20)*1`, where `attack` is `1d6` of `rpgdiceroller` and `level` is 3: the d6 showed 6 and the d20 showed 11. */
const RESULT = `{"ok":true,"rollId":"old","formula":"(attack+level+1d20)*1","notation":"obsidiandiceroller","comment":null,"total":20,"totals":[20],"text":"(attack+level+1d20)*1 = ([6]+3+[11])*1 = 20","value":{"kind":"number","value":20},"breakdown":"([6]+3+[11])*1","highlight":null,"notes":[],"average":false,"dice":[{"id":0,"from":null,"origin":"dice","min":1,"max":6,"value":6,"natural":6,"rolls":[6],"kept":true,"rerolled":false,"exploded":false,"unique":false,"matched":false,"success":false,"failure":false,"criticalSuccess":true,"criticalFailure":false,"thrownIds":[0]},{"id":1,"from":null,"origin":"dice","min":1,"max":20,"value":11,"natural":11,"rolls":[11],"kept":true,"rerolled":false,"exploded":false,"unique":false,"matched":false,"success":false,"failure":false,"criticalSuccess":false,"criticalFailure":false,"thrownIds":[1]}],"trace":{"kind":"binary","start":0,"end":21,"value":{"kind":"number","value":20},"op":"*","left":{"kind":"paren","start":0,"end":19,"value":{"kind":"number","value":20},"expr":{"kind":"binary","start":1,"end":18,"value":{"kind":"number","value":20},"op":"+","left":{"kind":"binary","start":1,"end":13,"value":{"kind":"number","value":9},"op":"+","left":{"kind":"name","start":1,"end":7,"value":{"kind":"number","value":6},"name":"attack","formula":{"text":0,"notation":"rpgdiceroller","root":{"kind":"dice","start":0,"end":3,"value":{"kind":"number","value":6},"count":null,"faces":null,"targets":[],"dice":[{"id":0,"kept":true}],"shown":null}}},"right":{"kind":"name","start":8,"end":13,"value":{"kind":"number","value":3},"name":"level","formula":null}},"right":{"kind":"dice","start":14,"end":18,"value":{"kind":"number","value":11},"count":null,"faces":null,"targets":[],"dice":[{"id":1,"kept":true}],"shown":null}}},"right":{"kind":"number","start":20,"end":21,"value":{"kind":"number","value":1}}},"texts":["1d6"],"draws":[0.9,0.5]}`;
/** What `edit` of 2.6.0 gave for it. */
const PARTS = `[{"op":"+","text":"(attack+level+1d20)*1","dice":[{"id":0,"die":"d6","rolls":[6],"explosions":[],"thrownIds":[0],"term":null,"turn":0},{"id":1,"die":"d20","rolls":[11],"explosions":[],"thrownIds":[1],"term":0,"turn":0}],"rolled":{"text":"(attack+level+1d20)*1","notation":"obsidiandiceroller","rollId":"old","terms":["1d20"],"draws":[0.9,0.5],"faces":[6,11],"thrown":[[0],[1]],"free":2,"names":[["attack","1d6"],["level",3]],"tables":[],"block":true}}]`;

// A notation where the same text is another die.
const eights = { ...plain, name: 'eights', read: (text: string, context: Parameters<typeof plain.read>[1]) => plain.read(text.replace('d6', 'd8'), context) };
const engine = createEngine({ notation: [obsidiandiceroller, rpgdiceroller, plain, eights] });
const names = (attack: Resolved | undefined, level = 3) => (name: string): Resolved | undefined => (name === 'attack' ? attack : level);
const saved = (notation: string, formula = '1d6'): Resolved => ({ formula, notation });
const parts = (): RollPart[] => JSON.parse(PARTS) as RollPart[];
const partsOfResult = (): RollPart[] => engine.edit(JSON.parse(RESULT) as Outcome);

for (const [what, read] of [['the parts', parts], ['a result', partsOfResult]] as const) {
  test(`${what} of 2.6.0 with no change give the same, and a number that changed keeps the dice`, () => {
    const same = engine.roll(read(), { resolve: names(saved('rpgdiceroller')), random: script([]) });
    assert.deepEqual([same.total, same.dice.map(({ value, reused, thrownIds }) => [value, reused, thrownIds])], [20, [[6, true, [0]], [11, true, [1]]]]);
    const more = engine.roll(read(), { resolve: names(saved('rpgdiceroller'), 5), random: script([]) });
    assert.deepEqual([more.total, more.dice.map(({ reused }) => reused)], [22, [true, true]]);
  });

  test(`the saved formula of ${what} of 2.6.0 is rolled again when its text or its dice changed (Safeguard S66)`, () => {
    for (const other of [saved('rpgdiceroller', '1d8'), saved('eights')]) {
      const again = engine.roll(read(), { resolve: names(other), random: script(faces(8, 1), faces(20, 2)) });
      assert.deepEqual(again.dice.map(({ max, value, reused }) => [max, value, reused]), [[8, 1, false], [20, 2, false]]);
    }
  });
}

test('the same dice in another notation stay in the parts of 2.6.0, which do not say the notation, and are rolled again for a result (C22)', () => {
  const resolve = names(saved('plain'));
  assert.deepEqual(engine.roll(parts(), { resolve, random: script([]) }).dice.map(({ reused }) => reused), [true, true]);
  assert.deepEqual(engine.roll(partsOfResult(), { resolve, random: script(faces(6, 1), faces(20, 2)) }).dice.map(({ reused }) => reused), [false, false]);
});

test('edit gives for a result of 2.6.0 the same parts, now with the notation of each saved formula (D117)', () => {
  const expected = parts();
  (expected[0].rolled as NonNullable<RollPart['rolled']>).names[0].push('rpgdiceroller');
  assert.deepEqual(partsOfResult(), expected);
  for (const wrong of [['attack', '1d6', 5], ['level', 3, 'plain'], ['attack', '1d6', 'plain', 'plain'], ['attack']]) {
    const [part] = parts();
    (part.rolled as { names: unknown }).names = [wrong];
    assert.throws(() => engine.roll([part]), TypeError, JSON.stringify(wrong));
  }
});
