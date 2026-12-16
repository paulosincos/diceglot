/**
 * The facade that runs the notation it is given, and the link between the two
 * notations when a saved formula of one is used by name in the other.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { check, reviewFormula, roll } from '../src/index.ts';
import type { Notation, Outcome, Resolved, RollRequest } from '../src/index.ts';
import { createRegistry } from '../src/functions/registry.ts';
import { english, faces, ranged, script } from './helpers.ts';

// The facade runs the notation it is given

/** A saved formula is written `formula|notation`; without a notation, the Roll20 one reads it. */
const names = (saved: Record<string, string | number>) => {
  return (name: string): Resolved | undefined => {
    const found = Object.prototype.hasOwnProperty.call(saved, name) ? saved[name] : undefined;
    if (typeof found !== 'string') return found;
    const at = found.lastIndexOf('|');
    return at < 0 ? { formula: found, notation: 'roll20' } : { formula: found.slice(0, at), notation: found.slice(at + 1) as Notation };
  };
};

const request = (notation: Notation, extra: Partial<RollRequest> = {}): RollRequest => ({ notation, ...extra });

function rolled(formula: string, req: RollRequest): Outcome {
  const result = roll(formula, req);
  assert.ok('outcome' in result, 'error' in result ? result.error.text : '');
  return result.outcome;
}

function failed(formula: string, req: RollRequest): string {
  const result = roll(formula, req);
  assert.ok('error' in result, `${formula} should fail`);
  return result.error.text;
}

const total = (outcome: Outcome): unknown => (outcome.value.kind === 'number' ? outcome.value.value : outcome.value);

test('a formula only the other notation reads gives the error of the chosen one, never a fallback', () => {
  // `3d` is a die of 100 faces in the Dice Roller notation only; `repeat(...)` and `**` belong to the Roll20 one.
  assert.ok('outcome' in roll('3d', request('diceroller', { random: () => 0 })));
  assert.ok('error' in roll('3d', request('roll20')));
  assert.ok('error' in roll('repeat(2, 1d6)', request('diceroller')));
  assert.ok('outcome' in roll('repeat(2, 1d6)', request('roll20')));
  assert.ok('error' in check('3d', request('roll20')));
  assert.ok('ok' in check('3d', request('diceroller')));
  assert.ok('error' in check('2**3d6x', request('diceroller')));
});

test('the Roll20 notation suggests the Dice Roller one when it reads a formula with dice', () => {
  const plain = check('3d', request('roll20'));
  assert.ok('error' in plain && plain.otherNotation === 'diceroller' && plain.error.text.length > 0);
  // The message is only the failure: the suggestion is a field, never part of the text.
  assert.ok(!plain.error.text.includes('diceroller'));
  const rolling = roll('3d', request('roll20'));
  assert.ok('error' in rolling && rolling.otherNotation === 'diceroller');
  assert.deepEqual(check('3d', request('roll20')), roll('3d', request('roll20')));
});

test('there is no suggestion when the other notation cannot read it, or the formula has no dice or function', () => {
  const both = roll('2d', request('roll20'));
  assert.ok('error' in both && both.otherNotation === 'diceroller', 'the Dice Roller notation reads 2d');
  // Neither reads it.
  const neither = check('2d6+', request('roll20'));
  assert.ok('error' in neither && !('otherNotation' in neither));
  // The Dice Roller notation reads 2^3, but it has no dice.
  const power = check('2^3', request('roll20'));
  assert.ok('error' in power && !('otherNotation' in power));
  // A dice term deep in the tree counts.
  const deep = check('(2+3d)*2', request('roll20'));
  assert.ok('error' in deep && deep.otherNotation === 'diceroller');
});

test('the Dice Roller notation suggests the Roll20 one when it reads a formula with a die or a function', () => {
  // A function, and a die inside a group: only the Roll20 notation reads them.
  const call = check('repeat(2, 1d6)', request('diceroller'));
  assert.ok('error' in call && call.otherNotation === 'roll20');
  const group = roll('{1d6, 1d8}kh1', request('diceroller'));
  assert.ok('error' in group && group.otherNotation === 'roll20');
  // A formula neither notation reads has no suggestion.
  const neither = check('2d6+', request('diceroller'));
  assert.ok('error' in neither && !('otherNotation' in neither));
});

