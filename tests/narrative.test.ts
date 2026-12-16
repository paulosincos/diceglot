/** The narrative dice of Genesys and Star Wars: reading, faces, results and limits. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { check, isNarrative, roll } from '../src/index.ts';
import type { Outcome, Resolved, RollRequest } from '../src/index.ts';
import { evaluateFormula } from '../src/evaluator/index.ts';
import { NARRATIVE_RULES, parseNarrative } from '../src/narrative/parser.ts';
import { ROLL20_RULES } from '../src/roll20/parser.ts';
import type { Node, SymbolId } from '../src/ast.ts';
import { faces, rollFormula, script } from './helpers.ts';

type SymbolsNode = Extract<Node, { type: 'symbols' }>;

const symbols = (formula: string): SymbolsNode => {
  const { node } = parseNarrative(formula);
  assert.equal(node.type, 'symbols', formula);
  return node as SymbolsNode;
};

/** Rolls narrative dice and throws what the engine throws. */
const rolled = (formula: string, request: Omit<RollRequest, 'notation'> = {}): Outcome => rollFormula(formula, request, 'narrative');

/** The tally of an outcome as `symbol count` pairs, in the order given. */
function tally(outcome: Outcome): string[] {
  assert.equal(outcome.value.kind, 'tally');
  return outcome.value.kind === 'tally' ? outcome.value.items.map((item) => `${item.symbol} ${item.count}`) : [];
}

// The faces, written here as the rules print them: S success, F failure, V advantage, A threat,
// T triumph, D despair, L light, E dark, and a dash for a blank face.
const WORD: Record<string, SymbolId> = { S: 'success', F: 'failure', V: 'advantage', A: 'threat', T: 'triumph', D: 'despair', L: 'light', E: 'dark' };

/** The dice by the formula that writes one of them, with the faces from the first to the last. */
const DICE: { name: string; formula: string; faces: string[]; sums: Record<string, number> }[] = [
  { name: 'boost', formula: '1b', faces: ['-', '-', 'VV', 'V', 'SV', 'S'], sums: { S: 2, V: 4 } },
  { name: 'setback', formula: '1k', faces: ['-', '-', 'F', 'F', 'A', 'A'], sums: { F: 2, A: 2 } },
  { name: 'ability', formula: '1g', faces: ['-', 'S', 'S', 'SS', 'V', 'V', 'SV', 'VV'], sums: { S: 5, V: 5 } },
  { name: 'difficulty', formula: '1diff', faces: ['-', 'F', 'FF', 'A', 'A', 'A', 'AA', 'FA'], sums: { F: 4, A: 6 } },
  { name: 'proficiency', formula: '1y', faces: ['-', 'S', 'S', 'SS', 'SS', 'V', 'SV', 'SV', 'SV', 'VV', 'VV', 'T'], sums: { S: 9, V: 8, T: 1 } },
  { name: 'challenge', formula: '1r', faces: ['-', 'F', 'F', 'FF', 'FF', 'A', 'A', 'FA', 'FA', 'AA', 'AA', 'D'], sums: { F: 8, A: 8, D: 1 } },
  { name: 'force', formula: '1w', faces: ['E', 'E', 'E', 'E', 'E', 'E', 'EE', 'L', 'L', 'LL', 'LL', 'LL'], sums: { E: 8, L: 8 } },
];

const expandedFace = (face: string): SymbolId[] => (face === '-' ? [] : [...face].map((letter) => WORD[letter]));

test('each die has the faces of the table, from the first to the last', () => {
  for (const die of DICE) {
    assert.deepEqual(
      symbols(die.formula).dice[0].faces,
      die.faces.map(expandedFace),
      die.name,
    );
  }
});

test('the symbols of all the faces of a die add up to the known totals', () => {
  for (const die of DICE) {
    const sums: Record<string, number> = {};
    for (const face of symbols(die.formula).dice[0].faces) {
      for (const symbol of face) {
        const letter = Object.keys(WORD).find((key) => WORD[key] === symbol) as string;
        sums[letter] = (sums[letter] ?? 0) + 1;
      }
    }
    assert.deepEqual(sums, die.sums, die.name);
  }
});

