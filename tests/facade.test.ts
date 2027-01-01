/**
 * The facade that runs the notation it is given, and the link between the two
 * notations when a saved formula of one is used by name in the other.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseFormula as readDiceRoller } from '../src/diceroller/parser.ts';
import { readContext } from '../src/context.ts';
import { check, obsidiandiceroller, tryRoll, withDefaults } from './all.ts';
import type { DicerollerDefaults, NotationChoice, Outcome, Resolved, RollOptions } from './all.ts';
import { english, faces, fns, ranged, script } from './helpers.ts';

// The facade runs the notation it is given

/** A saved formula is written `formula|notation`; without a notation, the plain one reads it. */
const names = (saved: Record<string, string | number>) => {
  return (name: string): Resolved | undefined => {
    const found = Object.prototype.hasOwnProperty.call(saved, name) ? saved[name] : undefined;
    if (typeof found !== 'string') return found;
    const at = found.lastIndexOf('|');
    return at < 0 ? { formula: found, notation: 'plain' } : { formula: found.slice(0, at), notation: found.slice(at + 1) as string };
  };
};

const request = (notation: NotationChoice, extra: Partial<RollOptions> = {}): RollOptions => ({ notation, ...extra });

function rolled(formula: string, req: RollOptions): Outcome {
  const result = tryRoll(formula, req);
  assert.ok(result.ok, 'error' in result ? result.error.text : '');
  return result;
}

function failed(formula: string, req: RollOptions): string {
  const result = tryRoll(formula, req);
  assert.ok('error' in result, `${formula} should fail`);
  return result.error.text;
}

const total = (outcome: Outcome): unknown => (outcome.value.kind === 'number' ? outcome.value.value : outcome.value);

test('a formula only the other notation reads gives the error of the chosen one, never a fallback', () => {
  // `3d` is a die of 100 faces in the Dice Roller notation only; `repeat(...)` and `**` belong to the plain one.
  assert.ok(tryRoll('3d', request('obsidiandiceroller', { random: () => 0 })).ok);
  assert.ok('error' in tryRoll('3d', request('plain')));
  assert.ok('error' in tryRoll('repeat(2, 1d6)', request('obsidiandiceroller')));
  assert.ok(tryRoll('repeat(2, 1d6)', request('plain')).ok);
  assert.ok('error' in check('3d', request('plain')));
  assert.ok(check('3d', request('obsidiandiceroller')).ok);
  assert.ok('error' in check('2**3d6x', request('obsidiandiceroller')));
});

test('the plain notation suggests the Dice Roller one when it reads a formula with dice', () => {
  const plain = check('3d', request('plain'));
  assert.ok('error' in plain && plain.otherNotation === 'obsidiandiceroller' && plain.error.text.length > 0);
  // The message is only the failure: the suggestion is a field, never part of the text.
  assert.ok(!plain.error.text.includes('obsidiandiceroller'));
  const rolling = tryRoll('3d', request('plain'));
  assert.ok('error' in rolling && rolling.otherNotation === 'obsidiandiceroller');
  assert.deepEqual(check('3d', request('plain')), tryRoll('3d', request('plain')));
});

test('there is no suggestion when the other notation cannot read it, or the formula has no dice or function', () => {
  const both = tryRoll('2d', request('plain'));
  assert.ok('error' in both && both.otherNotation === 'obsidiandiceroller', 'the Dice Roller notation reads 2d');
  // Neither reads it.
  const neither = check('2d6+', request('plain'));
  assert.ok('error' in neither && !('otherNotation' in neither));
  // The Dice Roller notation reads 2^3, but it has no dice.
  const power = check('2^3', request('plain'));
  assert.ok('error' in power && !('otherNotation' in power));
  // A dice term deep in the tree counts.
  const deep = check('(2+3d)*2', request('plain'));
  assert.ok('error' in deep && deep.otherNotation === 'obsidiandiceroller');
});

test('the Dice Roller notation suggests the plain one when it reads a formula with a die or a function', () => {
  // A function, and a die inside a group: only the plain notation reads them.
  const call = check('repeat(2, 1d6)', request('obsidiandiceroller'));
  assert.ok('error' in call && call.otherNotation === 'plain');
  const group = tryRoll('{1d6, 1d8}kh1', request('obsidiandiceroller'));
  assert.ok('error' in group && group.otherNotation === 'plain');
  // A formula neither notation reads has no suggestion.
  const neither = check('2d6+', request('obsidiandiceroller'));
  assert.ok('error' in neither && !('otherNotation' in neither));
});