test('a saved formula used by name never gets the suggestion, and a runtime error neither', () => {
  const saved = names({ ruim: '3d|roll20' });
  const result = roll('ruim', request('roll20', { resolve: saved }));
  assert.ok('error' in result && !('otherNotation' in result));
  assert.equal(result.error.text, english('error.savedFormula', { name: 'ruim', message: (check('3d', request('roll20')) as { error: { text: string } }).error.text }));
  const runtime = roll('1/0', request('roll20'));
  assert.ok('error' in runtime && !('otherNotation' in runtime));
});

test('check gives where the formula ends in the Roll20 notation, and its length in the Dice Roller one', () => {
  assert.deepEqual(check('1d20 Iniciativa', request('roll20')), { ok: true, end: 4 });
  assert.deepEqual(check('2d6+3', request('roll20')), { ok: true, end: 5 });
  assert.deepEqual(check('2d6+3', request('diceroller')), { ok: true, end: 5 });
});

test('the request carries the functions of the Roll20 notation', () => {
  const none = createRegistry([]);
  assert.ok('error' in check('max(1, 2)', request('roll20', { functions: none })));
  assert.ok('ok' in check('max(1, 2)', request('roll20')));
  assert.ok('error' in roll('max(1, 2)', request('roll20', { functions: none })));
});

test('the Dice Roller notation still gives the same outcome through the facade', () => {
  const outcome = rolled('2d6+3', request('diceroller', { random: script(faces(6, 3, 4)) }));
  assert.deepEqual(outcome.value, { kind: 'number', value: 10 });
  assert.equal(outcome.breakdown, '[3, 4]+3');
  assert.equal(outcome.highlight, null);
  assert.equal(rolled('1d20', request('diceroller', { random: script(faces(20, 20)) })).highlight, 'max');
  assert.equal(rolled('1d20', request('diceroller', { random: script(faces(20, 1)) })).highlight, 'min');
});

test('an { error } from resolve is a saved formula error in both notations', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'ruim' ? { error: 'Nope.' } : undefined);
  const expected = english('error.savedFormula', { name: 'ruim', message: 'Nope.' });
  assert.equal(failed('ruim+1', request('roll20', { resolve })), expected);
  assert.equal(failed('ruim+1', request('diceroller', { resolve })), expected);
});

// Names between notations: the table of the design

const saved = {
  velho: '1d6!|diceroller',
  soma: '1d6+1|diceroller',
  novo: '{2d6}kh1|roll20',
  lista: 'repeat(2, 1d6)|roll20',
  a: 'b|diceroller',
  b: 'a|roll20',
};

test('Roll20 → Dice Roller: velho+1 keeps the explosion mark and the sum', () => {
  const outcome = rolled('velho+1', request('roll20', { resolve: names(saved), random: script(faces(6, 6, 4)) }));
  assert.equal(total(outcome), 11);
  assert.equal(outcome.breakdown, '[6!, 4]+1');
  // The one tree and the one evaluator: the exploded 6 is a natural maximum, so the highlight is on.
  assert.equal(outcome.highlight, 'max');
});

test('Roll20 → Dice Roller: a calculation goes in parentheses unless it stands alone', () => {
  const resolve = names(saved);
  const doubled = rolled('soma*2', request('roll20', { resolve, random: script(faces(6, 3)) }));
  assert.equal(total(doubled), 8);
  assert.equal(doubled.breakdown, '([3]+1)*2');
  const alone = rolled('soma', request('roll20', { resolve, random: script(faces(6, 3)) }));
  assert.equal(total(alone), 4);
  assert.equal(alone.breakdown, '[3]+1');
  assert.equal(rolled('-soma', request('roll20', { resolve, random: script(faces(6, 3)) })).breakdown, '-([3]+1)');
});

test('Roll20 → Dice Roller: the Dice Roller value has dice of its own, so wild finds the natural face', () => {
  const outcome = rolled('wild(velho, 1d6!)', request('roll20', { resolve: names(saved), random: script(faces(6, 5, 2, 3, 4)) }));
  assert.equal(total(outcome), 5);
  assert.equal(outcome.breakdown, 'wild([5], [2d])');
});

