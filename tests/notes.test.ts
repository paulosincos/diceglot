/** The notes of a reading: what a notation says of a formula that still rolls (decision D96). */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, message, notesOfComment, obsidiandiceroller, plain, random, rpgdiceroller } from './all.ts';
import type { Notation, Outcome } from './all.ts';

const said = (text: string, end: number): [string, number] | null => {
  const [note, more] = notesOfComment(text, end);
  assert.equal(more, undefined);
  if (!note) return null;
  assert.ok(note.code === 'notRolled');
  const { text: piece, pos } = note.vars;
  assert.equal(text.slice(pos - 1, pos - 1 + piece.length), piece, 'the position is the one of the piece');
  return [piece, pos];
};

test('a piece of a roll in the free text has a note', () => {
  const cases: [string, number, string | null][] = [
    ['1d8+3 slashing + 2d6 fire', 5, '+ 2d6'],
    ['2d6 fire + 3', 3, '+ 3'],
    ['1d20 attack +5', 4, '+5'],
    ['1d8+3 slashing 2d6 fire', 5, '2d6'],
    ['1d20 (+2)', 4, '+2'],
    ['1d20 to hit, d20 + d4', 4, '+ d4'],
    ['1d100 skill - 2d10%', 5, '- 2d10'],
    ['3d6 x 10', 3, 'x 10'],
    ['3d6 ×2', 3, '×2'],
    ['3d6 ÷ 2', 3, '÷ 2'],
    ['1d20 adv', 4, 'adv'],
    ['1d20 Advantage, to hit', 4, 'Advantage'],
    ['4d6 keep highest 3', 3, 'keep highest 3'],
    ['4d6 drop the lowest', 3, 'drop the lowest'],
    // Words, and numbers that are part of a text.
    ['1d20 attack', 4, null],
    ['1d20', 4, null],
    ['1d20 against AC-15', 4, null],
    ['1d8 2-handed sword', 3, null],
    ['1d20 for 5 orcs', 4, null],
    ['1d20 advance of the army', 4, null],
    ['1d20 disarm', 4, null],
    ['1d20 dano, depois 3 x', 4, null],
    ['1d20 xp', 4, null],
    ['1d20 the 2nd + 3rd orc', 4, null],
    ['1d8 keeper of 3 keys', 3, null],
    // A comment on purpose.
    ['1d8 \\ + 2d6', 3, null],
    ['1d8 # + 2d6', 3, null],
    ['1d8 // + 2d6', 3, null],
  ];
  for (const [text, end, piece] of cases) assert.equal(said(text, end)?.[0] ?? null, piece, text);
  assert.equal(notesOfComment('2d6 fire + 3', 3)[0].text, '"+ 3" at position 10 is in the comment, and it was not rolled.');
  assert.deepEqual(['1d100 % 10', '2d6 ^ 2', '2d6 100% sure', '2d6 %'].map((text) => notesOfComment(text, text.indexOf(' ')).map(({ vars }) => vars)), [[{ text: '% 10', pos: 7 }], [{ text: '^ 2', pos: 5 }], [], []]);
});

test('a long comment takes time that grows with its size', () => {
  for (const piece of ['+ ', '1d', '- 1', '9', ' ', 'adv ', 'keep the ']) {
    const start = performance.now();
    notesOfComment(`1d6 ${piece.repeat(20000)}`, 3);
    assert.ok(performance.now() - start < 500, piece);
  }
});

/** The notation of the tests, with any text after the formula, as a notation of another package may have. */
const free: Notation = {
  ...plain,
  name: 'free',
  read(text, context) {
    const end = /^\S*/.exec(text)?.[0].length ?? 0;
    return { ...plain.read(text.slice(0, end), context), end, notes: notesOfComment(text, end) };
  },
};

test('the notes of a reading are in the result, before the ones of the roll', () => {
  const engine = createEngine({ notation: free, resolve: (name) => (name === 'atk' ? { formula: '1d20 sword + 5', notation: 'free' } : undefined) });
  const notes = (outcome: Outcome): string[] => outcome.notes.map((note) => note.text);
  const first = engine.roll('1d8 slashing + 2d6', { random: random.seeded(1) });
  assert.deepEqual(notes(first), ['"+ 2d6" at position 14 is in the comment, and it was not rolled.']);
  assert.deepEqual([first.comment?.trim(), first.total], ['slashing + 2d6', first.dice[0].rolls[0]]);
  // The same text has its own notes each time, and a saved formula says its name, once.
  assert.deepEqual(notes(engine.roll('1d8 slashing + 2d6', { random: random.seeded(2) })).length, 1);
  assert.deepEqual(notes(engine.roll('atk+atk', { random: random.seeded(1) })), ['In the saved formula "atk": "+ 5" at position 12 is in the comment, and it was not rolled.']);
  // The parts of a roll have no comment, so they have no note.
  assert.deepEqual(notes(engine.roll(engine.edit(first))), []);
  assert.deepEqual(notes(engine.roll('1d8', { random: random.seeded(1) })), []);
});

test('the `closed` of a reading is true or false, or the notation is wrong (Safeguard S68)', () => {
  const engine = createEngine({ notation: { ...free, read: (text, context) => ({ ...rpgdiceroller.read(text, context), closed: 'yes' as never }) } });
  assert.throws(() => engine.roll('1d6'), /^TypeError: The notation "free" gave a wrong tree: its `closed` is not true or false\.$/);
});

test('the notes of a reading are messages, or the notation is wrong (Safeguard S68)', () => {
  for (const notes of ['a', ['a'], [null], {}]) {
    const engine = createEngine({ notation: { ...free, read: (text, context) => ({ ...rpgdiceroller.read(text, context), notes: notes as never }) } });
    assert.throws(() => engine.roll('1d6'), /^TypeError: The notation "free" gave a wrong tree: its `notes` are not a list of messages\.$/);
  }
  const engine = createEngine({ notation: { ...free, read: (text, context) => ({ ...rpgdiceroller.read(text, context), notes: Object.freeze([message('criticalSuccess')]) }) } });
  assert.equal(engine.roll('1d6').notes.length, 1);
});

test('a notation that joins two numbers is not suggested for them', () => {
  const engine = createEngine({ notation: [rpgdiceroller, obsidiandiceroller] });
  for (const formula of ['1d20 5', '3d6 10', '1d20+5 2d6']) {
    const result = engine.tryRoll(formula);
    assert.ok(!result.ok && result.otherNotation === undefined, formula);
  }
  const other = engine.tryRoll('1d66%');
  assert.ok(!other.ok && other.otherNotation === 'obsidiandiceroller');
});