test('a saved formula used by name never gets the suggestion, and a runtime error neither', () => {
  const saved = names({ ruim: '3d|plain' });
  const result = tryRoll('ruim', request('plain', { resolve: saved }));
  assert.ok('error' in result && !('otherNotation' in result));
  assert.equal(result.error.text, english('savedFormula', { name: 'ruim', message: (check('3d', request('plain')) as { error: { text: string } }).error.text }));
  const runtime = tryRoll('1/0', request('plain'));
  assert.ok('error' in runtime && !('otherNotation' in runtime));
});

test('check gives where the formula ends in the plain notation, and its length in the Dice Roller one', () => {
  assert.deepEqual(check('1d20 Iniciativa', request('plain')), { ok: true, end: 4, notation: 'plain' });
  assert.deepEqual(check('2d6+3', request('plain')), { ok: true, end: 5, notation: 'plain' });
  assert.deepEqual(check('2d6+3', request('obsidiandiceroller')), { ok: true, end: 5, notation: 'obsidiandiceroller' });
});

test('the request carries the functions of the plain notation', () => {
  const none = fns([]);
  assert.ok('error' in check('max(1, 2)', request('plain', { functions: none })));
  assert.ok(check('max(1, 2)', request('plain')).ok);
  assert.ok('error' in tryRoll('max(1, 2)', request('plain', { functions: none })));
});

test('the Dice Roller notation still gives the same outcome through the facade', () => {
  const outcome = rolled('2d6+3', request('obsidiandiceroller', { random: script(faces(6, 3, 4)) }));
  assert.deepEqual(outcome.value, { kind: 'number', value: 10 });
  assert.equal(outcome.breakdown, '[3, 4]+3');
  assert.equal(outcome.highlight, null);
  assert.equal(rolled('1d20', request('obsidiandiceroller', { random: script(faces(20, 20)) })).highlight, 'max');
  assert.equal(rolled('1d20', request('obsidiandiceroller', { random: script(faces(20, 1)) })).highlight, 'min');
});

test('an { error } from resolve is a saved formula error in both notations', () => {
  const resolve = (name: string): Resolved | undefined => (name === 'ruim' ? { error: 'Nope.' } : undefined);
  const expected = english('savedFormula', { name: 'ruim', message: 'Nope.' });
  assert.equal(failed('ruim+1', request('plain', { resolve })), expected);
  assert.equal(failed('ruim+1', request('obsidiandiceroller', { resolve })), expected);
});

// Names between notations: the table of the design

const saved = {
  velho: '1d6!|obsidiandiceroller',
  soma: '1d6+1|obsidiandiceroller',
  novo: '{2d6}kh1|plain',
  lista: 'repeat(2, 1d6)|plain',
  a: 'b|obsidiandiceroller',
  b: 'a|plain',
};

test('plain → Dice Roller: velho+1 keeps the explosion mark and the sum', () => {
  const outcome = rolled('velho+1', request('plain', { resolve: names(saved), random: script(faces(6, 6, 4)) }));
  assert.equal(total(outcome), 11);
  assert.equal(outcome.breakdown, '[6!, 4]+1');
  // The one tree and the one evaluator: the exploded 6 is a natural maximum, so the highlight is on.
  assert.equal(outcome.highlight, 'max');
});

test('plain → Dice Roller: a calculation goes in parentheses unless it stands alone', () => {
  const resolve = names(saved);
  const doubled = rolled('soma*2', request('plain', { resolve, random: script(faces(6, 3)) }));
  assert.equal(total(doubled), 8);
  assert.equal(doubled.breakdown, '([3]+1)*2');
  const alone = rolled('soma', request('plain', { resolve, random: script(faces(6, 3)) }));
  assert.equal(total(alone), 4);
  assert.equal(alone.breakdown, '[3]+1');
  assert.equal(rolled('-soma', request('plain', { resolve, random: script(faces(6, 3)) })).breakdown, '-([3]+1)');
});