test('a scripted roll shows each face of each die, in the tally and in the breakdown', () => {
  const names: Record<string, string> = { S: 'Success', F: 'Failure', V: 'Advantage', A: 'Threat', T: 'Triumph', D: 'Despair', L: 'Light', E: 'Dark' };
  for (const die of DICE) {
    die.faces.forEach((face, index) => {
      const outcome = rolled(die.formula, { random: script(faces(die.faces.length, index + 1)) });
      // A single die: a triumph also counts as a success, and a despair as a failure.
      const counts: Record<string, number> = {};
      for (const letter of face === '-' ? '' : face) counts[letter] = (counts[letter] ?? 0) + 1;
      const expected: string[] = [];
      const net = (counts.S ?? 0) + (counts.T ?? 0) - (counts.F ?? 0) - (counts.D ?? 0);
      const adv = (counts.V ?? 0) - (counts.A ?? 0);
      if (net > 0) expected.push(`success ${net}`);
      if (net < 0) expected.push(`failure ${-net}`);
      if (adv > 0) expected.push(`advantage ${adv}`);
      if (adv < 0) expected.push(`threat ${-adv}`);
      for (const [letter, symbol] of [['T', 'triumph'], ['D', 'despair'], ['L', 'light'], ['E', 'dark']] as const) {
        if (counts[letter]) expected.push(`${symbol} ${counts[letter]}`);
      }
      assert.deepEqual(tally(outcome), expected, `${die.name} face ${index + 1}`);
      const shown =
        face === '-'
          ? '–'
          : Object.keys(names)
              .filter((letter) => counts[letter])
              .map((letter) => (counts[letter] === 1 ? names[letter] : `${counts[letter]} ${names[letter]}`))
              .join(' + ');
      assert.equal(outcome.breakdown, `[${shown}]`, `${die.name} face ${index + 1}`);
    });
  }
});

test('the first and the last face of a die are reached, and nothing past them', () => {
  for (const die of DICE) {
    const n = die.faces.length;
    for (const [value, index] of [[0, 0], [0.9999999, n - 1], [1 / n, 1]] as const) {
      const shownFace = rolled(die.formula, { random: () => value }).breakdown;
      const wanted = rolled(die.formula, { random: script(faces(n, index + 1)) }).breakdown;
      assert.equal(shownFace, wanted, `${die.name} ${value}`);
    }
  }
});

// Reading

test('the dice a formula writes', () => {
  const kinds = new Map(DICE.map((die) => [JSON.stringify(symbols(die.formula).dice[0].faces), die.name]));
  const read = (formula: string): string => symbols(formula).dice.map((die) => `${die.count} ${kinds.get(JSON.stringify(die.faces))}`).join(', ');
  assert.equal(read('2g1y1p'), '2 ability, 1 proficiency, 1 difficulty');
  assert.equal(read('GgPp'), '1 ability, 1 ability, 1 difficulty, 1 difficulty');
  assert.equal(read('3pro boo'), '3 proficiency, 1 boost');
  assert.equal(read('2g 1d'), '2 ability, 1 difficulty');
  assert.equal(read('3p'), '3 difficulty');
  assert.equal(read('1a2p'), '1 ability, 2 proficiency');
  assert.equal(read('1diff1p'), '1 difficulty, 1 proficiency');
  assert.equal(read('1sb'), '1 setback');
  assert.equal(read('2g sb'), '2 ability, 1 setback');
  assert.equal(read('1w'), '1 force');
  assert.equal(read('2g1y'), '2 ability, 1 proficiency');
  assert.equal(read('1b1k1s1r1c1w1f1y1a1g'), '1 boost, 1 setback, 1 setback, 1 challenge, 1 challenge, 1 force, 1 force, 1 proficiency, 1 ability, 1 ability');
});

test('every letter writes the die of its table, in either case', () => {
  const kind = (formula: string) => JSON.stringify(symbols(formula).dice[0].faces);
  const same = (a: string, b: string) => assert.equal(kind(`1${a}`), kind(`1${b}`), `${a} and ${b}`);
  for (const [letters, formula] of [['gGaA', 'g'], ['yY', 'y'], ['rRcC', 'r'], ['bB', 'b'], ['sSkK', 'k'], ['wWfF', 'w']] as const) {
    for (const letter of letters) same(letter, formula);
  }
});

