/**
 * What a program saved as JSON with diceglot 2.6.0 still opens and can be edited. Its parts do not say the notation of a saved
 * formula, nor the formula of the cell of a table, and its results do (D117, C22 in docs/compromises.md).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, obsidiandiceroller, plain, rpgdiceroller } from './all.ts';
import type { Outcome, Resolved, RollOptions, RollPart } from './all.ts';
import { faces, script } from './helpers.ts';

/** `(attack+level+1d20)*1`, where `attack` is `1d6` of `rpgdiceroller` and `level` is 3: the d6 showed 6 and the d20 showed 11. */
const RESULT = `{"ok":true,"rollId":"old","formula":"(attack+level+1d20)*1","notation":"obsidiandiceroller","comment":null,"total":20,"totals":[20],"text":"(attack+level+1d20)*1 = ([6]+3+[11])*1 = 20","value":{"kind":"number","value":20},"breakdown":"([6]+3+[11])*1","highlight":null,"notes":[],"average":false,"dice":[{"id":0,"from":null,"origin":"dice","min":1,"max":6,"value":6,"natural":6,"rolls":[6],"kept":true,"rerolled":false,"exploded":false,"unique":false,"matched":false,"success":false,"failure":false,"criticalSuccess":true,"criticalFailure":false,"thrownIds":[0]},{"id":1,"from":null,"origin":"dice","min":1,"max":20,"value":11,"natural":11,"rolls":[11],"kept":true,"rerolled":false,"exploded":false,"unique":false,"matched":false,"success":false,"failure":false,"criticalSuccess":false,"criticalFailure":false,"thrownIds":[1]}],"trace":{"kind":"binary","start":0,"end":21,"value":{"kind":"number","value":20},"op":"*","left":{"kind":"paren","start":0,"end":19,"value":{"kind":"number","value":20},"expr":{"kind":"binary","start":1,"end":18,"value":{"kind":"number","value":20},"op":"+","left":{"kind":"binary","start":1,"end":13,"value":{"kind":"number","value":9},"op":"+","left":{"kind":"name","start":1,"end":7,"value":{"kind":"number","value":6},"name":"attack","formula":{"text":0,"notation":"rpgdiceroller","root":{"kind":"dice","start":0,"end":3,"value":{"kind":"number","value":6},"count":null,"faces":null,"targets":[],"dice":[{"id":0,"kept":true}],"shown":null}}},"right":{"kind":"name","start":8,"end":13,"value":{"kind":"number","value":3},"name":"level","formula":null}},"right":{"kind":"dice","start":14,"end":18,"value":{"kind":"number","value":11},"count":null,"faces":null,"targets":[],"dice":[{"id":1,"kept":true}],"shown":null}}},"right":{"kind":"number","start":20,"end":21,"value":{"kind":"number","value":1}}},"texts":["1d6"],"draws":[0.9,0.5]}`;
/** What `edit` of 2.6.0 gave for it. */
const PARTS = `[{"op":"+","text":"(attack+level+1d20)*1","dice":[{"id":0,"die":"d6","rolls":[6],"explosions":[],"thrownIds":[0],"term":null,"turn":0},{"id":1,"die":"d20","rolls":[11],"explosions":[],"thrownIds":[1],"term":0,"turn":0}],"rolled":{"text":"(attack+level+1d20)*1","notation":"obsidiandiceroller","rollId":"old","terms":["1d20"],"draws":[0.9,0.5],"faces":[6,11],"thrown":[[0],[1]],"free":2,"names":[["attack","1d6"],["level",3]],"tables":[],"block":true}}]`;

/** `[[T]]`, where the cell is `Goblin` with the formula `1d6` of `plain`: the row took 0.5, and the d6 showed 6. */
const TABLE_RESULT = `{"ok":true,"rollId":"old","formula":"[[T]]","notation":"plain","comment":null,"total":6,"totals":[6],"text":"[[T]] = [6] = 6","value":{"kind":"number","value":6},"breakdown":"[6]","highlight":"max","notes":[],"average":false,"dice":[{"id":0,"from":null,"origin":"dice","min":1,"max":6,"value":6,"natural":6,"rolls":[6],"kept":true,"rerolled":false,"exploded":false,"unique":false,"matched":false,"success":false,"failure":false,"criticalSuccess":true,"criticalFailure":false,"thrownIds":[0]}],"trace":{"kind":"table","start":0,"end":5,"value":{"kind":"number","value":6},"target":"T","column":null,"cell":0,"formula":{"text":1,"notation":"plain","root":{"kind":"dice","start":0,"end":3,"value":{"kind":"number","value":6},"count":null,"faces":null,"targets":[],"dice":[{"id":0,"kept":true}],"shown":null}}},"texts":["Goblin","1d6"],"draws":[0.5,0.9]}`;
const TABLE_PARTS = `[{"op":"+","text":"[[T]]","dice":[{"id":0,"die":"d6","rolls":[6],"explosions":[],"thrownIds":[0],"term":null,"turn":0}],"rolled":{"text":"[[T]]","notation":"plain","rollId":"old","terms":[],"draws":[0.5,0.9],"faces":[6],"thrown":[[0]],"free":1,"names":[],"tables":[["T","Goblin"]],"block":true}}]`;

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

test('a table of 2.6.0 gives the same, and its dice are rolled again when the cell changed, but its parts only see the text (Safeguard S66, C22)', () => {
  const cell = (formula: string, text = 'Goblin'): RollOptions => ({ table: () => ({ pick: (next) => (next(), { text, formula: { formula, notation: 'plain' } }) }) });
  const ofResult = (): RollPart[] => engine.edit(JSON.parse(TABLE_RESULT) as Outcome);
  const ofParts = (): RollPart[] => JSON.parse(TABLE_PARTS) as RollPart[];
  for (const read of [ofParts, ofResult]) {
    assert.deepEqual(engine.roll(read(), { ...cell('1d6'), random: script([]) }).dice.map(({ value, reused, thrownIds }) => [value, reused, thrownIds]), [[6, true, [0]]]);
    for (const other of read === ofResult ? [cell('1d8'), cell('1d8', 'Ogre')] : [cell('1d8', 'Ogre')]) {
      assert.deepEqual(engine.roll(read(), { ...other, random: script(faces(8, 1)) }).dice.map(({ max, value, reused }) => [max, value, reused]), [[8, 1, false]]);
    }
  }
  // Nobody can tell which number was of the row, so the types of the dice are not known either, and the part stays.
  assert.equal(engine.roll(ofParts(), { ...cell('1d8'), random: script([]) }).dice[0].reused, true);
});

test('what a part read in a table has one of the shapes that edit gives', () => {
  for (const wrong of [['T'], ['T', 5], ['T', 'Goblin', '1d6'], ['T', 'Goblin', null, 'plain'], ['T', 'Goblin', '1d6', 5], ['T', 'Goblin', '1d6', 'plain', 'plain']]) {
    const [part] = JSON.parse(TABLE_PARTS) as RollPart[];
    (part.rolled as { tables: unknown }).tables = [wrong];
    assert.throws(() => engine.roll([part]), /has a rolled that is not the one edit gives/, JSON.stringify(wrong));
  }
});