test('plain → Dice Roller: the Dice Roller value has dice of its own, so wild finds the natural face', () => {
  const outcome = rolled('wild(velho, 1d6!)', request('plain', { resolve: names(saved), random: script(faces(6, 5, 2, 3, 4)) }));
  assert.equal(total(outcome), 5);
  assert.equal(outcome.breakdown, 'wild([5], [2d])');
});

test('plain → Dice Roller: the highlight of the Dice Roller roll enters like the one of a function, and the notes join the roll', () => {
  const resolve = names({ vinte: '1d20|obsidiandiceroller', stunt: '1dS|obsidiandiceroller' });
  assert.equal(rolled('vinte+1', request('plain', { resolve, random: script(faces(20, 20)) })).highlight, 'max');
  assert.equal(rolled('vinte+1', request('plain', { resolve, random: script(faces(20, 1)) })).highlight, 'min');
  assert.equal(rolled('vinte+1', request('plain', { resolve, random: script(faces(20, 7)) })).highlight, null);
  // Without a highlight of its own, the other dice of the formula keep theirs.
  assert.equal(rolled('soma+1d20', request('plain', { resolve: names(saved), random: script(faces(6, 3), faces(20, 20)) })).highlight, 'max');
  const stunt = rolled('stunt+1', request('plain', { resolve, random: script(faces(6, 4, 2, 4)) }));
  assert.deepEqual(stunt.notes.map((note) => note.text), [english('stuntPoints', { points: 4 })]);
  assert.equal(total(stunt), 11);
});

test('plain → Dice Roller: the average and the errors of the Dice Roller notation pass through', () => {
  const resolve = names({ ...saved, zero: '1/0|obsidiandiceroller', rotto: '1d|obsidiandiceroller', nada: '3x|obsidiandiceroller' });
  assert.equal(total(rolled('soma', request('plain', { resolve, average: true }))), 4.5);
  assert.equal(failed('zero', request('plain', { resolve })), english('divZero'));
  assert.ok(failed('nada', request('plain', { resolve })).startsWith(english('savedFormula', { name: 'nada', message: '' })));
});

test('Dice Roller → plain: a saved formula of the plain notation comes back as a number', () => {
  const outcome = rolled('novo+1', request('obsidiandiceroller', { resolve: names(saved), random: script(faces(6, 2, 5)) }));
  assert.equal(total(outcome), 6);
  assert.equal(outcome.breakdown, '({[2d, 5]})+1');
});

test('Dice Roller → plain: a list or a text is not a number, and the errors are readable', () => {
  const resolve = names({ ...saved, quebra: '2d|plain', zero: '1/0|plain' });
  // A list now pairs with the number, as it does in the plain notation.
  const list = rolled('lista+1', request('obsidiandiceroller', { resolve, random: script(faces(6, 2, 5)) }));
  assert.deepEqual(list.value.kind === 'list' ? list.value.items.map((i) => i.value) : [], [
    { kind: 'number', value: 3 },
    { kind: 'number', value: 6 },
  ]);
  assert.ok(failed('quebra+1', request('obsidiandiceroller', { resolve })).startsWith(english('savedFormula', { name: 'quebra', message: '' })));
  assert.equal(failed('zero+1', request('obsidiandiceroller', { resolve })), english('divZero'));
});

test('plain → plain: a saved formula can give a list, and a number pairs with every result', () => {
  const resolve = names(saved);
  const outcome = rolled('lista', request('plain', { resolve, random: script(faces(6, 2, 5)) }));
  assert.equal(outcome.value.kind, 'list');
  // A list with a number is fine: the number pairs with every result.
  const plus = rolled('lista+1', request('plain', { resolve, random: script(faces(6, 2, 5)) }));
  assert.deepEqual(plus.value.kind === 'list' ? plus.value.items.map((i) => i.value) : [], [
    { kind: 'number', value: 3 },
    { kind: 'number', value: 6 },
  ]);
});

test('the cycle a → b → a, across the notations, stops with a self reference', () => {
  const resolve = names(saved);
  const selfRef = (error: string) => error === english('selfRef', { name: 'a' }) || error === english('selfRef', { name: 'b' });
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    for (const name of ['a', 'b']) assert.ok(selfRef(failed(name, request(notation, { resolve }))), `${name} from ${notation}`);
  }
});