test('p is a proficiency die when the formula has an a, a c or a d, and a difficulty die otherwise', () => {
  const difficulty = JSON.stringify(symbols('1diff').dice[0].faces);
  const proficiency = JSON.stringify(symbols('1y').dice[0].faces);
  const kinds = (formula: string): string[] => symbols(formula).dice.map((die) => (JSON.stringify(die.faces) === proficiency ? 'proficiency' : JSON.stringify(die.faces) === difficulty ? 'difficulty' : '?'));
  assert.deepEqual(kinds('3p'), ['difficulty']);
  assert.deepEqual(kinds('1g1p'), ['?', 'difficulty']);
  assert.deepEqual(kinds('1a1p'), ['?', 'proficiency']);
  assert.deepEqual(kinds('1A1P'), ['?', 'proficiency']);
  assert.deepEqual(kinds('1c1p'), ['?', 'proficiency']);
  assert.deepEqual(kinds('1C1P'), ['?', 'proficiency']);
  assert.deepEqual(kinds('1g1d1p'), ['?', 'difficulty', 'proficiency']);
  assert.deepEqual(kinds('1g1D1P'), ['?', 'difficulty', 'proficiency']);
  // A `d` inside `diff` counts too.
  assert.deepEqual(kinds('1diff1p'), ['difficulty', 'proficiency']);
  assert.deepEqual(kinds('1p1p'), ['difficulty', 'difficulty']);
});

test('the spaces are only between dice, and one at a time', () => {
  assert.equal(isNarrative('2g1y'), true);
  assert.equal(isNarrative('2g 1y'), true);
  assert.equal(isNarrative('2g  1y'), false);
  assert.equal(isNarrative(' 2g1y'), false);
  assert.equal(isNarrative('2g1y '), false);
  assert.equal(isNarrative('2 g1y'), false);
});

test('the words are read in lower case, and the longest one wins', () => {
  assert.equal(isNarrative('3pro boo'), true);
  assert.equal(isNarrative('Gg Boo'), false);
  assert.equal(isNarrative('3PRO 1b'), false);
  // `sb` is one die, not an `s` and a `b`; an upper case `S` and a `b` are two.
  assert.equal(symbols('1sb').dice.length, 1);
  assert.equal(symbols('2g sb').dice.length, 2);
  assert.equal(symbols('sbsb').dice.length, 2);
  assert.equal(symbols('Sb1g').dice.length, 3);
  assert.equal(symbols('1s1b').dice.length, 2);
  // Where `sb` cannot be the word, it is an `s` and the word that follows.
  assert.equal(symbols('sblk').dice.length, 2);
  assert.equal(symbols('sboo').dice.length, 2);
  assert.equal(isNarrative('sblk'), true);
  assert.equal(isNarrative('sboo'), true);
});

test('narrative: two dice or more, or one with its number', () => {
  for (const formula of ['2g1y1p', 'GgPpYy', '3pro boo', '2g 1d', '3p', '1a2p', '1diff1p', '1sb', '2g sb', '1w', 'gg', 'gd', 'diff1p', '10g', '0g', '0g1y', 'ad']) {
    assert.equal(isNarrative(formula), true, formula);
  }
});

test('not narrative: dice with faces, one die without a number, mixed with sums, or not only dice', () => {
  for (const formula of ['3d', 'w', '1dS', '4dF', 'd', '2d1g', '2g1y+1', 'Gg Boo', 'sb', 'g', '2', '', ' ', '1d6', '2d6+3', 'd6', '1 g', 'g1', '2g1y|roll20', '2g1y!', '1.5g', '-1g', 'pro', 'boo', 'diff', '3d 1g']) {
    assert.equal(isNarrative(formula), false, formula);
  }
});