test('Roll20 → Dice Roller: the highlight of the Dice Roller roll enters like the one of a function, and the notes join the roll', () => {
  const resolve = names({ vinte: '1d20|diceroller', stunt: '1dS|diceroller' });
  assert.equal(rolled('vinte+1', request('roll20', { resolve, random: script(faces(20, 20)) })).highlight, 'max');
  assert.equal(rolled('vinte+1', request('roll20', { resolve, random: script(faces(20, 1)) })).highlight, 'min');
  assert.equal(rolled('vinte+1', request('roll20', { resolve, random: script(faces(20, 7)) })).highlight, null);
  // Without a highlight of its own, the other dice of the formula keep theirs.
  assert.equal(rolled('soma+1d20', request('roll20', { resolve: names(saved), random: script(faces(6, 3), faces(20, 20)) })).highlight, 'max');
  const stunt = rolled('stunt+1', request('roll20', { resolve, random: script(faces(6, 4, 2, 4)) }));
  assert.deepEqual(stunt.notes.map((note) => note.text), [english('result.stuntPoints', { points: 4 })]);
  assert.equal(total(stunt), 11);
});

test('Roll20 → Dice Roller: the average and the errors of the Dice Roller notation pass through', () => {
  const resolve = names({ ...saved, zero: '1/0|diceroller', rotto: '1d|diceroller', nada: '3x|diceroller' });
  assert.equal(total(rolled('soma', request('roll20', { resolve, average: true }))), 4.5);
  assert.equal(failed('zero', request('roll20', { resolve })), english('error.divZero'));
  assert.ok(failed('nada', request('roll20', { resolve })).startsWith(english('error.savedFormula', { name: 'nada', message: '' })));
});

test('Dice Roller → Roll20: a saved formula of the Roll20 notation comes back as a number', () => {
  const outcome = rolled('novo+1', request('diceroller', { resolve: names(saved), random: script(faces(6, 2, 5)) }));
  assert.equal(total(outcome), 6);
  assert.equal(outcome.breakdown, '({[2d, 5]})+1');
});

test('Dice Roller → Roll20: a list or a text is not a number, and the errors are readable', () => {
  const resolve = names({ ...saved, quebra: '2d|roll20', zero: '1/0|roll20' });
  // A list now pairs with the number, as it does in the Roll20 notation.
  const list = rolled('lista+1', request('diceroller', { resolve, random: script(faces(6, 2, 5)) }));
  assert.deepEqual(list.value.kind === 'list' ? list.value.items.map((i) => i.value) : [], [
    { kind: 'number', value: 3 },
    { kind: 'number', value: 6 },
  ]);
  assert.ok(failed('quebra+1', request('diceroller', { resolve })).startsWith(english('error.savedFormula', { name: 'quebra', message: '' })));
  assert.equal(failed('zero+1', request('diceroller', { resolve })), english('error.divZero'));
});

test('Roll20 → Roll20: a saved formula can give a list, and a number pairs with every result', () => {
  const resolve = names(saved);
  const outcome = rolled('lista', request('roll20', { resolve, random: script(faces(6, 2, 5)) }));
  assert.equal(outcome.value.kind, 'list');
  // A list with a number is fine: the number pairs with every result.
  const plus = rolled('lista+1', request('roll20', { resolve, random: script(faces(6, 2, 5)) }));
  assert.deepEqual(plus.value.kind === 'list' ? plus.value.items.map((i) => i.value) : [], [
    { kind: 'number', value: 3 },
    { kind: 'number', value: 6 },
  ]);
});

test('the cycle a → b → a, across the notations, stops with a self reference', () => {
  const resolve = names(saved);
  const selfRef = (error: string) => error === english('error.selfRef', { name: 'a' }) || error === english('error.selfRef', { name: 'b' });
  for (const notation of ['roll20', 'diceroller'] as const) {
    for (const name of ['a', 'b']) assert.ok(selfRef(failed(name, request(notation, { resolve }))), `${name} from ${notation}`);
  }
});

// The depth is shared: every name and every passage counts

/** n1 … n11, alternating the notations; the last one is the number 5. */
function chain(first: Notation): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 1; i <= 11; i++) {
    const notation: Notation = (i % 2 === 1) === (first === 'diceroller') ? 'diceroller' : 'roll20';
    out[`n${i}`] = `${i === 11 ? '5' : `n${i + 1}`}|${notation}`;
  }
  return out;
}

test('ten names across the two notations are fine, and the eleventh is a self reference', () => {
  const resolve = names(chain('diceroller'));
  assert.equal(total(rolled('n2', request('roll20', { resolve }))), 5);
  assert.equal(failed('n1', request('roll20', { resolve })), english('error.selfRef', { name: 'n11' }));
  assert.equal(total(rolled('n3', request('roll20', { resolve }))), 5);
});