// The depth is shared: every name and every passage counts

/** n1 … n11, alternating the notations; the last one is the number 5. */
function chain(first: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 1; i <= 11; i++) {
    const notation: string = (i % 2 === 1) === (first === 'obsidiandiceroller') ? 'obsidiandiceroller' : 'plain';
    out[`n${i}`] = `${i === 11 ? '5' : `n${i + 1}`}|${notation}`;
  }
  return out;
}

test('ten names across the two notations are fine, and the eleventh is a self reference', () => {
  const resolve = names(chain('obsidiandiceroller'));
  assert.equal(total(rolled('n2', request('plain', { resolve }))), 5);
  assert.equal(failed('n1', request('plain', { resolve })), english('selfRef', { name: 'n11' }));
  assert.equal(total(rolled('n3', request('plain', { resolve }))), 5);
});

test('the same chain from the Dice Roller notation counts each passage', () => {
  const resolve = names(chain('obsidiandiceroller'));
  // n11 is the eleventh passage: it is a self reference, as it is from the plain notation.
  assert.equal(failed('n1', request('obsidiandiceroller', { resolve })), english('selfRef', { name: 'n11' }));
  assert.equal(total(rolled('n2', request('obsidiandiceroller', { resolve }))), 5);
  // n11 calls n1 again: a loop through both notations.
  const loop = failed('n1', request('obsidiandiceroller', { resolve: names({ ...chain('obsidiandiceroller'), n11: 'n1|obsidiandiceroller' }) }));
  assert.equal(loop, english('selfRef', { name: loop.match(/n\d+/)?.[0] ?? '' }));
});

// The dice of both notations count toward the same limit

const always = (value: number) => () => value;

test('the limit of dice adds up the dice of the two notations', () => {
  const resolve = names({ dr: '5000d6|obsidiandiceroller', novo: '5000d6|plain' });
  // 4999 dice, the name (1) and 5000 dice of the other notation: exactly 10,000.
  assert.equal(total(rolled('4999d1+dr', request('plain', { resolve, random: always(0) }))), 4999 + 5000);
  assert.equal(failed('5000d6+dr', request('plain', { resolve, random: always(0) })), english('tooManyDice', { max: 10_000 }));
  assert.equal(total(rolled('4999d1+novo', request('obsidiandiceroller', { resolve, random: always(0) }))), 4999 + 5000);
  // The Dice Roller notation does not count the name as a die, so 5000 dice plus `novo` is exactly 10,000 and rolls; one more die is too many.
  assert.equal(total(rolled('5000d6+novo', request('obsidiandiceroller', { resolve, random: always(0) }))), 5000 + 5000);
  assert.equal(failed('5001d6+novo', request('obsidiandiceroller', { resolve, random: always(0) })), english('tooManyDice', { max: 10_000 }));
  // Each alone is within the limit.
  assert.equal(total(rolled('dr', request('plain', { resolve, random: always(0) }))), 5000);
  assert.equal(total(rolled('novo', request('obsidiandiceroller', { resolve, random: always(0) }))), 5000);
});

test('the dice of the Dice Roller notation are counted as it draws them, explosions included', () => {
  const resolve = names({ explode: '1d6!|obsidiandiceroller' });
  // The name (1), one die and its explosion: 3 draws.
  const sixes = always(0.99);
  assert.equal(total(rolled('9997d1+explode', request('plain', { resolve, random: sixes }))), 9997 + 12);
  assert.equal(failed('9998d1+explode', request('plain', { resolve, random: sixes })), english('tooManyDice', { max: 10_000 }));
});

test('two saved formulas that call each other across notations also stop at the limit of dice', () => {
  // Each name counts as a die, so a long chain of names cannot loop forever even when the depth is not what stops it.
  const resolve = names({ muitos: '4000d6+muitos2|plain', muitos2: '4000d6+muitos3|obsidiandiceroller', muitos3: '4000d6|plain' });
  assert.equal(failed('muitos', request('plain', { resolve, random: always(0) })), english('tooManyDice', { max: 10_000 }));
});

// The plain notation through the facade: what the first measurement of the tests found loose