test('the narrative reader refuses what is not narrative, with the place', () => {
  const error = (formula: string): string => {
    try {
      parseNarrative(formula);
    } catch (e) {
      if (e instanceof DiceError) return e.message;
      throw e;
    }
    return 'read';
  };
  assert.equal(error(''), 'The formula is empty.');
  assert.equal(error('w'), 'Unexpected "w" at position 1.');
  assert.equal(error('3d'), 'Unexpected "d" at position 2.');
  assert.equal(error('2g1y+1'), 'Unexpected "+" at position 5.');
  assert.equal(error('2d6'), 'Unexpected "d" at position 2.');
  assert.equal(error('2g '), 'The formula ends too early.');
  assert.equal(error('2'), 'The formula ends too early.');
  assert.equal(error('2g  1y'), 'Unexpected " " at position 4.');
  assert.equal(error('2000000000g'), '2000000000 is too large.');
  assert.deepEqual(check('2g1y', { notation: 'narrative' }), { ok: true, end: 4 });
  assert.deepEqual(check('2g 1d', { notation: 'narrative' }), { ok: true, end: 5 });
  const failed = check('2g1y+1', { notation: 'narrative' });
  assert.ok('error' in failed);
  // Narrative dice have no other notation to suggest.
  assert.equal('otherNotation' in failed, false);
  const rolledWrong = roll('3d', { notation: 'narrative' });
  assert.ok('error' in rolledWrong && !('otherNotation' in rolledWrong));
});

test('the two other notations still refuse narrative dice, and suggest nothing', () => {
  for (const formula of ['2g1y', '2g', '1w', '3pro boo', '2g1y1p']) {
    for (const notation of ['roll20', 'diceroller'] as const) {
      const result = roll(formula, { notation });
      assert.ok('error' in result, `${notation} ${formula}`);
      assert.equal('otherNotation' in result, false, `${notation} ${formula}`);
    }
  }
});

test('the tree has the rules of the Roll20 notation', () => {
  const formula = parseNarrative('2g1y');
  assert.deepEqual(formula.rules, { highlight: 'any', averageCounts: false, finite: true, countsNames: true, constantNames: false });
  // The same rules as the Roll20 notation, written again because a parser cannot import another one.
  assert.deepEqual(NARRATIVE_RULES, ROLL20_RULES);
  assert.equal(formula.end, 4);
  const node = formula.node as SymbolsNode;
  assert.deepEqual(node.cancels, [['success', 'failure'], ['advantage', 'threat']]);
  assert.deepEqual(node.counts, [['triumph', 'success'], ['despair', 'failure']]);
  assert.deepEqual(node.highlight, { max: 'triumph', min: 'despair' });
  assert.deepEqual(node.order, ['success', 'failure', 'advantage', 'threat', 'triumph', 'despair', 'light', 'dark']);
  assert.deepEqual(node.dice.map((die) => [die.start, die.end, die.count]), [[0, 2, 2], [2, 4, 1]]);
});

// Results

test('each die is one draw, from left to right', () => {
  // 2g1y: two ability dice (8 faces) and a proficiency die (12 faces).
  const outcome = rolled('2g1y', { random: script(faces(8, 4), faces(8, 7), faces(12, 12)) });
  assert.equal(outcome.breakdown, '[2 Success, Success + Advantage][Triumph]');
  assert.deepEqual(tally(outcome), ['success 4', 'advantage 1', 'triumph 1']);
  assert.equal(outcome.highlight, 'max');
  assert.deepEqual(outcome.notes, []);
  assert.equal(outcome.average, false);
  assert.throws(() => rolled('2g1y', { random: script(faces(8, 4), faces(8, 7)) }), /ran out/);
});

test('success and failure cancel out, and so do advantage and threat', () => {
  // Ability: a success and an advantage. Difficulty: a failure and two threats (face 7, AA).
  const outcome = rolled('1g1g1d', { random: script(faces(8, 7), faces(8, 3), faces(8, 7)) });
  assert.equal(outcome.breakdown, '[Success + Advantage][Success][2 Threat]');
  assert.deepEqual(tally(outcome), ['success 2', 'threat 1']);
  // What cancels out is not shown: failure beats success, and threat beats advantage.
  const failing = rolled('1g2diff', { random: script(faces(8, 2), faces(8, 3), faces(8, 8)) });
  assert.deepEqual(tally(failing), ['failure 2', 'threat 1']);
});