test('the same chain from the Dice Roller notation counts each passage', () => {
  const resolve = names(chain('diceroller'));
  // n11 is the eleventh passage: it is a self reference, as it is from the Roll20 notation.
  assert.equal(failed('n1', request('diceroller', { resolve })), english('error.selfRef', { name: 'n11' }));
  assert.equal(total(rolled('n2', request('diceroller', { resolve }))), 5);
  // n11 calls n1 again: a loop through both notations.
  const loop = failed('n1', request('diceroller', { resolve: names({ ...chain('diceroller'), n11: 'n1|diceroller' }) }));
  assert.equal(loop, english('error.selfRef', { name: loop.match(/n\d+/)?.[0] ?? '' }));
});

// The dice of both notations count toward the same limit

const always = (value: number) => () => value;

test('the limit of dice adds up the dice of the two notations', () => {
  const resolve = names({ dr: '5000d6|diceroller', novo: '5000d6|roll20' });
  // 4999 dice, the name (1) and 5000 dice of the other notation: exactly 10,000.
  assert.equal(total(rolled('4999d1+dr', request('roll20', { resolve, random: always(0) }))), 4999 + 5000);
  assert.equal(failed('5000d6+dr', request('roll20', { resolve, random: always(0) })), english('error.tooManyDice', { max: 10_000 }));
  assert.equal(total(rolled('4999d1+novo', request('diceroller', { resolve, random: always(0) }))), 4999 + 5000);
  // The Dice Roller notation does not count the name as a die, so 5000 dice plus `novo` is exactly 10,000 and rolls; one more die is too many.
  assert.equal(total(rolled('5000d6+novo', request('diceroller', { resolve, random: always(0) }))), 5000 + 5000);
  assert.equal(failed('5001d6+novo', request('diceroller', { resolve, random: always(0) })), english('error.tooManyDice', { max: 10_000 }));
  // Each alone is within the limit.
  assert.equal(total(rolled('dr', request('roll20', { resolve, random: always(0) }))), 5000);
  assert.equal(total(rolled('novo', request('diceroller', { resolve, random: always(0) }))), 5000);
});

test('the dice of the Dice Roller notation are counted as it draws them, explosions included', () => {
  const resolve = names({ explode: '1d6!|diceroller' });
  // The name (1), one die and its explosion: 3 draws.
  const sixes = always(0.99);
  assert.equal(total(rolled('9997d1+explode', request('roll20', { resolve, random: sixes }))), 9997 + 12);
  assert.equal(failed('9998d1+explode', request('roll20', { resolve, random: sixes })), english('error.tooManyDice', { max: 10_000 }));
});

test('two saved formulas that call each other across notations also stop at the limit of dice', () => {
  // Each name counts as a die, so a long chain of names cannot loop forever even when the depth is not what stops it.
  const resolve = names({ muitos: '4000d6+muitos2|roll20', muitos2: '4000d6+muitos3|diceroller', muitos3: '4000d6|roll20' });
  assert.equal(failed('muitos', request('roll20', { resolve, random: always(0) })), english('error.tooManyDice', { max: 10_000 }));
});

// The Roll20 notation through the facade: what the first measurement of the tests found loose

const roll20 = (formula: string, random: () => number, extra: Partial<RollRequest> = {}): Outcome => rolled(formula, request('roll20', { random, ...extra }));
const oneNumber = (outcome: Outcome): { total: unknown; breakdown: string } => ({ total: total(outcome), breakdown: outcome.breakdown });

test('a target that starts with a point counts, and k and d alone work on one die', () => {
  const dice = () => script(faces(6, 4, 3, 1, 5));
  assert.deepEqual(oneNumber(roll20('3d6>.5', script(faces(6, 4, 3, 1)))), { total: 3, breakdown: '[4*, 3*, 1*]' });
  assert.deepEqual(oneNumber(roll20('4d6k', dice())), { total: 5, breakdown: '[4d, 3d, 1d, 5]' });
  assert.deepEqual(oneNumber(roll20('4d6d', dice())), { total: 12, breakdown: '[4, 3, 1d, 5]' });
  assert.deepEqual(oneNumber(roll20('4d6k', dice())), oneNumber(roll20('4d6kh1', dice())));
  assert.deepEqual(oneNumber(roll20('4d6d', dice())), oneNumber(roll20('4d6dl1', dice())));
});