const plain = (formula: string, random: RollOptions['random'], extra: Partial<RollOptions> = {}): Outcome => rolled(formula, request('plain', { random, ...extra }));
const oneNumber = (outcome: Outcome): { total: unknown; breakdown: string } => ({ total: total(outcome), breakdown: outcome.breakdown });

test('a target that starts with a point counts, and k and d alone work on one die', () => {
  const dice = () => script(faces(6, 4, 3, 1, 5));
  assert.deepEqual(oneNumber(plain('3d6>.5', script(faces(6, 4, 3, 1)))), { total: 3, breakdown: '[4*, 3*, 1*]' });
  assert.deepEqual(oneNumber(plain('4d6k', dice())), { total: 5, breakdown: '[4d, 3d, 1d, 5]' });
  assert.deepEqual(oneNumber(plain('4d6d', dice())), { total: 12, breakdown: '[4, 3, 1d, 5]' });
  assert.deepEqual(oneNumber(plain('4d6k', dice())), oneNumber(plain('4d6kh1', dice())));
  assert.deepEqual(oneNumber(plain('4d6d', dice())), oneNumber(plain('4d6dl1', dice())));
});

test('the text after a separator stays out of the roll', () => {
  assert.deepEqual(oneNumber(plain('1d6, ', script(faces(6, 4)))), { total: 4, breakdown: '[4],' });
});

test('the targets of a match and of a success roll in the order they were written, whichever comes first', () => {
  const dice = faces(6, 4, 4, 1, 5, 2);
  // The first target takes the 0.99 and the second the 0: a 1d4 of 4 and a 1d6 of 1, or the 1d6 of 6 and the 1d4 of 1.
  const match = oneNumber(plain('5d6m2>(1d4)>(1d6)', script(dice, [0.99, 0])));
  assert.deepEqual(match, oneNumber(plain('5d6m2>4>1', script(dice))));
  assert.notDeepEqual(match, oneNumber(plain('5d6m2>1>6', script(dice))));
  const success = oneNumber(plain('5d6>(1d6)m2>(1d4)', script(dice, [0.99, 0])));
  assert.deepEqual(success, oneNumber(plain('5d6>6m2>1', script(dice))));
  assert.notDeepEqual(success, oneNumber(plain('5d6>1m2>4', script(dice))));
});

test('a sum of two functions is mixed when one is at its highest and the other at its lowest', () => {
  const both = plain('max(1d20)+max(1d20)', script(faces(20, 20, 1)));
  assert.equal(both.highlight, 'mixed');
  assert.equal(plain('floor(1d20)+floor(1d20)', script(faces(20, 20, 1))).highlight, 'mixed');
  assert.equal(plain('max(1d20)+max(1d20)', script(faces(20, 20, 20))).highlight, 'max');
  assert.equal(plain('max(1d20)+max(1d20)', script(faces(20, 1, 1))).highlight, 'min');
  assert.equal(plain('max(1d20)+max(1d20)', script(faces(20, 7, 1))).highlight, 'min');
  assert.equal(plain('max(1d20)+max(1d20)', script(faces(20, 7, 8))).highlight, null);
});

test('a saved formula of the plain notation keeps its parentheses in the breakdown unless it stands alone', () => {
  const resolve = names({ x: '2d6+1|plain', fixo: '2+3|plain', um: '1d6|plain', neg: '-1d6|plain' });
  const dice = () => script(faces(6, 3, 4));
  assert.deepEqual(oneNumber(plain('x', dice(), { resolve })), { total: 8, breakdown: '[3, 4]+1' });
  assert.deepEqual(oneNumber(plain('x*2', dice(), { resolve })), { total: 16, breakdown: '([3, 4]+1)*2' });
  assert.deepEqual(oneNumber(plain('-x', dice(), { resolve })), { total: -8, breakdown: '-([3, 4]+1)' });
  assert.deepEqual(oneNumber(plain('fixo*2', dice(), { resolve })), { total: 10, breakdown: '(2+3)*2' });
  assert.deepEqual(oneNumber(plain('um*2', dice(), { resolve })), { total: 6, breakdown: '[3]*2' });
  assert.deepEqual(oneNumber(plain('neg*2', dice(), { resolve })), { total: -6, breakdown: '(-[3])*2' });
});

