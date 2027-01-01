/** What `preview` says of a part where a function rolls its arguments many times, or throws dice of its own. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, random } from './all.ts';
import type { DiceEngine, RollFunction, RollPart } from './all.ts';

const handful: RollFunction = { args: { min: 1, max: 1 }, evaluate: ([count], ctx) => ({ items: [{ value: { kind: 'number', value: 0 }, dice: ctx.throwDice(Array.from({ length: count.integer(0, 99) }, () => 6)) }] }) };
const engine: DiceEngine = createEngine({ notation: 'plain', functions: { add: { handful } } });
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const said = (list: readonly RollPart[], redistribute?: 'none' | 'samePart' | 'removed' | 'all'): [string[], boolean][] => engine.preview(list, { redistribute }).map(({ dice, unknown }) => [dice.map(({ state, die, rolls }) => `${state} ${die}${rolls.map((face) => `=${face}`).join('')}`), unknown]);

test('preview shows the dice that a function throws by itself', () => {
  assert.deepEqual(said([{ text: 'handful(3)' }]), [[['new d6', 'new d6', 'new d6'], false]]);
  assert.deepEqual(said([{ text: 'handful(1)+2d8' }]), [[['new d8', 'new d8', 'new d6'], false]]);
  // The dice of `bonus` are of the package: a roll asks for the same ones.
  for (const text of ['bonus(2)', 'penalty(1)', 'bonus(1)+2d6', 'hunger(3d10, 2d10)', 'wild(2d6, 1d6)']) {
    const [part] = engine.preview([{ text }]);
    let asked = 0;
    engine.roll([{ text }], { rollDice: (dice) => dice.map((die) => (asked += die.reason === 'throw' ? 1 : 0, null)), random: random.seeded(1) });
    assert.deepEqual([part.dice.filter((die) => die.state === 'new').length, part.unknown], [asked, false], text);
  }
  // Only the part that changed throws them again, and no old die takes their place.
  const parts = copy(engine.edit(engine.roll('handful(1)+1d6', { random: random.seeded(1) })));
  assert.deepEqual(said(parts).map(([dice]) => dice.map((die) => die.split(' ')[0])), [['kept'], ['kept']]);
  parts[0].text = 'handful(2)';
  for (const mode of ['none', 'samePart', 'removed', 'all'] as const) assert.deepEqual(said(parts, mode).map(([dice]) => dice.map((die) => die.split(' ')[0]).sort()), [['discarded', 'new', 'new'], ['kept']], mode);
});

test('when dice say how many dice a part has, unknown is true, whatever they say', () => {
  for (const text of ['repeat(1d2, 1d6)', 'repeat(1d3, 1d6)', 'repeat(1+floor(1d6/6), 1d6)', 'handful(1d2)', 'handful(1d4)*2', 'repeat(3-1d2, 1d6)']) assert.equal(engine.preview([{ text }])[0].unknown, true, text);
  for (const text of ['repeat(3, 1d6)', 'floor(2d6/2)', 'max(1d6, 1d8!)', 'handful(2)', 'repeat(2, handful(2))', 'floor(3d6!)']) assert.equal(engine.preview([{ text }])[0].unknown, false, text);
  // Nobody can see it when it never rolls.
  assert.equal(engine.preview([{ text: 'floor(1d6/0)' }])[0].unknown, true);
});

test('each time of a repeat keeps its dice when a die says how many times it is', () => {
  let many = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const first = engine.roll('repeat(1d4, 2d6)', { random: random.seeded(seed) });
    const faces = first.dice.map((die) => die.rolls[0]);
    if (faces[0] > 1) many++;
    for (const redistribute of ['none', 'samePart', 'removed', 'all'] as const) {
      const parts = copy(engine.edit(first));
      parts[0].text = 'repeat(1d4, 2d6+1)';
      const [{ dice, unknown }] = engine.preview(parts, { redistribute });
      assert.deepEqual([dice.map((die) => die.state), unknown], [faces.map(() => 'kept'), true], `seed ${seed}, ${redistribute}`);
      const again = engine.roll(parts, { redistribute, random: () => assert.fail('a die was rolled') });
      assert.deepEqual(again.dice.map((die) => die.rolls[0]), faces);
    }
    // One more die each time, and the old ones stay where they were.
    const parts = copy(engine.edit(first));
    parts[0].text = 'repeat(1d4, 3d6)';
    const again = engine.roll(parts, { random: random.seeded(seed + 1000) });
    assert.deepEqual(again.dice.filter((die) => die.reused).map((die) => die.rolls[0]), faces);
    assert.equal(again.dice.length, 1 + 3 * faces[0]);
  }
  assert.ok(many > 100);
});

test('a list made by hand does not ask for more places than a roll may have dice (Safeguard S1)', () => {
  const parts = copy(engine.edit(engine.roll('repeat(1d4, 2d6)', { random: random.seeded(3) })));
  parts[0].text = 'repeat(1d4, 900d6)';
  for (const die of parts[0].dice ?? []) if (die.term === 1) die.turn += 2 ** 40;
  for (const text of ['repeat(1d4, 900d6)', 'repeat(1d4, 0d6)', 'repeat(1d4, 1d6)']) {
    parts[0].text = text;
    const [{ unknown, dice }] = engine.preview(parts);
    // A repeat of no dice has always the same one: the one that says how many times.
    assert.equal(unknown, text !== 'repeat(1d4, 0d6)', text);
    assert.ok(dice.length < 10000, text);
  }
  // Many parts, each one with few dice that say that they were thrown in many turns: all of them have the places of one roll.
  const [part] = copy(parts);
  part.text = 'repeat(1d4, 1d6)';
  for (const die of part.dice ?? []) die.turn = die.term === 1 ? 9000 : 0;
  const said = engine.with({ limits: { length: 10000 } }).preview(Array.from({ length: 300 }, () => copy(part)));
  assert.ok(said.reduce((sum, one) => sum + one.dice.length, 0) < 12000);
});