test('the text after a separator stays out of the roll', () => {
  assert.deepEqual(oneNumber(roll20('1d6, ', script(faces(6, 4)))), { total: 4, breakdown: '[4],' });
});

test('the targets of a match and of a success roll in the order they were written, whichever comes first', () => {
  const dice = faces(6, 4, 4, 1, 5, 2);
  // The first target takes the 0.99 and the second the 0: a 1d4 of 4 and a 1d6 of 1, or the 1d6 of 6 and the 1d4 of 1.
  const match = oneNumber(roll20('5d6m2>(1d4)>(1d6)', script(dice, [0.99, 0])));
  assert.deepEqual(match, oneNumber(roll20('5d6m2>4>1', script(dice))));
  assert.notDeepEqual(match, oneNumber(roll20('5d6m2>1>6', script(dice))));
  const success = oneNumber(roll20('5d6>(1d6)m2>(1d4)', script(dice, [0.99, 0])));
  assert.deepEqual(success, oneNumber(roll20('5d6>6m2>1', script(dice))));
  assert.notDeepEqual(success, oneNumber(roll20('5d6>1m2>4', script(dice))));
});

test('a sum of two functions is mixed when one is at its highest and the other at its lowest', () => {
  const both = roll20('max(1d20)+max(1d20)', script(faces(20, 20, 1)));
  assert.equal(both.highlight, 'mixed');
  assert.equal(roll20('floor(1d20)+floor(1d20)', script(faces(20, 20, 1))).highlight, 'mixed');
  assert.equal(roll20('max(1d20)+max(1d20)', script(faces(20, 20, 20))).highlight, 'max');
  assert.equal(roll20('max(1d20)+max(1d20)', script(faces(20, 1, 1))).highlight, 'min');
  assert.equal(roll20('max(1d20)+max(1d20)', script(faces(20, 7, 1))).highlight, 'min');
  assert.equal(roll20('max(1d20)+max(1d20)', script(faces(20, 7, 8))).highlight, null);
});

test('a saved formula of the Roll20 notation keeps its parentheses in the breakdown unless it stands alone', () => {
  const resolve = names({ x: '2d6+1|roll20', fixo: '2+3|roll20', um: '1d6|roll20', neg: '-1d6|roll20' });
  const dice = () => script(faces(6, 3, 4));
  assert.deepEqual(oneNumber(roll20('x', dice(), { resolve })), { total: 8, breakdown: '[3, 4]+1' });
  assert.deepEqual(oneNumber(roll20('x*2', dice(), { resolve })), { total: 16, breakdown: '([3, 4]+1)*2' });
  assert.deepEqual(oneNumber(roll20('-x', dice(), { resolve })), { total: -8, breakdown: '-([3, 4]+1)' });
  assert.deepEqual(oneNumber(roll20('fixo*2', dice(), { resolve })), { total: 10, breakdown: '(2+3)*2' });
  assert.deepEqual(oneNumber(roll20('um*2', dice(), { resolve })), { total: 6, breakdown: '[3]*2' });
  assert.deepEqual(oneNumber(roll20('neg*2', dice(), { resolve })), { total: -6, breakdown: '(-[3])*2' });
});

test('a die with explosions inside each stays one item, with the highlight of its own faces', () => {
  const items = (formula: string, ...values: number[]) => {
    const outcome = roll20(formula, script(faces(6, ...values)));
    assert.ok(outcome.value.kind === 'list');
    return { breakdown: outcome.breakdown, items: outcome.value.items.map((i) => [i.value, i.highlight]) };
  };
  assert.deepEqual(items('each(3d6!)', 6, 2, 3, 1), {
    breakdown: 'each([6!, 2, 3, 1])',
    items: [[{ kind: 'number', value: 8 }, 'max'], [{ kind: 'number', value: 3 }, null], [{ kind: 'number', value: 1 }, 'min']],
  });
  assert.deepEqual(items('each(3d6!!)', 6, 2, 3, 1), {
    breakdown: 'each([8!, 3, 1])',
    items: [[{ kind: 'number', value: 8 }, null], [{ kind: 'number', value: 3 }, null], [{ kind: 'number', value: 1 }, 'min']],
  });
  assert.deepEqual(items('each(3d6!p)', 6, 2, 3, 1), {
    breakdown: 'each([6!, 1, 3, 1])',
    items: [[{ kind: 'number', value: 7 }, 'mixed'], [{ kind: 'number', value: 3 }, null], [{ kind: 'number', value: 1 }, 'min']],
  });
  assert.deepEqual(items('each(2d6!s)', 6, 2, 3, 1), {
    breakdown: 'each([2, 3, 6!])',
    items: [[{ kind: 'number', value: 8 }, 'max'], [{ kind: 'number', value: 3 }, null]],
  });
});