test('a die with explosions inside each stays one item, with the highlight of its own faces', () => {
  const items = (formula: string, ...values: number[]) => {
    const outcome = plain(formula, script(faces(6, ...values)));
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
      assert.equal(plain(`${fa}+${fb}`, script(da, db)).highlight, expected, `${a} and ${b}`);
    }
  }
});

test('the items of a list keep the highlight a function gave them', () => {
  const highlights = (formula: string) => {
    const outcome = plain(formula, script(faces(20, 20), faces(6, 3)));
    assert.ok(outcome.value.kind === 'list');
    return outcome.value.items.map((i) => i.highlight);
  };
  assert.deepEqual(highlights('each({max(1d20), 1d6})'), ['max', null]);
  assert.deepEqual(highlights('each({floor(1d20), 2})'), ['max', null]);
});

test('among equal dice the first written is kept first, dropped first and sorted first', () => {
  const same = (formula: string, ...values: number[]) => oneNumber(plain(formula, script(faces(6, ...values)))).breakdown;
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
  const resolve = names({ x: '1+1|plain' });
  assert.equal(total(plain('9999d1+x', () => 0, { resolve })), 9999 + 2);
  assert.equal(failed('10000d1+x', request('plain', { resolve, random: () => 0 })), english('tooManyDice', { max: 10_000 }));
  assert.equal(total(plain('10000d1', () => 0)), 10_000);
  assert.equal(failed('10001d1', request('plain', { random: () => 0 })), english('tooManyDice', { max: 10_000 }));
});

test('the Dice Roller notation through the facade reads the fields of the note, and refuses an unknown name', () => {
  const resolve = names({ dex: 3, ataque: '1d20+5|obsidiandiceroller' });
  assert.equal(total(rolled('dex+1', request('obsidiandiceroller', { resolve }))), 4);
  assert.equal(total(rolled('ataque+dex', request('obsidiandiceroller', { resolve, random: script(faces(20, 7)) }))), 15);
  assert.equal(failed('nada', request('obsidiandiceroller', { resolve })), english('unknownName', { name: 'nada' }));
});

test('a saved formula that is already in parentheses does not get a second pair', () => {
  const resolve = names({ fixo: '(2+3)|plain', um: '(1d6)|plain', dois: '(1d6+1d6)|plain' });
  assert.deepEqual(oneNumber(plain('fixo*2', script(), { resolve })), { total: 10, breakdown: '(2+3)*2' });
  assert.deepEqual(oneNumber(plain('um*2', script(faces(6, 3)), { resolve })), { total: 6, breakdown: '([3])*2' });
  assert.deepEqual(oneNumber(plain('dois*2', script(faces(6, 3, 4)), { resolve })), { total: 14, breakdown: '([3]+[4])*2' });
});

