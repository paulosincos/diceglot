/**
 * The words of the highlight in the playground. They speak of the dice, and nobody can read them as the highest or
 * the lowest total. Each notation has its own rule: one critical die in Roll20, every die that counts in Dice
 * Roller, and a triumph or a despair in the narrative dice.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, obsidiandiceroller, random, rpgdiceroller } from '../src/index.ts';
import type { Highlight, Outcome } from '../src/index.ts';
import { fvtt, narrative, roll20, rollem } from './external.ts';
import { highlightHelp, highlightWord } from '../playground/src/highlight.ts';

const engine = createEngine({ notation: [roll20, obsidiandiceroller, narrative] });

/** Rolls with the given faces. */
function faces(formula: string, notation: string, ...values: number[]): Outcome {
  let next = 0;
  return engine.roll(formula, { notation, rollDice: (dice) => dice.map(() => values[next++]) });
}

const HIGHLIGHTS: readonly Highlight[] = ['max', 'min', 'mixed'];
const NOTATIONS: readonly string[] = ['roll20', 'obsidiandiceroller', 'rpgdiceroller', 'basic', 'fvtt', 'avrae', 'rollem', 'narrative'];

test('no badge and no explanation says "max", "min", "highest total" or "lowest total"', () => {
  for (const notation of NOTATIONS) {
    for (const highlight of HIGHLIGHTS) {
      const word = highlightWord(highlight, notation, []);
      assert.match(word ?? '', /^(die|dice|all dice): /, `${notation} ${highlight}`);
      const help = highlightHelp({ value: { kind: 'number', value: 1 }, highlight, notation, notes: [] }) ?? '';
      assert.match(help, /This is about the dice/);
      assert.doesNotMatch(`${word} ${help}`, /\b(max|min|maximum|minimum|(highest|lowest) total)\b/i);
    }
    assert.equal(highlightWord(null, notation, []), null);
    assert.equal(highlightHelp({ value: { kind: 'number', value: 1 }, highlight: null, notation, notes: [] }), null);
  }
});

test('a total that is not the lowest nor the highest has a badge about a die', () => {
  const low = faces('4d6kh3+5', 'roll20', 1, 5, 1, 5);
  assert.equal(low.total, 16);
  assert.equal(highlightWord(low.highlight, low.notation, low.notes), 'die: critical failure');
  assert.match(highlightHelp(low) ?? '', /^Critical failure: at least one kept die/);

  const both = faces('4d6kh3+5', 'roll20', 6, 1, 1, 5);
  assert.equal(highlightWord(both.highlight, both.notation, both.notes), 'dice: critical success and failure');
  assert.match(highlightHelp(both) ?? '', /^Critical success: .* Critical failure: /);
});

test('a die with cs is a critical success on another face, and the explanation says so', () => {
  const ten = faces('1d20cs10', 'roll20', 10);
  assert.equal(highlightWord(ten.highlight, ten.notation, ten.notes), 'die: critical success');
  assert.match(highlightHelp(ten) ?? '', /or meets its cs target/);
  assert.equal(highlightHelp(faces('1d20cs10', 'roll20', 20)), null);
});

test('a notation where no target makes a die critical does not speak of one', () => {
  const help = (notation: string): string => highlightHelp({ value: { kind: 'number', value: 1 }, highlight: 'mixed', notation, notes: [] }) ?? '';
  for (const notation of ['basic', 'fvtt', 'avrae']) assert.doesNotMatch(help(notation), /target/);
  assert.match(help('rollem'), /its c target/);
  for (const notation of ['roll20', 'rpgdiceroller']) assert.match(help(notation), /its cs target.*its cf target/);
  // The words say what the engine does with an 8 that a target takes, and that is not the highest face.
  const reads = createEngine({ notation: [roll20, rpgdiceroller, fvtt, rollem] });
  const eight = (notation: string, formula: string): Highlight => reads.roll(formula, { notation, rollDice: (dice) => dice.map(() => 8) }).highlight;
  assert.equal(eight('fvtt', '1d10cs>=8'), null);
  assert.equal(eight('roll20', '1d10cs>=8'), 'max');
  assert.equal(eight('rpgdiceroller', '1d10cs>=8'), 'max');
  assert.equal(eight('rollem', '1d10c8'), 'max');
});

test('a messy critical has words of its own, and does not speak of a die on its lowest face', () => {
  const words = ({ highlight, notation, notes }: Outcome): string | null => highlightWord(highlight, notation, notes);
  const messy = faces('hunger(2d10, 1d10)', 'roll20', 10, 5, 10);
  assert.equal(messy.highlight, 'mixed');
  assert.equal(words(messy), 'dice: messy critical');
  assert.match(highlightHelp(messy) ?? '', /^Critical success: .* Messy critical: one of the 10 is on a Hunger die\. This is about the dice/);
  assert.doesNotMatch(highlightHelp(messy) ?? '', /lowest|failure/);
  // Beside a test that fails, the roll has the two.
  const both = faces('hunger(2d10, 1d10)+hunger(1d10, 1d10)', 'roll20', 10, 5, 10, 2, 1);
  assert.equal(words(both), 'dice: critical success and failure');
  assert.match(highlightHelp(both) ?? '', /^Critical success: .* Critical failure: /);
  // The other two of `hunger` have a 10 and a 1 to show.
  assert.equal(words(faces('hunger(2d10, 1d10)', 'roll20', 10, 10, 5)), 'die: critical success');
  assert.equal(words(faces('hunger(2d10, 1d10)', 'roll20', 2, 3, 1)), 'die: critical failure');
});

test('in a list, the explanation covers the badges of the items, even when the whole list has no highlight', () => {
  const list = faces('repeat(3, 1d6)', 'roll20', 6, 1, 3);
  assert.equal(list.highlight, null);
  assert.match(highlightHelp(list) ?? '', /^Critical success: .* Critical failure: /);
  assert.doesNotMatch(highlightHelp(faces('repeat(2, 1d6)', 'roll20', 6, 3)) ?? '', /failure/);
  assert.equal(highlightHelp(faces('repeat(2, 1d6)', 'roll20', 2, 3)), null);
});

test('Dice Roller speaks of all the dice, and the narrative dice of a triumph or a despair', () => {
  const all = faces('2d6', 'obsidiandiceroller', 6, 6);
  assert.equal(highlightWord(all.highlight, all.notation, all.notes), 'all dice: critical success');
  assert.match(highlightHelp(all) ?? '', /every die that counts/);
  assert.equal(highlightHelp(faces('2d6', 'obsidiandiceroller', 6, 3)), null);

  let triumph: Outcome | null = null;
  for (let seed = 0; seed < 200 && triumph?.highlight !== 'max'; seed++) triumph = engine.roll('2y', { notation: 'narrative', random: random.seeded(seed) });
  assert.equal(highlightWord(triumph!.highlight, triumph!.notation, triumph!.notes), 'die: triumph');
  assert.match(highlightHelp(triumph!) ?? '', /^Triumph: at least one die/);
});