test('the highlight of two functions joins as a table: only a max, only a min, or both make it mixed', () => {
  const states = {
    none: ['floor(1d20)', faces(20, 10)],
    max: ['floor(1d20)', faces(20, 20)],
    min: ['floor(1d20)', faces(20, 1)],
    mixed: ['floor(2d20cs20cf1)', faces(20, 20, 1)],
  } as const;
  for (const [a, [fa, da]] of Object.entries(states)) {
    for (const [b, [fb, db]] of Object.entries(states)) {
      const high = a === 'max' || a === 'mixed' || b === 'max' || b === 'mixed';
      const low = a === 'min' || a === 'mixed' || b === 'min' || b === 'mixed';
      const expected = high && low ? 'mixed' : high ? 'max' : low ? 'min' : null;
      assert.equal(roll20(`${fa}+${fb}`, script(da, db)).highlight, expected, `${a} and ${b}`);
    }
  }
});

test('the items of a list keep the highlight a function gave them', () => {
  const highlights = (formula: string) => {
    const outcome = roll20(formula, script(faces(20, 20), faces(6, 3)));
    assert.ok(outcome.value.kind === 'list');
    return outcome.value.items.map((i) => i.highlight);
  };
  assert.deepEqual(highlights('each({max(1d20), 1d6})'), ['max', null]);
  assert.deepEqual(highlights('each({floor(1d20), 2})'), ['max', null]);
});

test('among equal dice the first written is kept first, dropped first and sorted first', () => {
  const same = (formula: string, ...values: number[]) => oneNumber(roll20(formula, script(faces(6, ...values)))).breakdown;
  assert.equal(same('4d6kh2', 3, 3, 3, 3), '[3, 3, 3d, 3d]');
  assert.equal(same('4d6kl2', 3, 3, 3, 3), '[3, 3, 3d, 3d]');
  assert.equal(same('4d6dh2', 3, 3, 3, 3), '[3d, 3d, 3, 3]');
  assert.equal(same('4d6dl2', 3, 3, 3, 3), '[3d, 3d, 3, 3]');
  assert.equal(same('4d6r1kh2', 3, 1, 3, 3, 3), '[3, 3r, 3d, 3d]');
  assert.equal(same('4d6r1dl2', 3, 1, 3, 3, 3), '[3d, 3rd, 3, 3]');
  assert.equal(same('4d6r1s', 3, 1, 3, 3, 3), '[3, 3r, 3, 3]');
  assert.equal(same('4d6r1sd', 3, 1, 3, 3, 3), '[3, 3r, 3, 3]');
});

test('the limit of dice is reached exactly at 10,000, and every saved formula used counts as one', () => {
  const resolve = names({ x: '1+1|roll20' });
  assert.equal(total(roll20('9999d1+x', () => 0, { resolve })), 9999 + 2);
  assert.equal(failed('10000d1+x', request('roll20', { resolve, random: () => 0 })), english('error.tooManyDice', { max: 10_000 }));
  assert.equal(total(roll20('10000d1', () => 0)), 10_000);
  assert.equal(failed('10001d1', request('roll20', { random: () => 0 })), english('error.tooManyDice', { max: 10_000 }));
});

test('the Dice Roller notation through the facade reads the fields of the note, and refuses an unknown name', () => {
  const resolve = names({ dex: 3, ataque: '1d20+5|diceroller' });
  assert.equal(total(rolled('dex+1', request('diceroller', { resolve }))), 4);
  assert.equal(total(rolled('ataque+dex', request('diceroller', { resolve, random: script(faces(20, 7)) }))), 15);
  assert.equal(failed('nada', request('diceroller', { resolve })), english('error.unknownName', { name: 'nada' }));
});