test('a calculation function keeps the labels of the results it was given', () => {
  const labels = (formula: string) => {
    const outcome = plain(formula, script(faces(20, 10), faces(6, 3, 4)));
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
  const group = (suffix: string) => oneNumber(plain(`{1d6, 1d8, 1d4}${suffix}`, script(faces(6, 4), faces(8, 7), faces(4, 2))));
  assert.deepEqual(group('k'), { total: 7, breakdown: '{[4d], [7], [2d]}' });
  assert.deepEqual(group('kh'), { total: 7, breakdown: '{[4d], [7], [2d]}' });
  assert.deepEqual(group('kl'), { total: 2, breakdown: '{[4d], [7d], [2]}' });
  assert.deepEqual(group('d'), { total: 11, breakdown: '{[4], [7], [2d]}' });
  assert.deepEqual(group('dl'), { total: 11, breakdown: '{[4], [7], [2d]}' });
  assert.deepEqual(group('dh'), { total: 6, breakdown: '{[4], [7d], [2]}' });
});

test('a saved calculation with a function in it still goes in parentheses', () => {
  const resolve = names({ a: 'max(1d6, 2)+1|plain', b: '1+max(1d6, 2)|plain', c: 'floor(1d6)+floor(1d6)|plain' });
  assert.deepEqual(oneNumber(plain('a*2', script(faces(6, 3)), { resolve })), { total: 8, breakdown: '(max([3], 2)+1)*2' });
  assert.deepEqual(oneNumber(plain('b*2', script(faces(6, 3)), { resolve })), { total: 8, breakdown: '(1+max([3], 2))*2' });
  assert.deepEqual(oneNumber(plain('c*2', script(faces(6, 3, 4)), { resolve })), { total: 14, breakdown: '(floor([3])+floor([4]))*2' });
  assert.deepEqual(oneNumber(plain('a', script(faces(6, 3)), { resolve })), { total: 4, breakdown: 'max([3], 2)+1' });
});

test('a die of the Dice Roller notation that explodes twice stays one item inside each', () => {
  const resolve = names({ duas: '2d6!2|obsidiandiceroller' });
  // 6 and 2; the 6 gives a 6, and that one gives a 2; the 2 does not explode.
  const outcome = plain('each(duas)', script(faces(6, 6, 2, 6, 2)), { resolve });
  assert.ok(outcome.value.kind === 'list');
  assert.deepEqual(outcome.value.items.map((i) => i.value), [
    { kind: 'number', value: 14 },
    { kind: 'number', value: 2 },
  ]);
  assert.equal(outcome.breakdown, 'each([6!, 6!, 2, 2])');
});

// The count and the faces a die of the Dice Roller notation leaves out

const dr = (random: RollOptions['random'], defaults?: DicerollerDefaults, extra: Partial<RollOptions> = {}) => request('obsidiandiceroller', { random, notation: withDefaults('obsidiandiceroller', defaults), ...extra });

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

test('a default that is not a whole number from 1 up is refused by the configuration, and the parser keeps the usual one', () => {
  for (const bad of [0, -3, 2.5, NaN, Infinity, 1e12]) {
    assert.throws(() => obsidiandiceroller.with({ count: bad, faces: bad }), RangeError, String(bad));
    // Safeguard S63 (docs/safeguards.md) in the parser: a value that gets there anyway is the usual one.
    const die = readDiceRoller('d', readContext(), { count: bad, faces: bad }).tree;
    assert.ok(die.type === 'dice' && die.count === null, String(bad));
    assert.deepEqual(die.type === 'dice' && die.faces, { type: 'range', min: 1, max: 100 }, String(bad));
  }
  assert.equal(total(rolled('3d', dr(script(faces(100, 5, 7, 9)), {}))), 21);
});

test('the defaults reach a saved formula, a rolled target and the check', () => {
  const defaults = { count: 2, faces: 20 };
  const saved = names({ ataque: '3d|obsidiandiceroller', pair: 'd6|obsidiandiceroller' });
  assert.equal(total(rolled('ataque', dr(script(faces(20, 5, 7, 9)), defaults, { resolve: saved }))), 21);
  assert.equal(total(rolled('pair+1', dr(script(faces(6, 2, 3)), defaults, { resolve: saved }))), 6);
  // A target of a count: three dice of 6 faces, then one die of 20 faces for each of them.
  const target = rolled('3d6>1d', dr(script(faces(6, 4, 4, 4), faces(20, 3, 3, 3)), { faces: 20 }));
  assert.equal(total(target), 3);
  assert.equal(target.breakdown, '[4*, 4*, 4*]');
  // Without a count written, the target takes the default count: two dice of 20 faces for each die.
  assert.equal(total(rolled('2d6>d6', dr(script(faces(6, 4, 4), faces(6, 1, 1, 1, 1)), defaults))), 2);
  assert.ok(check('3d', dr(script(faces(20, 1)), { faces: 20 })).ok);
});

test('the plain notation never reads the defaults', () => {
  const defaults = { count: 5, faces: 20 };
  assert.equal(total(rolled('d6', request('plain', { random: script(faces(6, 4)), notation: withDefaults('plain', defaults) }))), 4);
  assert.equal(total(rolled('2d6', request('plain', { random: script(faces(6, 4, 5)), notation: withDefaults('plain', defaults) }))), 9);
  assert.ok('error' in tryRoll('3d', request('plain', { notation: withDefaults('plain', defaults) })));
  const hint = check('3d', request('plain', { notation: withDefaults('plain', defaults) }));
  assert.ok('error' in hint && hint.otherNotation === 'obsidiandiceroller');
  // A saved formula of the plain notation, used by a Dice Roller formula, is read as written.
  const saved = names({ r: '2d6' });
  assert.equal(total(rolled('r', dr(script(faces(6, 4, 5)), defaults, { resolve: saved }))), 9);
});