test('everything cancelled shows nothing', () => {
  const outcome = rolled('1g1d', { random: script(faces(8, 2), faces(8, 2)) });
  assert.deepEqual(tally(outcome), []);
  assert.equal(outcome.breakdown, '[Success][Failure]');
  assert.equal(outcome.value.kind, 'tally');
  assert.equal(outcome.highlight, null);
  // Only blank faces, and no dice at all.
  assert.deepEqual(tally(rolled('1g', { random: () => 0 })), []);
  assert.deepEqual(tally(rolled('0g')), []);
});

test('a triumph also counts as a success, and a despair as a failure', () => {
  // A triumph is a success, against three failures: the failures win by two.
  const outcome = rolled('1y2diff', { random: script(faces(12, 12), faces(8, 3), faces(8, 2)) });
  assert.equal(outcome.breakdown, '[Triumph][2 Failure, Failure]');
  assert.deepEqual(tally(outcome), ['failure 2', 'triumph 1']);
  assert.equal(outcome.highlight, 'max');
  // Two triumphs, no failures.
  assert.deepEqual(tally(rolled('2y', { random: script(faces(12, 12), faces(12, 12)) })), ['success 2', 'triumph 2']);
  // A despair counts as a failure and cancels a success.
  assert.deepEqual(tally(rolled('1y1r', { random: script(faces(12, 4), faces(12, 12)) })), ['success 1', 'despair 1']);
});

test('a triumph and a despair together give the mixed highlight, and each alone its own', () => {
  const triumph = rolled('1y1d', { random: script(faces(12, 12), faces(8, 1)) });
  assert.equal(triumph.highlight, 'max');
  const despair = rolled('1r1g', { random: script(faces(12, 12), faces(8, 1)) });
  assert.equal(despair.highlight, 'min');
  const both = rolled('1y1r', { random: script(faces(12, 12), faces(12, 12)) });
  assert.equal(both.highlight, 'mixed');
  assert.deepEqual(tally(both), ['triumph 1', 'despair 1']);
  // An ordinary success gives no highlight.
  assert.equal(rolled('1y', { random: script(faces(12, 2)) }).highlight, null);
  // The highlight is of what was rolled, and not of what is left.
  const cancelled = rolled('1y3diff', { random: script(faces(12, 12), faces(8, 3), faces(8, 3), faces(8, 3)) });
  assert.equal(cancelled.highlight, 'max');
});

test('only the force: light and dark do not cancel each other', () => {
  const outcome = rolled('2w', { random: script(faces(12, 8), faces(12, 7)) });
  assert.deepEqual(tally(outcome), ['light 1', 'dark 2']);
  assert.equal(outcome.breakdown, '[Light, 2 Dark]');
  assert.equal(outcome.highlight, null);
  assert.deepEqual(tally(rolled('3w', { random: script(faces(12, 10), faces(12, 11), faces(12, 12)) })), ['light 6']);
});

test('the breakdown puts the faces where the dice were written, and keeps the spaces', () => {
  assert.equal(rolled('3pro boo', { random: script(faces(12, 1), faces(12, 12), faces(12, 6), faces(6, 3)) }).breakdown, '[–, Triumph, Advantage] [2 Advantage]');
  assert.equal(rolled('0g').breakdown, '[]');
  assert.equal(rolled('0g1y', { random: script(faces(12, 2)) }).breakdown, '[][Success]');
  assert.equal(rolled('GgPp', { random: () => 0 }).breakdown, '[–][–][–][–]');
});

test('the symbols are named by the request, and the tally keeps its codes', () => {
  const symbolName = (symbol: string): string => `<${symbol}>`;
  const outcome = rolled('1g1y', { random: script(faces(8, 7), faces(12, 12)), symbolName });
  assert.equal(outcome.breakdown, '[<success> + <advantage>][<triumph>]');
  assert.deepEqual(tally(outcome), ['success 2', 'advantage 1', 'triumph 1']);
});

test('a single die with a number rolls, and the others of the same die are separate draws', () => {
  const outcome = rolled('3w', { random: script(faces(12, 1), faces(12, 7), faces(12, 12)) });
  assert.equal(outcome.breakdown, '[Dark, 2 Dark, 2 Light]');
  assert.deepEqual(tally(outcome), ['light 2', 'dark 3']);
});

// Limits, the average and names