test('a saved formula that is already in parentheses does not get a second pair', () => {
  const resolve = names({ fixo: '(2+3)|roll20', um: '(1d6)|roll20', dois: '(1d6+1d6)|roll20' });
  assert.deepEqual(oneNumber(roll20('fixo*2', script(), { resolve })), { total: 10, breakdown: '(2+3)*2' });
  assert.deepEqual(oneNumber(roll20('um*2', script(faces(6, 3)), { resolve })), { total: 6, breakdown: '([3])*2' });
  assert.deepEqual(oneNumber(roll20('dois*2', script(faces(6, 3, 4)), { resolve })), { total: 14, breakdown: '([3]+[4])*2' });
});

test('a calculation function keeps the labels of the results it was given', () => {
  const labels = (formula: string) => {
    const outcome = roll20(formula, script(faces(20, 10), faces(6, 3, 4)));
    assert.ok(outcome.value.kind === 'list');
    return outcome.value.items.map((item) => [item.label, item.value]);
  };
  const expected = [
    ['Atk', { kind: 'number', value: 10 }],
    ['Dano', { kind: 'number', value: 7 }],
  ];
  assert.deepEqual(labels('floor(each({1d20[Atk], 2d6[Dano]}))'), expected);
  assert.deepEqual(labels('each({floor(1d20[Atk]), ceil(2d6[Dano])})'), expected);
});

test('k and d on a group without a number keep the highest and drop the lowest one', () => {
  const group = (suffix: string) => oneNumber(roll20(`{1d6, 1d8, 1d4}${suffix}`, script(faces(6, 4), faces(8, 7), faces(4, 2))));
  assert.deepEqual(group('k'), { total: 7, breakdown: '{[4d], [7], [2d]}' });
  assert.deepEqual(group('kh'), { total: 7, breakdown: '{[4d], [7], [2d]}' });
  assert.deepEqual(group('kl'), { total: 2, breakdown: '{[4d], [7d], [2]}' });
  assert.deepEqual(group('d'), { total: 11, breakdown: '{[4], [7], [2d]}' });
  assert.deepEqual(group('dl'), { total: 11, breakdown: '{[4], [7], [2d]}' });
  assert.deepEqual(group('dh'), { total: 6, breakdown: '{[4], [7d], [2]}' });
});

test('a saved calculation with a function in it still goes in parentheses', () => {
  const resolve = names({ a: 'max(1d6, 2)+1|roll20', b: '1+max(1d6, 2)|roll20', c: 'floor(1d6)+floor(1d6)|roll20' });
  assert.deepEqual(oneNumber(roll20('a*2', script(faces(6, 3)), { resolve })), { total: 8, breakdown: '(max([3], 2)+1)*2' });
  assert.deepEqual(oneNumber(roll20('b*2', script(faces(6, 3)), { resolve })), { total: 8, breakdown: '(1+max([3], 2))*2' });
  assert.deepEqual(oneNumber(roll20('c*2', script(faces(6, 3, 4)), { resolve })), { total: 14, breakdown: '(floor([3])+floor([4]))*2' });
  assert.deepEqual(oneNumber(roll20('a', script(faces(6, 3)), { resolve })), { total: 4, breakdown: 'max([3], 2)+1' });
});

test('a die of the Dice Roller notation that explodes twice stays one item inside each', () => {
  const resolve = names({ duas: '2d6!2|diceroller' });
  // 6 and 2; the 6 gives a 6, and that one gives a 2; the 2 does not explode.
  const outcome = roll20('each(duas)', script(faces(6, 6, 2, 6, 2)), { resolve });
  assert.ok(outcome.value.kind === 'list');
  assert.deepEqual(outcome.value.items.map((i) => i.value), [
    { kind: 'number', value: 14 },
    { kind: 'number', value: 2 },
  ]);
  assert.equal(outcome.breakdown, 'each([6!, 6!, 2, 2])');
});

// The count and the faces a die of the Dice Roller notation leaves out

const dr = (random: () => number, defaults?: RollRequest['defaults'], extra: Partial<RollRequest> = {}) => request('diceroller', { random, defaults, ...extra });

test('the faces left out are the default faces, and a written count or faces are not touched', () => {
  const twenty = { faces: 20 };
  const open = rolled('3d', dr(script(faces(20, 5, 7, 9)), twenty));
  assert.equal(total(open), 21);
  assert.equal(open.breakdown, '[5, 7, 9]');
  assert.equal(total(rolled('3d', dr(script(faces(100, 5, 7, 9))))), 21);
  assert.equal(total(rolled('3d6', dr(script(faces(6, 5, 1, 2)), twenty))), 8);
  assert.equal(total(rolled('1d6', dr(script(faces(6, 4)), { count: 3, faces: 20 }))), 4);
  // A `%` is always 100.
  assert.equal(total(rolled('2d%', dr(script(faces(100, 40, 41)), twenty))), 81);
  assert.equal(total(rolled('d%', dr(script(faces(100, 77)), twenty))), 77);
  assert.equal(total(rolled('d', dr(script(faces(20, 17)), twenty))), 17);
});

