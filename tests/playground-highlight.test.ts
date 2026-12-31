/**
 * The words of the highlight in the playground. They speak of the dice, and nobody can read them as the highest or
 * the lowest total. Each notation has its own rule: one critical die in Roll20, every die that counts in Dice
 * Roller, and a triumph or a despair in the narrative dice.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, obsidiandiceroller, random } from '../src/index.ts';
import type { Highlight, Outcome } from '../src/index.ts';
import { narrative, roll20 } from './external.ts';
import { highlightHelp, highlightWord } from '../playground/src/highlight.ts';

const engine = createEngine({ notation: [roll20, obsidiandiceroller, narrative] });

/** Rolls with the given faces. */
function faces(formula: string, notation: string, ...values: number[]): Outcome {
  let next = 0;
  return engine.roll(formula, { notation, rollDice: (dice) => dice.map(() => values[next++]) });
}

const HIGHLIGHTS: readonly Highlight[] = ['max', 'min', 'mixed'];
const NOTATIONS: readonly string[] = ['roll20', 'obsidiandiceroller', 'rpgdiceroller', 'basic', 'fvtt', 'narrative'];

test('no badge and no explanation says "max", "min", "highest total" or "lowest total"', () => {
  for (const notation of NOTATIONS) {
    for (const highlight of HIGHLIGHTS) {
      const word = highlightWord(highlight, notation);
      assert.match(word ?? '', /^(die|dice|all dice): /, `${notation} ${highlight}`);
      const help = highlightHelp({ value: { kind: 'number', value: 1 }, highlight, notation }) ?? '';
      assert.match(help, /This is about the dice/);
      assert.doesNotMatch(`${word} ${help}`, /\b(max|min|maximum|minimum|(highest|lowest) total)\b/i);
    }
    assert.equal(highlightWord(null, notation), null);
    assert.equal(highlightHelp({ value: { kind: 'number', value: 1 }, highlight: null, notation }), null);
  }
});

test('a total that is not the lowest nor the highest has a badge about a die', () => {
  const low = faces('4d6kh3+5', 'roll20', 1, 5, 1, 5);
  assert.equal(low.total, 16);
  assert.equal(highlightWord(low.highlight, low.notation), 'die: critical failure');
  assert.match(highlightHelp(low) ?? '', /^Critical failure: at least one kept die/);

  const both = faces('4d6kh3+5', 'roll20', 6, 1, 1, 5);
  assert.equal(highlightWord(both.highlight, both.notation), 'dice: critical success and failure');
  assert.match(highlightHelp(both) ?? '', /^Critical success: .* Critical failure: /);
});

test('a die with cs is a critical success on another face, and the explanation says so', () => {
  const ten = faces('1d20cs10', 'roll20', 10);
  assert.equal(highlightWord(ten.highlight, ten.notation), 'die: critical success');
  assert.match(highlightHelp(ten) ?? '', /or meets its cs target/);
  assert.equal(highlightHelp(faces('1d20cs10', 'roll20', 20)), null);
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
  assert.equal(highlightWord(all.highlight, all.notation), 'all dice: critical success');
  assert.match(highlightHelp(all) ?? '', /every die that counts/);
  assert.equal(highlightHelp(faces('2d6', 'obsidiandiceroller', 6, 3)), null);

  let triumph: Outcome | null = null;
  for (let seed = 0; seed < 200 && triumph?.highlight !== 'max'; seed++) triumph = engine.roll('2y', { notation: 'narrative', random: random.seeded(seed) });
  assert.equal(highlightWord(triumph!.highlight, triumph!.notation), 'die: triumph');
  assert.match(highlightHelp(triumph!) ?? '', /^Triumph: at least one die/);
});