test('the limit of 10,000 dice is checked before any die is drawn', () => {
  let draws = 0;
  const counting = () => {
    draws++;
    return 0;
  };
  assert.throws(() => rolled('10001g', { random: counting }), { message: 'That is more than 10000 dice.' });
  assert.throws(() => rolled('5000g5000y1b', { random: counting }), { message: 'That is more than 10000 dice.' });
  assert.equal(draws, 0);
  rolled('10000g', { random: counting });
  assert.equal(draws, 10000);
});

test('the dice count toward the limit of the formula that uses them by name', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'pericia' ? { formula: '9000g', notation: 'narrative' } : undefined);
  assert.throws(() => rollFormula('repeat(2, pericia)', { resolve, random: () => 0 }), { message: 'That is more than 10000 dice.' });
});

test('the average is not available for narrative dice', () => {
  for (const formula of ['2g1y', '0g', '1w']) {
    assert.throws(() => rolled(formula, { average: true }), { message: 'The average is not available for narrative dice.' }, formula);
  }
  const result = roll('2g1y', { notation: 'narrative', average: true });
  assert.ok('error' in result && result.error.code === 'averageSymbols');
});

test('a narrative saved formula is a result on its own, a list in repeat, and an error in a sum', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'pericia' ? { formula: '2g1y', notation: 'narrative' } : undefined);
  const single = rollFormula('pericia', { resolve, random: script(faces(8, 4), faces(8, 4), faces(12, 12)) });
  assert.deepEqual(tally(single), ['success 5', 'triumph 1']);
  assert.equal(single.breakdown, '[2 Success, 2 Success][Triumph]');
  assert.equal(single.highlight, 'max');
  // Three rolls of three dice: a triumph, only blank faces, and two successes with advantages.
  const three = script(faces(8, 4), faces(8, 4), faces(12, 12), faces(8, 1), faces(8, 1), faces(12, 1), faces(8, 7), faces(8, 7), faces(12, 5));
  const list = rollFormula('repeat(3, pericia)', { resolve, random: three });
  assert.equal(list.value.kind, 'list');
  if (list.value.kind === 'list') {
    assert.equal(list.value.items.length, 3);
    assert.deepEqual(list.value.items.map((item) => item.value.kind), ['tally', 'tally', 'tally']);
    assert.deepEqual(list.value.items.map((item) => item.highlight), ['max', null, null]);
  }
  assert.equal(list.highlight, null);
  const notNumber = { message: 'This result is not a number and cannot be used here.' };
  assert.throws(() => rollFormula('pericia+1', { resolve, random: () => 0 }), notNumber);
  assert.throws(() => rollFormula('2*pericia', { resolve, random: () => 0 }), notNumber);
  assert.throws(() => rollFormula('{pericia, 1d6}kh1', { resolve, random: () => 0 }), notNumber);
});

test('a narrative saved formula with an error shows the saved formula', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'ruim' ? { formula: '2g1y+1', notation: 'narrative' } : undefined);
  assert.throws(() => rollFormula('repeat(2, ruim)', { resolve }), { message: 'Saved formula "ruim": Unexpected "+" at position 5.' });
});

test('the evaluator knows no game: it rolls any tree of symbols it is given', () => {
  // Two dice with two faces each; light and dark cancel, and a dark counts as a despair.
  const node: Node = {
    type: 'symbols',
    start: 0,
    end: 2,
    dice: [{ start: 0, end: 2, count: 3, faces: [['light'], ['dark', 'dark']] }],
    cancels: [['light', 'dark']],
    counts: [['dark', 'despair']],
    highlight: { max: 'light', min: 'despair' },
    order: ['light', 'dark', 'despair'],
  };
  const formula = { node, end: 2, rules: parseNarrative('2g').rules };
  const read = (): never => {
    throw new Error('Nothing is read here.');
  };
  // Faces: the first, the second, the second: one light against four dark.
  const outcome = evaluateFormula(formula, '3x', { random: script(faces(2, 1), faces(2, 2), faces(2, 2)) }, read);
  assert.deepEqual(tally(outcome), ['dark 3', 'despair 4']);
  assert.equal(outcome.breakdown, '[Light, 2 Dark, 2 Dark]');
  // The highlight looks at what was rolled: a light, and no despair, which was only counted.
  assert.equal(outcome.highlight, 'max');
});