test('the count left out is the default count, also for a lone F, and a stunt die has none', () => {
  const two = { count: 2 };
  const pair = rolled('d6', dr(script(faces(6, 2, 3)), two));
  assert.equal(total(pair), 5);
  assert.equal(pair.breakdown, '[2, 3]');
  assert.equal(total(rolled('1d6', dr(script(faces(6, 4)), two))), 4);
  assert.equal(total(rolled('F', dr(script(ranged(-1, 1, 1, 1)), two))), 2);
  assert.equal(total(rolled('4dF', dr(script(ranged(-1, 1, 1, 1, 0, 1)), two))), 3);
  assert.equal(total(rolled('d6kh1', dr(script(faces(6, 2, 5)), two))), 5);
  assert.equal(rolled('dS', dr(script(faces(6, 1, 2, 3)), two)).breakdown, '[1, 2], 3');
});

test('a default that is not a whole number from 1 up is the usual one', () => {
  for (const bad of [0, -3, 2.5, NaN, Infinity, 1e12]) {
    assert.equal(total(rolled('3d', dr(script(faces(100, 5, 7, 9)), { count: bad, faces: bad }))), 21, String(bad));
    assert.equal(total(rolled('d6', dr(script(faces(6, 4)), { count: bad }))), 4, String(bad));
  }
  assert.equal(total(rolled('3d', dr(script(faces(100, 5, 7, 9)), {}))), 21);
});

test('the defaults reach a saved formula, a rolled target and the check', () => {
  const defaults = { count: 2, faces: 20 };
  const saved = names({ ataque: '3d|diceroller', pair: 'd6|diceroller' });
  assert.equal(total(rolled('ataque', dr(script(faces(20, 5, 7, 9)), defaults, { resolve: saved }))), 21);
  assert.equal(total(rolled('pair+1', dr(script(faces(6, 2, 3)), defaults, { resolve: saved }))), 6);
  // A target of a count: three dice of 6 faces, then one die of 20 faces for each of them.
  const target = rolled('3d6>1d', dr(script(faces(6, 4, 4, 4), faces(20, 3, 3, 3)), { faces: 20 }));
  assert.equal(total(target), 3);
  assert.equal(target.breakdown, '[4*, 4*, 4*]');
  // Without a count written, the target takes the default count: two dice of 20 faces for each die.
  assert.equal(total(rolled('2d6>d6', dr(script(faces(6, 4, 4), faces(6, 1, 1, 1, 1)), defaults))), 2);
  assert.ok('ok' in check('3d', dr(script(faces(20, 1)), { faces: 20 })));
});

test('the Roll20 notation never reads the defaults', () => {
  const defaults = { count: 5, faces: 20 };
  assert.equal(total(rolled('d6', request('roll20', { random: script(faces(6, 4)), defaults }))), 4);
  assert.equal(total(rolled('2d6', request('roll20', { random: script(faces(6, 4, 5)), defaults }))), 9);
  assert.ok('error' in roll('3d', request('roll20', { defaults })));
  const hint = check('3d', request('roll20', { defaults }));
  assert.ok('error' in hint && hint.otherNotation === 'diceroller');
  // A saved formula of the Roll20 notation, used by a Dice Roller formula, is read as written.
  const saved = names({ r: '2d6' });
  assert.equal(total(rolled('r', dr(script(faces(6, 4, 5)), defaults, { resolve: saved }))), 9);
});

test('the review takes the defaults into account', () => {
  assert.equal(reviewFormula('d6'), null);
  assert.deepEqual(reviewFormula('d6', { count: 2 }), { reason: 'changed' });
  assert.equal(reviewFormula('2d6', { count: 2, faces: 20 }), null);
  assert.equal(reviewFormula('d6', { faces: 20 }), null);
  assert.equal(reviewFormula('d6', { count: 1 }), null);
  assert.deepEqual(reviewFormula('F', { count: 3 }), { reason: 'changed' });
  assert.equal(reviewFormula('3d', { faces: 20 })?.reason, 'invalid');
});
