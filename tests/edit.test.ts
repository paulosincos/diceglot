/**
 * Editing a roll: `edit`, `preview` and the ways of rolling a list of parts (decision D61, Safeguard S66,
 * docs/safeguards.md). `tests/edit-fuzz.test.ts` has the same rules over thousands of formulas.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { ALL, check, createEngine, DiceError, edit, message, plain, signs, preview, random, roll, rollAsync, rollTotal, tryRoll, tryRollAsync } from './all.ts';
import type { DiceEngine, DieRequest, Notation, Outcome, PartDie, PartPreview, Redistribute, RollFunction, RollOptions, RollPart } from './all.ts';
import { faces, script, unnamed } from './helpers.ts';
import { createEngine as engineOfPackage } from '../src/index.ts';
import { beside, together, whole } from './whole.ts';

const MODES: readonly Redistribute[] = ['none', 'samePart', 'removed', 'all'];
const NONE = (): number => {
  throw new Error('a die was rolled');
};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The parts of a roll whose d6 (or dice of \`sides\`) show these faces. */
const partsOf = (formula: string, values: readonly number[], sides = 6): RollPart[] => edit(roll(formula, { random: script(faces(sides, ...values)) }));
/** The parts with other texts: a new part for each text that has none. */
const rewrite = (parts: readonly RollPart[], texts: readonly string[]): RollPart[] => texts.map((text, i) => ({ ...parts[i], text }));
/** The preview in one line: `k6!2 n | d3`. */
const line = (list: readonly PartPreview[]): string => list.map(({ dice }) => dice.map((die) => `${die.state[0]}${die.rolls.join('>')}${die.explosions.map((one) => `!${one.rolls.join('>')}`).join('')}`).join(' ')).join(' | ');

// The parts

test('edit gives a part for each term of the sum, with its sign, its text and its dice', () => {
  const parts = partsOf('3d6!+5-(1d6+1)*2', [3, 5, 6, 2, 4]);
  assert.deepEqual(parts.map(({ op, text }) => [op, text]), [
    ['+', '3d6!'],
    ['+', '5'],
    ['-', '(1d6+1)*2'],
  ]);
  assert.deepEqual(parts[0].dice, [
    { id: 0, die: 'd6', rolls: [3], explosions: [], thrownIds: [0], term: 0, turn: 0 },
    { id: 1, die: 'd6', rolls: [5], explosions: [], thrownIds: [1], term: 0, turn: 0 },
    { id: 2, die: 'd6', rolls: [6], explosions: [{ id: 3, rolls: [2], thrownIds: [3] }], thrownIds: [2], term: 0, turn: 0 },
  ]);
  assert.deepEqual(parts[1].dice, []);
  assert.deepEqual(parts, copy(parts), 'the parts are plain JSON');
});

for (const [formula, notation, expected] of [
  ['-1d8+2', 'plain', ['-1d8', '+2']],
  ['5--1d6', 'plain', ['+5', '+1d6']],
  ['-2*3+1', 'plain', ['-2*3', '+1']],
  ['-2**2', 'plain', ['-2**2']],
  ['2d6 - 1d4 + 3', 'plain', ['+2d6', '-1d4', '+3']],
  ['1d6[fire + cold]-1d8[ice-cold]+2', 'plain', ['+1d6[fire + cold]', '-1d8[ice-cold]', '+2']],
  ['2d6+3 to hit + more', 'plain', ['+2d6', '+3']],
  ['(1d6+2)', 'plain', ['+(1d6+2)']],
  ['{1d6+1,2d6}kh1+floor(5/2)', 'plain', ['+{1d6+1,2d6}kh1', '+floor(5/2)']],
  ['d%-2dF', 'obsidiandiceroller', ['+d%', '-2dF']],
  ['2go1r', 'signs', ['+2go1r']],
] as [string, string, string[]][]) {
  test(`the parts of ${formula} (${notation}) are ${expected.join(' ')}, and give the same roll`, () => {
    const outcome = roll(formula, { notation, random: random.seeded('parts') });
    const parts = edit(outcome);
    assert.deepEqual(parts.map(({ op, text }) => `${op}${text}`), expected);
    for (const redistribute of MODES) {
      const again = roll(parts, { random: NONE, redistribute });
      assert.deepEqual([again.value, again.draws, again.notation], [outcome.value, outcome.draws, notation]);
    }
  });
}

test('edit says why a result has no parts', () => {
  const outcome = roll('2d6', { random: random.seeded(1) });
  assert.throws(() => edit({ ...outcome, trace: null }), /^TypeError: This result cannot be edited: it has no trace\. Roll with detail: 'full'\.$/);
  assert.throws(() => edit(roll('2d6', { detail: 'dice' })), /has no trace/);
  assert.throws(() => edit(roll('2d6', { average: true })), /^TypeError: This result cannot be edited: it is an average/);
  assert.throws(() => edit(roll('20d6+1d8*2', { limits: { traceNodes: 2 } })), /left nodes out, because the roll was too big/);
  for (const wrong of [null, undefined, 3, 'a', [], {}, tryRoll('2d')]) assert.throws(() => edit(wrong as unknown as Outcome), /^TypeError: edit takes the result of a roll\.$/);
  assert.throws(() => edit({ ...outcome, draws: [] }), /do not account for its random numbers/);
  assert.throws(() => edit({ ...outcome, formula: '2d6+1' }), /does not have the shape of its formula/);
});

// The four modes, with the table of the guide

/** The faces of the dice that are rolled are all 1: the script gives as many as it is asked for. */
const ones = (): number => 0.01;
for (const [formula, values, texts, expected] of [
  ['3d6!+5', [3, 5, 6, 2], ['4d6', '5'], ['[3, 5, 6, 1]+5', '[3, 5, 6, 2]+5', '[3, 5, 6, 2]+5', '[3, 5, 6, 2]+5']],
  ['3d6!+5', [3, 5, 6, 2], ['3d6', '5', '1d6'], ['[3, 5, 6]+5+[1]', '[3, 5, 6]+5+[1]', '[3, 5, 6]+5+[2]', '[3, 5, 6]+5+[2]']],
  ['4d6+2d6', [1, 5, 1, 5, 2, 3], ['1d6', '2d6', '1d6'], ['[1]+[2, 3]+[1]', '[1]+[2, 3]+[1]', '[1]+[2, 3]+[5]', '[1]+[5, 1]+[5]']],
  // A die that goes to a term that explodes takes its explosions along.
  ['2d6!+1d6', [6, 3, 4, 2], ['', '1d6!', '1d6'], ['[2]+[1]', '[2]+[1]', '[2]+[6]', '[6!, 3]+[4]']],
] as [string, number[], string[], string[]][]) {
  test(`${formula} to ${texts.map((text) => text || '(out)').join(' | ')}, in the four modes`, () => {
    const parts = rewrite(partsOf(formula, values), texts);
    assert.deepEqual(MODES.map((redistribute) => roll(parts, { redistribute, random: ones }).breakdown), expected);
    assert.equal(roll(parts, { random: ones }).breakdown, expected[1], "samePart is the default");
  });
}

test('a die never becomes a die of another type', () => {
  const parts = rewrite(partsOf('3d6', [3, 5, 6]), ['2d8']);
  for (const redistribute of MODES) {
    assert.equal(line(preview(parts, { redistribute })), 'n n d3 d5 d6');
    assert.equal(roll(parts, { redistribute, random: ones }).breakdown, '[1, 1]');
  }
});

test('the modifiers of the new text are for the dice that fell too, and a die of now is rolled', () => {
  const parts = partsOf('3d6', [6, 1, 4]);
  assert.equal(roll(rewrite(parts, ['3d6!']), { random: script(faces(6, 5)) }).breakdown, '[6!, 5, 1, 4]');
  assert.equal(roll(rewrite(parts, ['3d6r1']), { random: script(faces(6, 5)) }).breakdown, '[6, 5r, 4]');
  const kept = roll(rewrite(parts, ['3d6kh1']), { random: NONE });
  assert.equal(kept.total, 6);
  assert.ok(kept.dice.every((die) => die.reused));
});

test('a new explosion is rolled, even when a die is left', () => {
  const parts = partsOf('4d6', [6, 1, 2, 3]);
  assert.equal(roll(rewrite(parts, ['3d6!']), { redistribute: 'all', random: script(faces(6, 5)) }).breakdown, '[6!, 5, 1, 2]');
});

test('each turn of a function keeps its dice', () => {
  const parts = partsOf('repeat(3, 2d6)', [1, 2, 3, 4, 5, 6]);
  assert.equal(parts[0].dice?.map((die) => die.turn).join(), '0,0,1,1,2,2');
  const more = rewrite(parts, ['repeat(4, 2d6)']);
  assert.equal(line(preview(more)), 'k1 k2 k3 k4 k5 k6 n n');
  assert.equal(roll(more, { random: script(faces(6, 1, 1)) }).breakdown, 'repeat(4, [1, 2]; [3, 4]; [5, 6]; [1, 1])');
  const wider = rewrite(parts, ['repeat(2, 3d6)']);
  assert.equal(line(preview(wider, { redistribute: 'none' })), 'k1 k2 n k3 k4 n d5 d6');
  assert.equal(line(preview(wider)), 'k1 k2 m5 k3 k4 m6');
});

test('the terms of a part are matched in order: an equal text first, and then the one that keeps more dice', () => {
  const parts = partsOf('(1d6+3d6)*2', [1, 2, 3, 4]);
  assert.equal(line(preview(rewrite(parts, ['(3d6)*2']), { redistribute: 'none' })), 'k2 k3 k4 d1');
  assert.equal(line(preview(rewrite(parts, ['(2d6+2d6)*2']), { redistribute: 'none' })), 'k1 n k2 k3 d4');
  assert.equal(line(preview(rewrite(parts, ['(1d6+1d6+3d6)*2']), { redistribute: 'none' })), 'k1 n k2 k3 k4');
});

// The signs and the list

test('a sign at the start of the text wins over op, and no sign is a plus', () => {
  const list: RollPart[] = [{ text: '10' }, { op: '+', text: ' -2' }, { op: '-', text: '+3' }, { op: '-', text: '4' }, { text: '5' }];
  const outcome = roll(list);
  assert.equal(outcome.formula, '10-2+3-4+5');
  assert.equal(outcome.total, 12);
  assert.deepEqual(preview(list).map(({ op, text }) => op + text), ['+10', '-2', '+3', '-4', '+5']);
});

test('a part with an empty text is out of the formula, and its dice may still go to another part', () => {
  const parts = rewrite(partsOf('2d6+1d6', [4, 5, 6]), ['', '2d6']);
  assert.equal(line(preview(parts)), 'd4 d5 | k6 n');
  assert.equal(line(preview(parts, { redistribute: 'removed' })), 'd5 | k6 m4');
  const { dice } = preview(parts, { redistribute: 'removed' })[1];
  assert.deepEqual(dice.map((die) => die.from), [1, 0]);
  assert.equal(roll(parts, { redistribute: 'removed', random: NONE }).breakdown, '[6, 4]');
  assert.throws(() => roll([{ text: ' ' }]), (e) => e instanceof DiceError && e.code === 'empty');
  assert.throws(() => roll([]), (e) => e instanceof DiceError && e.code === 'empty');
});

test('a die marked with out is not used anywhere, and its place is rolled', () => {
  const parts = partsOf('3d6+1d6', [3, 5, 6, 2]);
  (parts[0].dice as PartDie[])[1].out = true;
  for (const redistribute of ['none', 'samePart', 'removed'] as const) assert.equal(line(preview(parts, { redistribute })), 'k3 n k6 d5 | k2');
  assert.equal(line(preview(parts, { redistribute: 'all' })), 'k3 m6 m2 d5 | n');
  // With one die less in the text, the ones that are left stay.
  assert.equal(line(preview(rewrite(parts, ['2d6', '1d6']))), 'k3 k6 d5 | k2');
});

test('the parts of a roll and the list do not change when they are rolled', () => {
  const parts = rewrite(partsOf('3d6!+5', [3, 5, 6, 2]), ['4d6', '5']);
  const before = copy(parts);
  Object.freeze(parts);
  parts.forEach(Object.freeze);
  preview(parts);
  roll(parts);
  assert.deepEqual(copy(parts), before);
  // Back to the old text, the old roll.
  parts.forEach((part, i) => assert.equal(part.rolled?.text, ['3d6!', '5'][i]));
  assert.equal(roll(rewrite(parts, ['3d6!', '5']), { random: NONE }).breakdown, '[3, 5, 6!, 2]+5');
});

test('a part of another roll can be in the list, and no two dice have the same number', () => {
  const list = [...partsOf('2d6', [1, 2]), ...partsOf('2d6', [3, 4]), { text: '1d6' }];
  for (const redistribute of MODES) {
    const outcome = roll(list, { redistribute, random: ones });
    assert.equal(outcome.breakdown, '[1, 2]+[3, 4]+[1]');
    const ids = outcome.dice.flatMap((die) => die.thrownIds);
    assert.equal(new Set(ids).size, 5);
    assert.deepEqual(ids.slice(0, 2), [0, 1]);
  }
});

// The result

test('the result is one like any other: draws gives it again, reused says which dice are old, and the numbers stay', () => {
  const first = roll('3d6!+1d8', { random: script(faces(6, 3, 6, 2, 5), faces(8, 7)) });
  const outcome = roll(rewrite(edit(first), ['2d6!', '2d8']), { rollId: 'mine', random: script(faces(8, 4)) });
  assert.equal(outcome.text, '2d6!+2d8 = [3, 6!, 2]+[7, 4] = 22');
  assert.equal(outcome.rollId, 'mine');
  assert.deepEqual(outcome.dice.map((die) => die.reused), [true, true, true, true, false]);
  assert.deepEqual(outcome.dice.map((die) => die.thrownIds), [[0], [1], [2], [4], [5]]);
  const { formula, draws } = outcome;
  const replay = roll(formula, { random: random.sequence(draws) });
  assert.equal(replay.text, outcome.text);
  assert.ok(replay.dice.every((die) => !('reused' in die)), 'a roll of a text says nothing about old dice');
  assert.equal(roll(edit(outcome), { random: NONE }).text, outcome.text);
});

test('every way of rolling takes a list', async () => {
  const parts = rewrite(partsOf('3d6', [3, 5, 6]), ['2d6']);
  assert.equal(rollTotal(parts), 8);
  assert.equal((tryRoll(parts) as Outcome).total, 8);
  assert.equal((await rollAsync(parts)).total, 8);
  assert.equal(((await tryRollAsync(parts)) as Outcome).total, 8);
  assert.deepEqual(check(parts), { ok: true, end: 3, notation: 'plain' });
  const engine = createEngine({ detail: 'none' });
  assert.equal(engine.roll(parts).total, 8);
  assert.equal(engine.rollTotal(parts), 8);
  assert.deepEqual(engine.preview(parts), preview(parts));
  const { edit: own, preview: see } = createEngine();
  assert.equal(see(own(roll('3d6'))).length, 1, 'the methods work alone');
});

test('the average of a list is the one of its formula', () => {
  assert.equal(roll(rewrite(partsOf('3d6', [3, 5, 6]), ['2d6']), { average: true }).total, 7);
});

test('the notation is the one that read the roll, unless the call says another', () => {
  const parts = edit(roll('2d6r=1', { notation: 'obsidiandiceroller', random: script(faces(6, 5, 6)) }));
  const auto: RollOptions = { notation: 'auto', random: random.seeded(1) };
  const list = [...parts, { text: 'd[1,3,5]' }];
  assert.equal(roll(list).notation, 'obsidiandiceroller');
  assert.equal(createEngine({ notation: 'plain' }).check(list).ok, true);
  assert.deepEqual([roll([{ text: '1d6' }], auto).notation, roll([{ text: '2go' }], auto).notation], ['plain', 'signs']);
  // In another notation the same text may be another roll, so the dice are given one by one.
  const other = rewrite(parts, ['2d6']);
  assert.equal(roll(other, { notation: 'plain', random: NONE }).breakdown, '[5, 6]');
  const failed = tryRoll([...parts, { text: '3d6zz' }]);
  assert.ok(!failed.ok && failed.notation === 'obsidiandiceroller' && failed.otherNotation === undefined);
});

test('signs dice are one part, and more of them can come after it', () => {
  const outcome = roll('2go', { notation: 'signs', random: script(faces(6, 4, 5), faces(4, 4)) });
  const parts = edit(outcome);
  assert.deepEqual(parts[0].dice?.map(({ die, rolls }) => [die, rolls]), [
    ['green', [4]],
    ['green', [5]],
    ['yellow', [4]],
  ]);
  assert.deepEqual(parts[0].dice?.[2].symbols, ['star']);
  const list = [{ ...parts[0], text: 'go' }, { text: 'r' }];
  assert.equal(line(preview(list)), 'k4 k4 d5 | n');
  assert.deepEqual(preview(list)[0].dice[1].symbols, ['star']);
  const again = roll(list, { random: script(faces(4, 1)) });
  assert.equal(again.formula, 'go r', 'a space keeps the two parts apart');
  assert.deepEqual(again.draws.map((draw, i) => Math.ceil(draw * [6, 4, 4][i])), [4, 4, 1]);
  assert.equal(tryRoll([parts[0], { op: '-', text: 'r' }]).ok, false, 'signs dice have no signs');
});

test('a letter of signs dice that is another die in the new formula does not keep its face (Safeguard S66)', () => {
  // Alone, `o` is a red die; beside a `g`, it is a yellow one.
  const parts = edit(roll('oo', { notation: 'signs', random: random.seeded(1) }));
  for (const redistribute of MODES) {
    const [, second] = preview([{ text: 'g' }, ...parts], { redistribute });
    assert.deepEqual(second.dice.map((die) => [die.state, die.die]), [
      ['new', 'yellow'],
      ['new', 'yellow'],
      ['discarded', 'red'],
      ['discarded', 'red'],
    ]);
  }
});

// Saved formulas, tables, calculated dice and functions

const saved = (attack: string): RollOptions => ({ resolve: (name) => (name === 'attack' ? { formula: attack, notation: 'plain' } : name === 'bonus' ? 3 : undefined) });

test('a part with a saved formula gives the same again, and only the other parts change', () => {
  const outcome = roll('attack+bonus+1d6', { ...saved('2d6!'), random: script(faces(6, 6, 2, 4, 5)) });
  const parts = edit(outcome);
  assert.deepEqual(parts[0].dice?.map((die) => die.term), [null, null]);
  const list = rewrite(parts, ['attack', 'bonus', '2d6']);
  assert.deepEqual(preview(list).map((part) => part.unknown), [false, false, false]);
  const again = roll(list, { ...saved('2d6!'), random: script(faces(6, 1)) });
  assert.equal(again.total, 6 + 2 + 4 + 3 + 5 + 1);
  assert.deepEqual(again.dice.map((die) => die.reused), [true, true, true, true, false]);
});

test('when the text of the part changes, the dice of its saved formula are rolled again, and go nowhere else', () => {
  const parts = edit(roll('attack+1d6', { ...saved('2d6'), random: script(faces(6, 6, 2, 5)) }));
  const list = rewrite(parts, ['attack*2', '2d6']);
  for (const redistribute of MODES) {
    const [first, second] = preview(list, { redistribute });
    assert.equal(line([first, second]), 'd6 d2 | k5 n');
    assert.equal(first.unknown, true);
    assert.equal(roll(list, { ...saved('2d6'), redistribute, random: script(faces(6, 1, 1, 1)) }).total, 4 + 6);
  }
});

test('when the saved formula itself changed, its dice are rolled: no face goes to another die (Safeguard S66)', () => {
  const parts = edit(roll('attack+1d6', { ...saved('1d8+2d6'), random: script(faces(8, 7), faces(6, 6, 2, 5)) }));
  const outcome = roll(parts, { ...saved('2d6+1d8'), random: script(faces(6, 1, 1), faces(8, 1)) });
  assert.equal(outcome.total, 3 + 5);
  assert.deepEqual(outcome.dice.map((die) => die.reused), [false, false, false, true]);
  // The same with the dice of the program: it is asked for the ones that are missing, and only for them.
  const asked: DieRequest[] = [];
  const outside = roll(parts, { ...saved('2d6+1d8'), rollDice: (dice) => (asked.push(...dice), dice.map(() => 1)) });
  assert.equal(outside.total, 8);
  assert.deepEqual(asked.map((die) => die.sides), [6, 6, 8]);
});

test('when only the notation of a saved formula changed, its dice are rolled: the same text may be another die (Safeguard S66, D117)', () => {
  const eights: Notation = { ...plain, name: 'eights', read: (text, context) => plain.read(text.replace('d6', 'd8'), context) };
  const engine = createEngine({ notation: [plain, eights] });
  const named = (notation: string) => () => ({ formula: '1d6', notation });
  const parts = engine.edit(engine.roll('x+1', { resolve: named('plain'), random: script(faces(6, 6)) }));
  assert.deepEqual(parts[0].rolled?.names, [['x', '1d6', 'plain']]);
  const again = engine.roll(copy(parts), { resolve: named('eights'), random: script(faces(8, 1)) });
  assert.deepEqual(again.dice.map(({ max, value, reused }) => [max, value, reused]), [[8, 1, false]]);
  assert.equal(engine.roll(copy(parts), { resolve: named('plain'), random: NONE }).total, 7);
});

test('a name that is now an error, which a function caught, gives its die to no other one, and the same error keeps it (Safeguard S66)', () => {
  const own: RollFunction = {
    args: { min: 1, max: 1 },
    evaluate: ([arg], ctx) => {
      let sides = 12;
      try {
        sides = arg.number().value;
      } catch {
        // The name cannot be used, so the die is another one.
      }
      const dice = ctx.throwDice([sides]);
      return { items: [{ value: { kind: 'number', value: dice[0].value }, dice }] };
    },
  };
  const engine = createEngine({ notation: plain, functions: { add: { own } } });
  for (const nothing of [undefined, { error: 'No access.' }, { error: 5n } as never]) {
    const parts = engine.edit(engine.roll('own(x)', { resolve: () => 6, random: script(faces(6, 6)) }));
    assert.deepEqual(engine.roll(parts, { resolve: () => nothing, random: script(faces(12, 1)) }).dice.map(({ max, reused }) => [max, reused]), [[12, false]]);
    const caught = engine.edit(engine.roll('own(x)', { resolve: () => nothing, random: script(faces(12, 9)) }));
    assert.deepEqual(engine.roll(caught, { resolve: () => nothing, random: NONE }).total, 9);
    assert.equal(engine.roll(caught, { resolve: () => 6, random: script(faces(6, 1)) }).total, 1);
  }
});

/** A function that throws a die with as many faces as its argument says, or a d12 when the argument gives an error. */
const SAFE: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate: ([arg], ctx) => {
    let sides = 12;
    try {
      sides = arg.number().value;
    } catch {
      // The argument cannot be used, so the die is another one.
    }
    const dice = ctx.throwDice([sides]);
    return { items: [{ value: { kind: 'number', value: dice[0].value }, dice }] };
  },
};

test('when the formula of a table cell changed and its text did not, its dice are rolled (Safeguard S66, D117)', () => {
  const eights: Notation = { ...plain, name: 'eights', read: (text, context) => plain.read(text.replace('d6', 'd8'), context) };
  const engine = createEngine({ notation: [plain, eights] });
  const cell = (formula: string, notation = 'plain'): RollOptions => ({ table: () => ({ pick: (next) => (next(), { text: 'Goblin', formula: { formula, notation } }) }) });
  const parts = copy(engine.edit(engine.roll('[[T]]', { ...cell('1d6'), random: script([0.5], faces(6, 6)) })));
  assert.deepEqual(parts[0].rolled?.tables, [['T', 'Goblin', '1d6', 'plain']]);
  assert.equal(engine.roll(parts, { ...cell('1d6'), random: NONE }).total, 6);
  for (const other of [cell('1d8'), cell('1d6', 'eights')]) {
    assert.deepEqual(engine.roll(parts, { ...other, random: script(faces(8, 1)) }).dice.map(({ max, value, reused }) => [max, value, reused]), [[8, 1, false]]);
  }
  // The cell is text when nobody knows one of its names, and then it has no dice: the next die takes no number of them.
  const own = createEngine({ notation: plain, functions: { add: { own: SAFE } } });
  const named = (x: number | undefined): RollOptions => ({ resolve: () => x, table: () => ({ pick: (next) => (next(), { text: '1d6+x' }) }) });
  const known = own.edit(own.roll('own([[T]])', { ...named(0), random: script([0.5], faces(6, 6, 6)) }));
  assert.deepEqual(known[0].rolled?.tables, [['T', '1d6+x', '1d6+x', 'plain']]);
  assert.deepEqual(own.roll(known, { ...named(undefined), random: script(faces(12, 1)) }).dice.map(({ max, reused }) => [max, reused]), [[12, false]]);
});

test('a table that is now an error, which a function caught, gives its die to no other one (Safeguard S66)', () => {
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE } } });
  const six: RollOptions = { table: () => ({ pick: (next) => (next(), { text: '6' }) }) };
  const parts = copy(engine.edit(engine.roll('own([[T]])', { ...six, random: script([0.5], faces(6, 6)) })));
  assert.deepEqual(parts[0].rolled?.tables, [['T', '6', null]]);
  assert.equal(engine.roll(parts, { ...six, random: NONE }).total, 6);
  const noTable: RollOptions = { table: () => ({ error: 'No access.' }) };
  assert.deepEqual(engine.roll(parts, { ...noTable, random: script(faces(12, 1)) }).dice.map(({ max, reused }) => [max, reused]), [[12, false]]);
  const noRow: RollOptions = { table: () => ({ pick: (next) => (next(), { error: 'No row.' }) }) };
  assert.deepEqual(engine.roll(parts, { ...noRow, random: script(faces(12, 1)) }).dice.map(({ max, reused }) => [max, reused]), [[12, false]]);
  // A table that was an error has a row now, which takes a number. With another table, nobody can tell whose the old ones were.
  const two = (first: RollOptions): RollOptions => ({ table: (target, context) => (target === 'T' ? first : six).table?.(target, context) });
  const mixed = engine.edit(engine.roll('(own([[T]])+[[U]]+1d20)*1', { ...two(noTable), random: script(faces(12, 9), [0.5], faces(20, 20)) }));
  const row = engine.roll(mixed, { ...two(six), random: script([0.5], faces(6, 1), [0.5], faces(20, 2)) });
  assert.deepEqual(row.dice.map(({ value, reused }) => [value, reused]), [[1, false], [2, false]]);
  const wrong = engine.roll(mixed, { ...two(noRow), random: script([0.5], faces(12, 1), [0.5], faces(20, 2)) });
  assert.deepEqual(wrong.dice.map(({ value, reused }) => [value, reused]), [[1, false], [2, false]]);
  // The same error in the two rolls: nothing changed.
  const caught = engine.edit(engine.roll('own([[T]])', { ...noTable, random: script(faces(12, 9)) }));
  assert.equal(engine.roll(caught, { ...noTable, random: NONE }).total, 9);
});

/** A table where the random number of the row picks one of these cells. */
const rows = (...cells: string[]): RollOptions => ({ table: () => ({ pick: (next) => ({ text: cells[Math.floor(next() * cells.length)] }) }) });
const diceOf = (outcome: Outcome): [number, number, boolean][] => outcome.dice.map(({ max, value, reused }) => [max, value, reused === true]);

test('when the rows of a table that is read twice change places, no face goes to a die of another type (Safeguard S66)', async () => {
  const parts = copy(edit(roll('([[T]]+[[T]])*1', { ...rows('1d6', '1d8'), random: script([0], faces(6, 6), [0.9], faces(8, 8)) })));
  assert.deepEqual(diceOf(roll(parts, { ...rows('1d6', '1d8'), random: NONE })), [[6, 6, true], [8, 8, true]]);
  const now = rows('1d8', '1d6');
  const source = (): RollOptions['random'] => script(faces(8, 1), [0.9], faces(6, 2));
  assert.deepEqual(diceOf(roll(parts, { ...now, random: source() })), [[8, 1, false], [6, 2, false]]);
  // Each attempt of a roll that waits reads the tables from the first row again.
  for (const [table, random, dice] of [[rows('1d6', '1d8').table, NONE, [[6, 6, true], [8, 8, true]]], [now.table, source(), [[8, 1, false], [6, 2, false]]]] as const) {
    assert.deepEqual(diceOf(await rollAsync(parts, { random, table: (target, context) => Promise.resolve(table?.(target, context)) })), dice);
  }
});

test('a function that reads one table in two arguments, the last one first, is rolled again when nothing changed (C24)', () => {
  const last: RollFunction = {
    args: { min: 2, max: 2 },
    evaluate: ([a, b]) => {
      const second = b.number();
      const first = a.number();
      return { items: [{ value: { kind: 'number', value: 10 * first.value + second.value }, dice: [...first.item.dice, ...second.item.dice] }] };
    },
  };
  const engine = createEngine({ notation: plain, functions: { add: { last } } });
  const first = script([0], faces(6, 6), [0.9], faces(8, 8));
  const world = rows('1d6', '1d8');
  const one = engine.edit(engine.roll('last([[T]], [[T]])', { ...world, random: first }));
  assert.ok(engine.roll(one, { ...world, random: script(faces(6, 1), [0.9], faces(8, 2)) }).dice.every(({ reused }) => !reused));
  // With two tables, each one has its own order.
  const two = engine.edit(engine.roll('last([[T]], [[U]])', { ...world, random: script([0], faces(6, 6), [0.9], faces(8, 8)) }));
  assert.equal(engine.roll(two, { ...world, random: NONE }).total, 86);
});

test('the dice of an argument that failed take no number of the dice after them (Safeguard S66)', async () => {
  const second: RollFunction = {
    args: { min: 2, max: 2 },
    evaluate: ([a, b]) => {
      try {
        a.number();
      } catch {
        // Only the second argument is used.
      }
      const { value, item } = b.number();
      return { items: [{ value: { kind: 'number', value }, dice: item.dice }] };
    },
  };
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE, second } } });
  const same = async (formula: string, draws: number[], dice: unknown[], table?: RollOptions['table']): Promise<void> => {
    const world: RollOptions = { resolve: () => undefined, table };
    const parts = copy(engine.edit(engine.roll(formula, { ...world, random: script(draws) })));
    assert.deepEqual(diceOf(engine.roll(parts, { ...world, random: NONE })), dice, formula);
    const late = await engine.rollAsync(parts, { random: NONE, resolve: () => Promise.resolve(undefined), table: table && ((target, context) => Promise.resolve(table(target, context))) });
    assert.deepEqual(diceOf(late), dice, `rollAsync: ${formula}`);
  };
  await same('(own(x+1d20)+1d20)*1', [...faces(12, 10), ...faces(20, 8)], [[12, 10, true], [20, 8, true]]);
  await same('([[T]]+own(x+1d20)+1d20)*1', [0.5, ...faces(12, 10), ...faces(20, 8)], [[12, 10, true], [20, 8, true]], rows('5').table);
  // The roll stops to wait for U after it asked for the last d20, and then the first argument fails again: the d20 still waits for its number.
  const inside: RollOptions['table'] = (target) => ({ pick: (next) => (next(), target === 'T' ? { text: 'go', formula: { formula: '[[U]]', notation: 'plain' } } : { text: '5' }) });
  await same('second(x+1d20, ([[T]]+1d20)*1)', [0.5, 0.5, ...faces(20, 8)], [[20, 8, true]], inside);
});

test('a table that was an error and has a row now: the number of a die does not pick the row (Safeguard S66)', () => {
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE } } });
  const parts = copy(engine.edit(engine.roll('own([[T]])', { table: () => ({ error: 'No access.' }), random: script(faces(12, 12)) })));
  // The 12 of the d12 picks the last row: the one that falls now picks the first one.
  assert.deepEqual(diceOf(engine.roll(parts, { ...rows('6', '4'), random: script([0], faces(6, 1)) })), [[6, 1, false]]);
});

test('a name that was an error, which a function caught, and is a die now takes the die of the function, when it is of the same type', () => {
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE } } });
  const parts = engine.edit(engine.roll('own(attack)', { resolve: () => undefined, random: script(faces(12, 9)) }));
  assert.deepEqual(diceOf(engine.roll(parts, { ...saved('1d12'), random: script(faces(9, 2)) })), [[12, 9, true], [9, 2, false]]);
  assert.deepEqual(diceOf(engine.roll(parts, { ...saved('1d8'), random: script(faces(8, 3), faces(3, 2)) })), [[8, 3, false], [3, 2, false]]);
});

test('a name that is an error now, in a part that says nothing of it, leaves the part as it is (C23)', () => {
  const inverse: RollFunction = {
    args: { min: 1, max: 1 },
    evaluate: ([arg], ctx) => {
      try {
        arg.number();
      } catch {
        return { items: [{ value: { kind: 'number', value: 8 }, dice: [] }] };
      }
      return ctx.fail('Only for an error.');
    },
  };
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE, inverse } } });
  const at = (x: number | undefined): RollOptions => ({ resolve: () => x, ...rows('5') });
  const edited = (formula: string, draws: number[]): RollPart[] => engine.edit(engine.roll(formula, { ...at(6), random: script(draws) }));
  // The function of the name failed, so the trace does not have the 6. With a table, the types of the dice are not known either: the 12 of the d12 is the 8 of a d8.
  const unknown = edited('(own(inverse(x))+[[T]])*1', [...faces(12, 12), 0.5]);
  assert.deepEqual(unknown[0].rolled?.names, []);
  assert.deepEqual(diceOf(engine.roll(unknown, { ...at(undefined), random: NONE })), [[8, 8, true]]);
  // Without the table they are known, and compared.
  assert.deepEqual(diceOf(engine.roll(edited('own(inverse(x))', faces(12, 12)), { ...at(undefined), random: script(faces(8, 1)) })), [[8, 1, false]]);
});

test('a saved formula that cannot be read, in the two rolls, keeps the die of the function that caught its error', () => {
  const engine = createEngine({ notation: plain, functions: { add: { own: SAFE } } });
  const saved = (formula: string): RollOptions => ({ resolve: () => ({ formula, notation: 'plain' }) });
  const parts = engine.edit(engine.roll('own(x)', { ...saved('1+'), random: script(faces(12, 9)) }));
  assert.deepEqual(engine.roll(parts, { ...saved('1+'), random: NONE }).dice.map(({ value, reused }) => [value, reused]), [[9, true]]);
  assert.deepEqual(engine.roll(parts, { ...saved('2+4'), random: script(faces(6, 1)) }).dice.map(({ max, reused }) => [max, reused]), [[6, false]]);
});

test('when a saved formula is now a number, its dice go to no other die (Safeguard S66)', () => {
  const parts = edit(roll('attack*1d6', { ...saved('2d6'), random: script(faces(6, 6, 1, 3)) }));
  const now: RollOptions = { resolve: () => 3 };
  assert.deepEqual(roll(parts, { ...now, random: script(faces(6, 4)) }).dice.map((die) => [die.value, die.reused]), [[4, false]]);
  const asked: DieRequest[] = [];
  assert.equal(roll(parts, { ...now, rollDice: (dice) => (asked.push(...dice), dice.map(() => 2)) }).total, 6);
  assert.deepEqual(asked.map((die) => die.sides), [6]);
});

test('a number that changed is used, and the dice stay', () => {
  const at = (level: number): RollOptions => ({ resolve: () => level });
  const parts = edit(roll('(1d6+level)*2+(level)d6', { ...at(2), random: script(faces(6, 4, 5, 6)) }));
  assert.equal(roll(parts, { ...at(1), random: NONE }).breakdown, '([4]+1)*2+[5]');
  const more = roll(parts, { ...at(3), random: script(faces(6, 1)) });
  assert.equal(more.breakdown, '([4]+3)*2+[5, 6, 1]');
  assert.deepEqual(more.dice.map((die) => die.reused), [true, true, true, false]);
  // The program throws the one that is missing, with a number of its own.
  const asked: DieRequest[] = [];
  roll(parts, { ...at(3), rollDice: (dice) => (asked.push(...dice), dice.map(() => 1)) });
  assert.deepEqual(asked.map((die) => [die.reason, die.sides]), [['throw', 6]]);
});

/** Functions that may use a number as the faces of a die, or to choose what is rolled. */
const choosing = createEngine({
  functions: {
    add: {
      byArg: { args: { min: 1, max: 1 }, evaluate: ([n], ctx) => ({ items: [{ value: { kind: 'number', value: 0 }, dice: ctx.throwDice([n.number().value]) }] }) },
      either: { args: { min: 3, max: 3 }, evaluate: ([n, a, b]) => (n.number().value === 0 ? a : b).roll() },
    },
  },
});
/** The dice of a result, as `d20:19=` for an old one and `d20:19?` for one of now. */
const told = (outcome: Outcome): string => outcome.dice.map((die) => `d${die.max}:${die.rolls.join('>')}${die.reused ? '=' : '?'}`).join(' ');

/** Rolls `formula` with `n`, and its parts with `n` changed. Each new die shows 1 by the source and 2 by the program; gives both, and the dice the program was asked for. */
function withNumber(formula: string, before: number, after: number, shown: readonly number[], options: RollOptions = {}): { source: string; program: string; asked: number[][] } {
  const at = (n: number): RollOptions => ({ ...options, resolve: (name) => (name === 'n' ? n : options.resolve?.(name, {} as never)) });
  const parts = copy(choosing.edit(choosing.roll(formula, { ...at(before), random: random.sequence(shown) })));
  const asked: number[][] = [];
  const program = choosing.roll(parts, { ...at(after), random: () => 0, rollDice: (dice) => (asked.push(dice.map((die) => die.sides)), dice.map(() => 2)) });
  return { source: told(choosing.roll(parts, { ...at(after), random: () => 0 })), program: told(program), asked };
}

test('a number that changed and is the faces of a die gives no face to a die of another type (Safeguard S66)', () => {
  assert.deepEqual(withNumber('byArg(n)', 6, 20, [0.9]), { source: 'd20:1?', program: 'd20:2?', asked: [[20]] });
  assert.deepEqual(withNumber('1d(n)', 6, 20, [0.9]), { source: 'd20:1?', program: 'd20:2?', asked: [[20]] });
  assert.deepEqual(withNumber('(n)d(n)', 3, 2, faces(3, 3, 1, 2)), { source: 'd2:1? d2:1?', program: 'd2:2? d2:2?', asked: [[2, 2]] });
  // What was rolled before that die is of the same type, and stays.
  assert.deepEqual(withNumber('(n)d6*1d(n)', 6, 4, faces(6, 1, 2, 3, 4, 5, 6, 3)), { source: 'd6:1= d6:2= d6:3= d6:4= d4:1?', program: 'd6:1= d6:2= d6:3= d6:4= d4:2?', asked: [[4]] });
  // With the same number, nothing is rolled.
  assert.deepEqual(withNumber('byArg(n)*1d(n)', 6, 6, faces(6, 4, 5)), { source: 'd6:4= d6:5=', program: 'd6:4= d6:5=', asked: [] });
});

test('a number that changed gives the number of a die to no table, and the one of a table to no die (Safeguard S66)', () => {
  const table: RollOptions['table'] = () => ({ pick: (next) => ({ text: ['5', '6'][Math.floor(next() * 2)] }) });
  assert.deepEqual(withNumber('(n)d6*[[loot]]', 0, 1, [0.9], { table }), { source: 'd6:1?', program: 'd6:2?', asked: [[6]] });
  assert.deepEqual(withNumber('either(n, 1d6, [[loot]])*1d6', 0, 1, faces(6, 6, 5), { table }), { source: 'd6:1?', program: 'd6:2?', asked: [[6]] });
});

test('a saved die with a list of faces is not the die of the same ends when a number changes (Safeguard S66)', () => {
  const resolve: RollOptions['resolve'] = (name) => (name === 'odd' ? { formula: '1d[1,3,5]', notation: 'obsidiandiceroller' } : undefined);
  assert.equal(edit(roll('odd', { resolve, random: script(faces(3, 2)) }))[0].dice?.[0].die, 'd[1,3,5]');
  // The list is kept where a list is asked for. The number 0.5 is a 3 on the two dice.
  assert.equal(withNumber('odd*n', 1, 2, faces(3, 2), { resolve }).source, 'd5:3=');
  assert.equal(withNumber('either(n, odd, 1d5)', 0, 1, faces(3, 2), { resolve }).source, 'd5:1?');
});

test('an engine that does not have the notation of a saved formula still edits the roll', () => {
  const resolve: RollOptions['resolve'] = () => ({ formula: '1d[1,3,5]', notation: 'obsidiandiceroller' });
  const outcome = roll('odd*2+odd', { resolve, random: script(faces(3, 2, 3)) });
  const only = engineOfPackage({ notation: [plain] });
  // It knows only the ends of the die, as a list that an older version made, and gives the same roll again.
  assert.deepEqual(only.edit(outcome).map((part) => part.dice?.[0].die), ['d5', 'd5']);
  assert.equal(roll(only.edit(outcome), { resolve, random: NONE }).total, outcome.total);
});

test('when nobody can tell whose each number is, a number that changed rolls the part again (Safeguard S66)', () => {
  const resolve: RollOptions['resolve'] = (name) => (name === 'omen' ? { formula: '1g', notation: 'signs' } : undefined);
  // Dice of symbols are not in the list of the dice of a part.
  assert.equal(withNumber('either(n, 1d6, omen)*(n)d6', 0, 0, [0.9], { resolve }).source, 'd6:6=');
  assert.equal(withNumber('either(0, (n)d6, omen)', 1, 2, [0.9], { resolve }).source, 'd6:6= d6:1?');
  const both = createEngine({ functions: { add: { first: { args: { min: 2, max: 2 }, evaluate: (args) => args.map((arg) => arg.roll())[0] } } } });
  const at = (n: number): RollOptions => ({ resolve: (name) => (name === 'n' ? n : resolve(name, {} as never)) });
  for (const [formula, numbers, dice] of [['first((n)d6, omen)', [0.9, 0.9], 'd6:1? d6:1?'], ['first(n, omen)', [0.9], '']] as const) {
    const parts = both.edit(both.roll(formula, { ...at(1), random: random.sequence([...numbers]) }));
    assert.equal(told(both.roll(parts, { ...at(1), random: NONE })), dice && 'd6:6=');
    assert.equal(told(both.roll(parts, { ...at(2), random: () => 0 })), dice);
  }
});

test('the digits of a d36% keep their places when a number changes (Safeguard S66)', () => {
  const at = (n: number): RollOptions => ({ notation: 'obsidiandiceroller', resolve: () => n });
  const parts = edit(roll('(n)d36%', { ...at(1), random: script(faces(3, 2), faces(6, 5)) }));
  const outcome = roll(parts, { ...at(2), random: script(faces(3, 1), faces(6, 4)) });
  assert.deepEqual(outcome.dice.map((die) => [die.rolls, die.reused]), [[[25], true], [[14], false]]);
  // The 1 of a d16% is no die, and it takes a number too.
  const ones = edit(roll('(n)d16%', { ...at(1), random: script([0], faces(6, 5)) }));
  assert.deepEqual(roll(ones, { ...at(2), random: script([0], faces(6, 4)) }).dice.map((die) => [die.rolls, die.reused]), [[[15], true], [[14], false]]);
});

test('a number that changed keeps the dice of a part with more than one type, each on its type (Safeguard S66)', () => {
  const old = (...dice: string[]): string => dice.map((die) => `${die}=`).join(' ');
  const stays = (formula: string, shown: number[], dice: string): void => assert.deepEqual(withNumber(formula, 1, 2, shown), { source: dice, program: dice, asked: [] });
  // The number is read before the dice.
  stays('(n+1d20+1d6)*1', [...faces(20, 17), ...faces(6, 5)], old('d20:17', 'd6:5'));
  stays('(n+2d6!+1d4)*1', [...faces(6, 6, 2, 3), ...faces(4, 1)], old('d6:6', 'd6:2', 'd6:3', 'd4:1'));
  // A notation may throw a die again at once, or after all the dice of the term.
  stays('(n+3d6ro1+1d4)*1', [...faces(6, 1, 5, 4, 1, 2), ...faces(4, 3)], old('d6:1>5', 'd6:4', 'd6:1>2', 'd4:3'));
  const after = withNumber('(n+3d6r=1+1d4)*1', 1, 2, [...faces(6, 1, 4, 1, 5, 2), ...faces(4, 3)], { notation: 'obsidiandiceroller' });
  assert.deepEqual([after.source, after.asked], [old('d6:1>5', 'd6:4', 'd6:1>2', 'd4:3'), []]);
  stays('(n+1d1+1d6)*1', [0, ...faces(6, 4)], old('d1:1', 'd6:4'));
  // The same face may be on a die twice. Here each number is on the second 1.
  for (const list of ['1,1,2', '2,1,1']) {
    const { source, asked } = withNumber(`(n+1d[${list}]+1d6)*1`, 1, 2, [list === '1,1,2' ? 0.5 : 0.9, ...faces(6, 4)], { notation: 'obsidiandiceroller' });
    assert.deepEqual([source, asked], [old('d2:1', 'd6:4'), []]);
  }
  // A function that rolls a term twice throws all the dice of the first time before the second one.
  const late = ALL.find((one) => one.name === 'obsidiandiceroller') as Notation;
  const again = createEngine({ notation: {
    ...late,
    name: 'again',
    functions: { again: { args: { min: 3, max: 3 }, evaluate: ([n, arg, other]) => ({ items: [{ value: { kind: 'number', value: 1 }, dice: [n, arg, arg, other].flatMap((one) => one.roll().items).flatMap((item) => item.dice) }] }) } },
    read(source, context) {
      const args = [...source.matchAll(/[^;]+/g)].map(({ index: start, 0: one }) => ({ start, end: start + one.length, expr: late.read(' '.repeat(start) + one, context).tree }));
      return { tree: context.build.call({ name: 'again', args, start: 0, end: source.length }) };
    },
  } });
  const at = (n: number): RollOptions => ({ resolve: () => n });
  const twice = again.roll('n;2d6r=1;1d4', { ...at(1), random: script(faces(6, 1, 2, 3, 1, 4, 5), faces(4, 3)) });
  assert.equal(told(twice), 'd6:1>3? d6:2? d6:1>5? d6:4? d4:3?');
  assert.equal(told(again.roll(copy(again.edit(twice)), { ...at(2), random: NONE })), old('d6:1>3', 'd6:2', 'd6:1>5', 'd6:4', 'd4:3'));
  // `preview` said so.
  const parts = choosing.edit(choosing.roll('(n+1d20+1d6)*1', { resolve: () => 1, random: script(faces(20, 17), faces(6, 5)) }));
  assert.equal(line(choosing.preview(parts)), 'k17 k5');
  // At the first die of another type, what is left is rolled: the d4 is now a d8, and the d6 after it is thrown again too.
  assert.deepEqual(withNumber('1d20*1d(n)*1d6', 4, 8, [...faces(20, 17), ...faces(4, 3), ...faces(6, 5)]), { source: 'd20:17= d8:1? d6:1?', program: 'd20:17= d8:2? d6:2?', asked: [[6, 8]] });
});

test('a part with dice of more than one type is rolled again when its numbers do not say whose they are (Safeguard S66)', () => {
  // Here the explosion comes before the second throw of the die that showed 1. Nothing in the result says so.
  const formula = '(n+2d6!r=1+1d20)*1';
  const shown = [...faces(6, 6, 1, 2, 4), ...faces(20, 17)];
  const late: RollOptions = { notation: 'obsidiandiceroller' };
  assert.equal(withNumber(formula, 1, 1, shown, late).source, 'd6:6= d6:1>4= d6:2= d20:17=');
  const changed = withNumber(formula, 1, 2, shown, late);
  assert.ok(!changed.source.includes('=') && !changed.program.includes('='), JSON.stringify(changed));
  // The dice of a saved formula are not checked with the list. A face that one does not have proves nothing, and no number of before is used.
  const at = (n: number): RollOptions => ({ resolve: (name) => (name === 'n' ? n : { formula: '2d6+1d20', notation: 'plain' }) });
  const parts = copy(edit(roll('n*attack', { ...at(1), random: script(faces(6, 6, 2), faces(20, 11)) })));
  assert.equal(told(roll(parts, { ...at(2), random: NONE })), 'd6:6= d6:2= d20:11=');
  (parts[0].dice as PartDie[])[0].rolls = [9];
  (parts[0].rolled as { faces: number[] }).faces[0] = 9;
  assert.equal(told(roll(parts, { ...at(2), random: () => 0 })), 'd6:1? d6:1? d20:1?');
});

test('in one part too, a digit of a d36% is not a d3 or a d6 (Safeguard S66)', () => {
  const resolve: RollOptions['resolve'] = (name) => (name === 'tens' ? { formula: '1d36%', notation: 'obsidiandiceroller' } : name === 'sixes' ? { formula: '1d66%', notation: 'obsidiandiceroller' } : undefined);
  assert.equal(withNumber('either(n, 2d6, sixes)', 0, 1, faces(6, 5, 4), { resolve }).source, 'd66:11?');
  assert.equal(withNumber('either(n, sixes, 2d6)', 0, 1, faces(6, 5, 4), { resolve }).source, 'd6:1? d6:1?');
  assert.equal(withNumber('either(n, 1d3*1d6, tens)', 0, 1, [...faces(3, 2), ...faces(6, 4)], { resolve }).source, 'd36:11?');
  // The one that is still asked for keeps its two digits, with a die of another type after it.
  assert.equal(withNumber('n*tens*1d8', 1, 2, [...faces(3, 2), ...faces(6, 4), ...faces(8, 7)], { resolve }).source, 'd36:24= d8:7=');
});

test('when a part stops being the same, the dice that waited for its numbers are thrown now, by the program too (Safeguard S66)', () => {
  // The `1d6` is written in the part, so it is asked for before the name is read.
  const parts = edit(roll('attack*1d6', { ...saved('1d6'), random: script(faces(6, 6, 5)) }));
  assert.equal(told(roll(parts, { ...saved('1d8'), random: () => 0 })), 'd8:1? d6:1?');
  const asked: number[][] = [];
  const rollDice = (dice: readonly DieRequest[]): number[] => (asked.push(dice.map((die) => die.sides)), dice.map(() => 2));
  assert.equal(told(roll(parts, { ...saved('1d8'), rollDice, random: NONE })), 'd8:2? d6:2?');
  assert.deepEqual(asked, [[8], [6]]);
  // With explosions, which are asked for after the first throws.
  assert.deepEqual(withNumber('1d(n)!*2d6!', 6, 20, faces(6, 6, 1, 6, 1, 1)), { source: 'd20:1? d6:1? d6:1?', program: 'd20:2? d6:2? d6:2?', asked: [[6, 6, 20]] });
});

test('a new explosion of a number that changed takes no number of an old die', () => {
  // With 4, the 4 explodes too. The dice of before stay, and only its explosion is thrown.
  assert.deepEqual(withNumber('3d6!>(n)', 5, 4, faces(6, 6, 1, 4, 3)), { source: 'd6:6= d6:1= d6:4= d6:1? d6:3=', program: 'd6:6= d6:1= d6:4= d6:2? d6:3=', asked: [[6]] });
});

test('when a number changed, an old die keeps its number, with rollDice and without it', () => {
  const both = (formula: string, before: RollOptions, after: RollOptions, shown: readonly number[], { face = 4, ...shared }: RollOptions & { face?: number } = {}): [string, DieRequest[]] => {
    // Every new die shows `face`.
    const now = (): number => (face - 0.5) / 6;
    const parts = copy(edit(roll(formula, { ...shared, ...before, random: random.sequence([...shown]) })));
    const source = roll(parts, { ...shared, ...after, random: now });
    const asked: DieRequest[] = [];
    const program = roll(parts, { ...shared, ...after, random: now, rollDice: (dice) => (asked.push(...dice), dice.map(() => null)) });
    assert.deepEqual(unnamed(program), unnamed(source));
    const ids = source.dice.flatMap((die) => die.thrownIds);
    assert.equal(new Set(ids).size, ids.length);
    return [source.dice.map((die) => `${die.reused ? die.rolls.join('>') : '?'}:${die.thrownIds.join('+')}`).join(' '), asked];
  };
  const n = (value: number): RollOptions => ({ resolve: () => value });

  // The 4 and the 3 explode now, and each explosion is a new die.
  const [explosions, asked] = both('3d6!>(n)', n(5), n(3), [0.9, 0.1, 0.5, 0.4], { face: 1 });
  assert.equal(explosions, '6:0 1:1 4:2 ?:4 3:3 ?:5');
  assert.deepEqual(asked.map((die) => [die.reason, die.thrownId, die.from]), [['explosion', 4, 2], ['explosion', 5, 3]]);
  // The 5 does not explode any more: the die that its explosion made is the second one.
  assert.equal(both('3d6!>(n)', n(5), n(6), faces(6, 5, 1, 3, 4))[0], '5:0 1:1 3:2');
  // More dice and fewer. The two dice that show 3 are the second one and the one of the explosion.
  assert.equal(both('(n)d6!', n(2), n(3), faces(6, 6, 3, 3))[0], '6:0 ?:3 3:2 3:1');
  assert.equal(both('(n)d6!', n(2), n(1), faces(6, 6, 3, 3))[0], '6:0 3:1');

  // A die that is thrown again keeps its number. When its second throw is now a die of its own, that one has a new number.
  assert.equal(both('(n)d6r1', n(2), n(3), faces(6, 1, 5, 5))[0], '?:0 5:1 5:2');
  assert.equal(both('3d6r<(n)', n(1), n(2), faces(6, 2, 5, 4))[0], '?:0 5:1 4:2');
  assert.equal(both('3d6r<(n)', n(2), n(1), faces(6, 2, 5, 4, 3))[0], '2:0 5:3 4:1');
  // As many dice as before, and all of them old, but not one for each die of before.
  assert.equal(both('3d6r<(n)', n(3), n(1), faces(6, 5, 6, 3, 4))[0], '5:0 6:1 3:2');
  assert.equal(both('3d6r<(n)', n(3), n(1), faces(6, 5, 3, 4, 6))[0], '5:0 3:1 4:3');
  // A die that waits for a throw of now is asked for with the number it had.
  assert.deepEqual(both('1d6r<(n)', n(1), n(2), faces(6, 2))[1].map((die) => [die.reason, die.thrownId]), [['reroll', 0]]);

  // An explosion that a reroll took away is in no result, and takes the number of no other die: here, the one that shows 1.
  assert.equal(both('2d6!!r1*(n)d6', n(1), n(2), faces(6, 6, 1, 4, 1, 2, 3))[0], '6>1>4:0 1>2:2 3:3 ?:4');
  assert.equal(both('(n)d6!!', n(2), n(3), faces(6, 6, 2, 2))[0], '?:0+3 2:2 2:1');

  // Here the rerolls come after every die was thrown.
  const obsidian: RollOptions = { notation: 'obsidiandiceroller' };
  assert.equal(both('3d6r=1*n', n(1), n(2), faces(6, 1, 5, 2, 5), obsidian)[0], '1>5:0 5:1 2:2');
  assert.equal(both('(n)d66%', n(2), n(3), faces(6, 5, 2, 2, 5), obsidian)[0], '52:0+1 25:2+3 ?:4+5');
  // Dice of two types are like dice of one.
  assert.equal(both('1d8*2d6*(n)d6', n(1), n(2), [0.9, ...faces(6, 1, 2, 3)])[0], '8:0 1:1 2:2 3:3 ?:4');
});

test('a table gives the same row, and is picked again when its cell changed or its part did', () => {
  const table = (cells: readonly string[]): RollOptions => ({ table: () => ({ pick: (next) => ({ text: cells[Math.floor(next() * cells.length)] }) }) });
  const outcome = roll('[[loot]]+1d6', { ...table(['1d6', '2d6']), random: script([0.75], faces(6, 3, 4, 5)) });
  const parts = edit(outcome);
  assert.equal(outcome.total, 12);
  assert.equal(roll(parts, { ...table(['1d6', '2d6']), random: NONE }).total, 12);
  const other = roll(parts, { ...table(['1d8', '1d8']), random: script(faces(8, 8)) });
  assert.equal(other.total, 8 + 5);
  assert.equal(preview(rewrite(parts, ['[[loot]]*2', '1d6']))[0].unknown, true);
});

test('a calculated count keeps its dice while the part is the same', () => {
  const parts = partsOf('(1d6)d6+1d6', [2, 3, 4, 5]);
  assert.equal(roll(rewrite(parts, ['(1d6)d6', '1d6+1']), { random: NONE }).total, 7 + 5 + 1);
  const changed = preview(rewrite(parts, ['(1d6)d6kh1', '1d6']));
  assert.equal(line(changed), 'd2 d3 d4 | k5');
  assert.equal(changed[0].unknown, true);
});

test('the dice that a function of the program rolls are kept while the part is the same', () => {
  const engine = createEngine({ functions: { add: { luck: { args: { min: 0, max: 0 }, evaluate: (_args, ctx) => ctx.rollDie(6) } } } });
  const parts = engine.edit(engine.roll('luck()+1d6', { random: script(faces(6, 4, 5)) }));
  assert.equal(engine.roll(parts, { random: NONE }).total, 9);
  assert.equal(line(engine.preview(parts)), 'k4 | k5');
});

test('rollAsync loads the names and the tables of a list, and gives the same roll', async () => {
  const parts = edit(roll('attack+1d6', { ...saved('2d6!'), random: script(faces(6, 6, 2, 4, 5)) }));
  const list = rewrite(parts, ['attack', '2d6!']);
  const late: RollOptions = { resolve: () => Promise.resolve({ formula: '2d6!', notation: 'plain' }) as never };
  const now = roll(list, { ...saved('2d6!'), random: script(faces(6, 6, 1)), rollId: 'x' });
  assert.deepEqual(await rollAsync(list, { ...late, random: script(faces(6, 6, 1)), rollId: 'x' }), now);
});

// The dice of the program

test('rollDice is asked only for the dice that are missing, with numbers that no old die has', () => {
  const parts = rewrite(partsOf('3d6!+1d8', [3, 5, 6, 2, 4]), ['5d6!', '1d8']);
  const asked: DieRequest[][] = [];
  const rollDice = (dice: readonly DieRequest[]): number[] => {
    asked.push([...dice]);
    return dice.map(() => (asked.length === 1 ? 6 : 1));
  };
  const outcome = roll(parts, { rollDice, random: NONE });
  assert.equal(outcome.breakdown.startsWith('[3, 5, 6!, 2, 6!, 1, 6!, 1]'), true);
  assert.deepEqual(asked.map((group) => group.map((die) => [die.reason, die.thrownId, die.from])), [
    [['throw', 5, null], ['throw', 6, null]],
    [['explosion', 7, 5], ['explosion', 8, 6]],
  ]);
  assert.equal(new Set(outcome.dice.flatMap((die) => die.thrownIds)).size, outcome.dice.length);
  // A die that falls again keeps its number.
  const rerolled: DieRequest[] = [];
  roll(rewrite(partsOf('2d6', [1, 4]), ['2d6r1']), { rollDice: (dice) => (rerolled.push(...dice), dice.map(() => 5)) });
  assert.deepEqual(rerolled.map((die) => [die.reason, die.thrownId]), [['reroll', 0]]);
  assert.throws(() => roll(parts, { rollDice: (dice) => dice.map(() => 9) }), /for the die 5, which has 6 faces|die 5/);
});

test('when nothing is missing, rollDice is not called', () => {
  roll(rewrite(partsOf('3d6', [3, 5, 6]), ['2d6']), { rollDice: NONE as never, random: NONE });
});

// A notation that reads a whole sum as one call

/** An engine that reads with `notation`, and has the others for the saved formulas. */
const oneCall = (notation: Notation = whole, config: RollOptions = {}): DiceEngine => createEngine({ notation: [notation, ...ALL], ...config } as never);
/** The parts of some formulas, each one rolled alone with the faces of its dice, given as `[sides, face]`. */
const fallen = (engine: DiceEngine, ...rolls: [formula: string, ...dice: [sides: number, face: number][]][]): RollPart[] =>
  rolls.flatMap(([formula, ...dice]) => copy(engine.edit(engine.roll(formula, { random: script(...dice.map(([sides, face]) => faces(sides, face))) }))));

/** Rolls a list in every way, checks that they agree, and gives the dice as `told` does. Each new die shows 1. */
function everyWay(engine: DiceEngine, parts: readonly RollPart[], options: RollOptions = {}): { dice: string; ids: number[]; asked: number[]; outcome: Outcome } {
  const source = engine.roll(parts, { ...options, random: () => 0 });
  const asked: DieRequest[] = [];
  // The source gives the row of a table, and no die.
  const program = engine.roll(parts, { ...options, random: () => 0, rollDice: (list) => (asked.push(...list), list.map(() => 1)) });
  assert.deepEqual(told(program), told(source));
  const ids = source.dice.flatMap((die) => die.thrownIds);
  assert.deepEqual(program.dice.flatMap((die) => die.thrownIds), ids);
  assert.equal(new Set(ids).size, ids.length);
  // What was asked for is what is new. A new die may be thrown again.
  const fresh = source.dice.filter((die) => !die.reused).flatMap((die) => die.thrownIds);
  assert.deepEqual(asked.filter((die) => die.reason !== 'reroll').map((die) => die.thrownId).sort((a, b) => a - b), fresh.sort((a, b) => a - b));
  return { dice: told(source), ids, asked: asked.map((die) => die.sides), outcome: source };
}

for (const notation of [whole, together]) {
  test(`a list that is one call keeps the dice of its first parts, and rolls the new ones (${notation.name})`, async () => {
    const engine = oneCall(notation);
    const parts = [...fallen(engine, ['1d6', [6, 5]]), { text: '1d4' }];
    assert.equal(parts.length, 2);
    assert.deepEqual(engine.check(parts), { ok: true, end: 7, notation: notation.name });
    for (const redistribute of MODES) {
      const said = engine.preview(parts, { redistribute });
      assert.equal(line(said), 'k5 | ');
      assert.deepEqual(said.map((part) => part.unknown), [true, true]);
      const { dice, ids, asked, outcome } = everyWay(engine, parts, { redistribute });
      assert.deepEqual([dice, ids, asked, outcome.total], ['d6:5= d4:1?', [0, 1], [4], 6]);
      assert.deepEqual(unnamed(await engine.rollAsync(parts, { redistribute, random: () => 0 })), unnamed(outcome));
      assert.equal(engine.roll(outcome.formula, { random: random.sequence(outcome.draws) }).total, 6);
      // The result has one part, and it can be edited like any other.
      const again = copy(engine.edit(outcome));
      assert.deepEqual(again.map((part) => part.text), ['1d6+1d4']);
      assert.equal(engine.roll(again, { random: NONE }).total, 6);
      // Now it has dice of two types, and keeps them all.
      const more = everyWay(engine, [...again, { op: '-', text: '2d6' }], { redistribute });
      assert.deepEqual([more.dice, more.ids, more.asked, more.outcome.total], ['d6:5= d4:1= d6:1? d6:1?', [0, 1, 2, 3], [6, 6], 4]);
    }
  });
}

test('in a list that is one call, the dice of a part that comes after a new or a changed one are rolled again', () => {
  const engine = oneCall();
  const [a, b, c] = fallen(engine, ['2d6', [6, 5], [6, 4]], ['1d8', [8, 7]], ['1d6', [6, 3]]);
  const go = (...parts: RollPart[]): string[] => [line(engine.preview(parts)), everyWay(engine, parts).dice];
  assert.deepEqual(go(a, b, c), ['k5 k4 | k7 | k3', 'd6:5= d6:4= d8:7= d6:3=']);
  assert.deepEqual(go(c, a), ['k3 | k5 k4', 'd6:3= d6:5= d6:4=']);
  assert.deepEqual(go({ text: '1d6' }, a), [' | d5 d4', 'd6:1? d6:1? d6:1?']);
  assert.deepEqual(go(a, { text: '2' }, c), ['k5 k4 |  | d3', 'd6:5= d6:4= d6:1?']);
  assert.deepEqual(go(a, { ...b, text: '2d8' }, c), ['k5 k4 | d7 | d3', 'd6:5= d6:4= d8:1? d8:1? d6:1?']);
  // A sign is not a change of the dice, and a part that is out of the formula changes nothing for the others.
  assert.deepEqual(go({ ...a, op: '-' }, { ...b, op: '-' }), ['k5 k4 | k7', 'd6:5= d6:4= d8:7=']);
  assert.deepEqual(go({ ...b, text: '' }, a, c), ['d7 | k5 k4 | k3', 'd6:5= d6:4= d6:3=']);
  const marked = copy(a);
  (marked.dice as PartDie[])[0].out = true;
  assert.deepEqual(go(marked, b), ['d5 d4 | d7', 'd6:1? d6:1? d8:1?']);
  // With only one part in the formula, the call is of that part, as before.
  assert.deepEqual(engine.preview([a, { text: '' }]).map((part) => part.unknown), [false, false]);
});

test('the parts of a list that is one call may come from two results, and no two dice have the same number', () => {
  const engine = oneCall();
  const [a, b] = fallen(engine, ['2d6', [6, 5], [6, 5]], ['1d6!', [6, 6], [6, 5]]);
  const { dice, ids } = everyWay(engine, [a, b, { text: '1d6' }]);
  assert.deepEqual([dice, ids], ['d6:5= d6:5= d6:6= d6:5= d6:1?', [0, 1, 2, 3, 4]]);
});

test('in a list that is one call, a die takes no number of a die of another type (Safeguard S66)', () => {
  // `together` throws the first dice of every part before the explosions, so the d4 comes in the place of the explosion.
  const other = oneCall(together);
  const parts = [...fallen(other, ['1d6!', [6, 6], [6, 3]]), { text: '1d4' }];
  assert.deepEqual([line(other.preview(parts)), everyWay(other, parts).dice], ['k6 k3 | ', 'd6:6= d4:1? d6:1?']);
  // In a list of faces, the type says what is on each one.
  const engine = oneCall();
  const listed = fallen(engine, ['1d[1,3,5]', [3, 2]]);
  assert.equal(everyWay(engine, [...listed, { text: '1d5' }]).dice, 'd5:3= d5:1?');
  // A digit of a `d66%` is not a d6, and no d6 is one. The number that changed leaves a face with no die.
  const at = (n: number): RollOptions => ({ resolve: (name) => (name === 'n' ? n : { formula: '1d66%', notation: 'obsidiandiceroller' }) });
  const rolled = (formula: string): RollPart[] => copy(engine.edit(engine.roll(formula, { ...at(2), random: script(faces(6, 5, 4)) })));
  assert.equal(everyWay(engine, [...rolled('(n)d6'), { text: 'tens' }], at(1)).dice, 'd6:5= d66:11?');
  assert.equal(everyWay(oneCall(together), [...fallen(oneCall(together), ['1d6', [6, 5]]), { text: 'tens' }], at(1)).dice, 'd66:11? d6:1?');
  // The dice of symbols of a saved formula are asked for before the d6, and take nothing from it. Then the roll fails: a sum has no symbols.
  const symbols = oneCall(together, { resolve: () => ({ formula: '1g', notation: 'signs' }) });
  const asked: DieRequest[] = [];
  const failed = symbols.tryRoll([...fallen(symbols, ['1d6', [6, 5]]), { text: 'omen' }], { rollDice: (dice) => (asked.push(...dice), dice.map(() => 1)) });
  assert.ok(!failed.ok);
  assert.deepEqual(asked.map((die) => Array.isArray(die.faces?.[0])), [true]);
});

test('a part whose numbers may be of any die is rolled again in a list that is one call, and preview says so (Safeguard S66)', () => {
  const resolve: RollOptions['resolve'] = (name) => ({ formula: ({ one: '2d6!', mixed: '1d6!+1d4', again: '1d6ro1+1d4', simple: '1d6+1d4', tens: '1d36%', single: '1d1+1d6' } as Record<string, string>)[name], notation: name === 'tens' ? 'obsidiandiceroller' : 'plain' });
  const engine = oneCall(whole, { resolve, table: () => ({ pick: (next) => ({ text: ['3', '1d6'][Math.floor(next() * 2)] }) }) });
  const go = (formula: string, shown: number[]): [string, string] => {
    const list = [...copy(engine.edit(engine.roll(formula, { random: random.sequence(shown) }))), { text: '1d6' }];
    return [line(engine.preview(list)), everyWay(engine, list).dice];
  };
  assert.deepEqual(go('one', faces(6, 6, 2, 3)), ['k6!2 k3 | ', 'd6:6= d6:2= d6:3= d6:1?']);
  assert.deepEqual(go('simple', [...faces(6, 2), ...faces(4, 3)]), ['k2 k3 | ', 'd6:2= d4:3= d6:1?']);
  assert.deepEqual(go('tens', [...faces(3, 2), ...faces(6, 5)]), ['k25 | ', 'd36:25= d6:1?']);
  assert.deepEqual(go('single', [0, ...faces(6, 4)]), ['k1 k4 | ', 'd1:1= d6:4= d6:1?']);
  // Dice of two types, with an explosion, a die thrown again or a table.
  assert.deepEqual(go('mixed', [...faces(6, 6, 2), ...faces(4, 3)]), ['k6!2 k3 | ', 'd6:6= d6:2= d4:3= d6:1?']);
  assert.deepEqual(go('again', [...faces(6, 1, 2), ...faces(4, 3)]), ['k1>2 k3 | ', 'd6:1>2= d4:3= d6:1?']);
  // The row of a table is a number too, and it is chosen again with the die.
  assert.deepEqual(go('[[loot]]', [0.1]), [' | ', 'd6:1?']);
  assert.deepEqual(go('[[loot]]', [0.9, ...faces(6, 4)])[0], 'd4 | ');
});

test('in a list that is one call, a name of a new part changes nothing for the others, and a saved formula that changed rolls them again', () => {
  const at = (names: Record<string, number | string>): RollOptions => ({ resolve: (name) => (typeof names[name] === 'string' ? { formula: names[name], notation: 'plain' } : names[name]) });
  const engine = oneCall();
  const go = (formula: string, before: RollOptions, after: RollOptions, shown: number[], text: string): [string, string] => {
    const list = [...copy(engine.edit(engine.roll(formula, { ...before, random: random.sequence(shown) }))), { text }];
    return [line(engine.preview(list)), everyWay(engine, list, after).dice];
  };
  const shown = faces(6, 5, 4);
  assert.deepEqual(go('2d6', {}, at({ bonus: 3 }), shown, 'bonus'), ['k5 k4 | ', 'd6:5= d6:4=']);
  assert.deepEqual(go('2d6', {}, at({ attack: '1d8' }), shown, 'attack'), ['k5 k4 | ', 'd6:5= d6:4= d8:1?']);
  // `together` reads the name before it throws the dice that are old.
  const early = oneCall(together);
  assert.equal(everyWay(early, [...fallen(early, ['2d6', [6, 5], [6, 4]]), { text: 'attack' }], at({ attack: '3+4' })).dice, 'd6:5= d6:4=');
  // A number that changed: the dice stay while they are of the same type.
  assert.deepEqual(go('(n)d6', at({ n: 2 }), at({ n: 3 }), shown, '1d8'), ['k5 k4 | ', 'd6:5= d6:4= d6:1? d8:1?']);
  assert.deepEqual(go('1d6+1d(n)', at({ n: 6 }), at({ n: 4 }), shown, '1d8'), ['k5 k4 | ', 'd6:5= d4:1? d8:1?']);
  assert.deepEqual(go('n+2d6', at({ n: 6 }), at({ n: 4 }), shown, '1d8'), ['k5 k4 | ', 'd6:5= d6:4= d8:1?']);
  assert.deepEqual(go('attack', at({ attack: '2d6' }), at({ attack: '3d6' }), shown, '1d8'), ['k5 k4 | ', 'd6:1? d6:1? d6:1? d8:1?']);
  assert.deepEqual(go('attack+1d6', at({ attack: '1d6' }), at({ attack: 3 }), shown, '1d8'), ['k5 k4 | ', 'd6:1? d8:1?']);
  // Two results read the same name, and it was not the same saved formula: the second part is not what it was, or the first one is not.
  const rolled = (attack: string | number, dice: number[]): RollPart[] => copy(engine.edit(engine.roll('attack', { ...at({ attack }), random: random.sequence(dice) })));
  const two = [...rolled('1d6', faces(6, 5)), ...rolled('1d4+1', faces(4, 2))];
  assert.equal(line(engine.preview(two)), 'k5 | d2');
  assert.equal(everyWay(engine, two, at({ attack: '1d6' })).dice, 'd6:5= d6:1?');
  // The same text in another notation is another saved formula too, and a part of 2.6.0 does not say which one it was.
  const mixed = [...rolled('1d6', faces(6, 5)), ...rolled('1d6', faces(6, 4))];
  assert.equal(line(engine.preview(mixed)), 'k5 | k4');
  const [[name]] = (mixed[1].rolled as NonNullable<RollPart['rolled']>).names.splice(0, 1, ['attack', '1d6', 'basic']);
  assert.equal(line(engine.preview(mixed)), 'k5 | d4');
  (mixed[1].rolled as NonNullable<RollPart['rolled']>).names[0] = [name, '1d6'];
  assert.equal(line(engine.preview(mixed)), 'k5 | k4');
});

test('a die of one face in a list that is one call is old when its part is', () => {
  const engine = oneCall();
  const [a] = fallen(engine, ['1d1+1d6', [1, 1], [6, 5]]);
  const { dice } = engine.roll([a, { text: '2d1' }], { random: () => 0 });
  assert.deepEqual(dice.map((die) => [die.max, die.reused]), [[1, true], [6, true], [1, false], [1, false]]);
  assert.deepEqual(engine.roll([{ text: '1d1' }, a], { random: () => 0 }).dice.map((die) => die.reused), [false, false, false]);
});

test('a call that covers only some of the parts, or is not at the top, makes one list too', () => {
  // The pair of `whole` inside something else: in parentheses, or with one more part beside it.
  const inside = (name: string, wrap: (inner: ReturnType<Notation['read']>['tree'], text: string, build: Parameters<Notation['read']>[1]['build']) => ReturnType<Notation['read']>['tree']): Notation => ({
    ...whole,
    name,
    read: (text, context) => ({ tree: wrap(whole.read(text, context).tree, text, context.build) }),
  });
  const engine = oneCall(inside('wrapped', (expr, text, build) => build.paren({ expr, start: 0, end: text.length })));
  assert.equal(everyWay(engine, [...fallen(engine, ['1d6', [6, 5]]), { text: '1d4' }]).dice, 'd6:5= d4:1?');
  // The last number of a sum is out of the call.
  const last: Notation = {
    ...whole,
    name: 'last',
    read(text, context) {
      const at = /[+](\d+)$/.exec(text);
      if (!at) return whole.read(text, context);
      const { build } = context;
      return { tree: build.binary({ op: '+', left: whole.read(text.slice(0, at.index), context).tree, right: build.number({ value: Number(at[1]), start: at.index + 1, end: text.length }) }) };
    },
  };
  const some = oneCall(last);
  const parts = fallen(some, ['1d6', [6, 5]]);
  const { dice, outcome } = everyWay(some, [...parts, { text: '1d4' }, { text: '7' }]);
  assert.deepEqual([dice, outcome.total, some.edit(outcome).map((part) => part.text)], ['d6:5= d4:1?', 13, ['1d6+1d4', '7']]);
  // With the number alone beside it, each part is in a node of its own, and nothing is joined.
  assert.deepEqual(some.preview([...parts, { text: '7' }]).map((part) => part.unknown), [false, false]);
  // Here only the terms that explode are in a call, and the others are dice of the formula. `rollDice` is asked for them before the call starts.
  const mixed = oneCall(beside);
  const [a, b, c, d] = fallen(mixed, ['1d6!', [6, 5]], ['1d8!', [8, 4]], ['1d6', [6, 3]], ['1d6!', [6, 2]]);
  const go = (...list: RollPart[]): string[] => [line(mixed.preview(list)), everyWay(mixed, list).dice];
  assert.deepEqual(go(a, b, c), ['k5 | k4 | k3', 'd6:5= d8:4= d6:3=']);
  assert.deepEqual(go(c, a, b), ['k3 | k5 | k4', 'd6:3= d6:5= d8:4=']);
  assert.deepEqual(go(a, d, { text: '1d6' }), ['k5 | k2 | n', 'd6:5= d6:2= d6:1?']);
  assert.deepEqual(go(a, { text: '1d4!' }, c), ['k5 |  | n d3', 'd6:5= d4:1? d6:1?']);
  // Each call is of one part, so these are like the ones of any other list.
  assert.deepEqual(go(a, { text: '2d6' }, d), ['k5 | n n | k2', 'd6:5= d6:1? d6:1? d6:2=']);
});

test('a notation that puts the dice of a sum in the arguments of one call can be edited too', () => {
  const sum: Notation = {
    name: 'sum',
    functions: {
      sum: {
        args: { min: 1, max: Infinity },
        evaluate: (args) => {
          const items = args.map((arg) => arg.number().item);
          return { items: [{ value: { kind: 'number', value: items.reduce((all, { value }) => all + (value as { value: number }).value, 0) }, dice: items.flatMap((item) => item.dice) }] };
        },
      },
    },
    read(text, context) {
      const inner = [...text.matchAll(/(\d+)d(\d+)/g)].map(({ index, 0: all, 1: count, 2: sides }) => {
        const start = index;
        const end = index + all.length;
        const { build } = context;
        return { start, end, expr: build.dice({ count: build.number({ value: Number(count), start, end: start + count.length }), faces: Number(sides), start, end }) };
      });
      if (inner.length === 0) throw new DiceError(message('empty'));
      return { tree: inner.length === 1 ? inner[0].expr : context.build.call({ name: 'sum', args: inner, start: 0, end: text.length }) };
    },
  };
  const engine = oneCall(sum);
  const parts = [...fallen(engine, ['2d6', [6, 5], [6, 4]], ['1d8', [8, 7]]), { text: '1d6' }];
  assert.equal(line(engine.preview(parts)), 'k5 k4 | k7 | n');
  const { dice, ids, outcome } = everyWay(engine, parts);
  assert.deepEqual([dice, ids], ['d6:5= d6:4= d8:7= d6:1?', [0, 1, 2, 3]]);
  const more = [...copy(engine.edit(outcome)), { text: '1d8' }];
  assert.deepEqual([line(engine.preview(more)), everyWay(engine, more).dice], ['k5 k4 k7 k1 | n', 'd6:5= d6:4= d8:7= d6:1= d8:1?']);
});

test('dice with no signs between them can be in one call too, and the dice of symbols are rolled again', () => {
  // One letter is a die of symbols, and more of them are a call that throws a d6 for each one.
  const rows: Notation = {
    name: 'rows',
    hasSum: false,
    symbols: signs.symbols,
    functions: { row: { args: { min: 1, max: 1 }, evaluate: ([arg], ctx) => ({ items: [{ value: { kind: 'number', value: 1 }, dice: ctx.throwDice(Array.from(arg.text.replace(/ /g, ''), () => 6)) }] }) } },
    read: (text, { build }) => {
      const all = { start: 0, end: text.length };
      return { tree: text.length === 1 ? build.symbols({ dice: [{ name: 'green', count: 1, ...all }], ...all }) : build.call({ name: 'row', args: [{ expr: build.number({ value: 0, ...all }), ...all }], ...all }) };
    },
  };
  const engine = oneCall(rows);
  const one = fallen(engine, ['g', [6, 5]]);
  assert.deepEqual(engine.preview(one).map((part) => part.unknown), [false]);
  const [pair] = fallen(engine, ['gg', [6, 5], [6, 4]]);
  for (const redistribute of MODES) assert.equal(line(engine.preview([...one, { text: 'g' }], { redistribute })), 'd5 | ');
  assert.equal(everyWay(engine, [...one, { text: 'g' }]).dice, 'd6:1? d6:1?');
  assert.equal(everyWay(engine, [pair, ...one]).dice, 'd6:5= d6:4= d6:1?');
});

test('a notation that reads a part in another way in the formula, with no call, is still a defect', () => {
  // It reads any sum as its first number.
  const broken: Notation = { name: 'broken', read: (text, { build }) => ({ tree: build.number({ value: 1, start: 0, end: text.length }) }) };
  const engine = oneCall(broken);
  for (const go of [() => engine.roll([{ text: '1' }, { text: '2' }]), () => engine.preview([{ text: '1' }, { text: '2' }])]) assert.throws(go, /^Error: A part reads in another way in the formula than alone\. This is a defect of diceglot\.$/);
  // And so is a call that is in one part only, when the others do not match.
  const lost: Notation = { ...whole, name: 'lost', read: (text, context) => (text.includes('+') ? broken.read(text, context) : whole.read(text, context)) };
  assert.throws(() => oneCall(lost).preview([{ text: '1d6' }, { text: '1d4' }]), /This is a defect of diceglot/);
});

test('the limits are for a list that is one call too', () => {
  const big = oneCall().edit(oneCall().roll('90d6', { random: random.seeded(1) }));
  const list = [...big, { text: '20d6' }];
  const at = (limits: object): DiceEngine => oneCall(whole, { limits } as never);
  assert.equal(code(() => at({ dice: 100 }).preview(list)), 'no error', 'only the function knows how many dice there are');
  assert.equal(code(() => at({ dice: 100 }).roll(list)), 'tooManyDice');
  assert.equal(code(() => at({ steps: 100 }).preview(list)), 'tooManySteps');
  assert.equal(code(() => at({ length: 5 }).preview(list)), 'tooLong');
  const long = Array.from({ length: 300 }, (): RollPart[] => oneCall().edit(oneCall().roll('1d6'))).flat();
  const engine = at({ length: 10000 });
  const start = performance.now();
  for (const redistribute of MODES) assert.equal(engine.roll([...long, { text: '1d6' }], { redistribute }).dice.filter((die) => die.reused).length, 300);
  assert.ok(performance.now() - start < 3000);
});

// What is wrong

test('the error of a part says which part it is, and what is wrong in it', () => {
  const parts = rewrite(partsOf('2d6+1d6', [1, 2, 3]), ['2d6', '3d']);
  for (const go of [() => preview(parts), () => roll(parts), () => rollTotal(parts)]) {
    assert.throws(go, (e) => {
      assert.ok(e instanceof DiceError);
      assert.equal(e.code, 'part');
      assert.equal(e.message, 'Part 2: The die at position 1 needs its faces, such as d6.');
      const { index, message } = (e.detail as { vars: { index: number; message: { code: string } } }).vars;
      assert.deepEqual([index, message.code], [2, 'missingFaces']);
      return true;
    });
  }
  const failed = tryRoll(parts);
  assert.ok(!failed.ok && failed.error.code === 'part');
  assert.deepEqual(check(parts), failed);
  for (const notation of ['auto', 'plain'] as const) {
    const wrong = tryRoll([{ text: '3d' }], { notation });
    assert.ok(!wrong.ok && wrong.notation === 'plain');
  }
  const extra = tryRoll([{ text: '2d6 to hit' }, { text: '1' }]);
  assert.ok(!extra.ok && extra.error.text.startsWith('Part 1: '), 'free text would hide the parts that come after it');
});

test('redistribute is for a list, in a call, and is one of four', async () => {
  const parts = partsOf('2d6', [1, 2]);
  for (const go of [() => roll('2d6', { redistribute: 'all' }), () => tryRoll('2d6', { redistribute: 'all' }), () => check('2d6', { redistribute: 'none' })]) assert.throws(go, /^TypeError: `redistribute` only works with a list of parts/);
  await assert.rejects(rollAsync('2d6', { redistribute: 'all' }), TypeError);
  assert.throws(() => roll(parts, { redistribute: 'some' as Redistribute }), /^RangeError: redistribute must be "none", "samePart", "removed" or "all"; it is "some"\.$/);
  assert.throws(() => createEngine({ redistribute: 'all' } as never), /redistribute/);
});

test('a list that edit did not make is refused, with the place of the part', () => {
  const [good] = partsOf('2d6', [1, 2]);
  const dice = good.dice as PartDie[];
  const rolled = good.rolled as NonNullable<RollPart['rolled']>;
  for (const [part, why] of [
    [null, /^TypeError: The part at 1 must be an object with a text\.$/],
    [{ op: '+' }, /must be an object with a text/],
    [{ op: '*', text: '2' }, /has the op "\*"; it must be "\+" or "-"/],
    [{ text: '2d6', dice: 3 }, /has dice that are not the ones edit gives/],
    [{ text: '2d6', dice: [null] }, /has dice that are not the ones edit gives/],
    [{ text: '2d6', dice: [{ ...dice[0], rolls: [] }] }, /has dice that/],
    [{ text: '2d6', dice: [{ ...dice[0], rolls: 'a' }] }, /has dice that/],
    [{ text: '2d6', dice: [{ ...dice[0], rolls: [1.5] }] }, /has dice that/],
    [{ text: '2d6', dice: [{ ...dice[0], explosions: [3] }] }, /has dice that/],
    [{ ...good, dice: [{ ...dice[0], rolls: [7] }] }, /has a "d6" that shows 7: it is not a die with that face\.$/],
    [{ ...good, dice: [{ ...dice[0], die: 'x' }] }, /has a "x" that shows 1/],
    [{ ...good, rolled: { ...rolled, draws: [2] } }, /has a rolled that is not the one edit gives/],
    [{ ...good, rolled: { ...rolled, notation: 'auto' } }, /has a rolled that/],
    [{ ...good, rolled: 3 }, /has a rolled that/],
  ] as [RollPart, RegExp][]) {
    assert.throws(() => preview([good, part]), why);
    assert.throws(() => roll([good, part]), why);
    assert.throws(() => tryRoll([good, part]), TypeError);
    assert.throws(() => check([good, part]), TypeError);
  }
  for (const wrong of [3, null, {}, undefined]) {
    assert.throws(() => roll(wrong as never), TypeError);
    assert.throws(() => preview(wrong as never), /^TypeError: preview takes a list of parts/);
  }
});

test('a die whose faces were changed is used as it is: the part is not the same any more', () => {
  const parts = copy(partsOf('3d6', [1, 2, 3]));
  (parts[0].dice as PartDie[])[0].rolls = [6];
  assert.equal(roll(parts, { random: NONE }).breakdown, '[6, 2, 3]');
  assert.equal(roll(rewrite(parts, ['3d6!']), { random: script(faces(6, 4)) }).breakdown, '[6!, 4, 2, 3]');
});

const code = (go: () => unknown): string => {
  try {
    go();
  } catch (e) {
    if (e instanceof DiceError) return e.code;
    throw e;
  }
  return 'no error';
};

test('the limits are for a list as they are for a text, and are checked before the work', () => {
  const limited = (limits: object): DiceEngine => createEngine({ limits });
  assert.equal(code(() => limited({ length: 5 }).roll([{ text: '1+1' }, { text: '1+1' }])), 'tooLong');
  assert.equal(code(() => limited({ length: 5 }).preview(Array.from({ length: 6 }, () => ({ text: '' })))), 'tooLong');
  assert.equal(code(() => limited({ dice: 5 }).preview([{ text: '3d6' }, { text: '3d6' }])), 'tooManyDice');
  assert.equal(code(() => limited({ dice: 5 }).preview([{ text: '999999999d6' }])), 'tooManyDice');
  const big = edit(roll('200d6'));
  assert.equal(code(() => limited({ steps: 100 }).preview(big)), 'tooManySteps');
  assert.equal(code(() => limited({ steps: 100 }).preview([{ text: 'repeat(90, 1d6)' }, { text: 'repeat(91, 1d6)' }])), 'no error');
});

test('when the dice say how many times a function rolls, preview says that it does not know', () => {
  const [known, varies] = preview([{ text: 'repeat(2, 2d6)' }, { text: 'repeat(1d4, 2d6)' }]);
  assert.deepEqual([known.unknown, known.dice.length, varies.unknown], [false, 4, true]);
  // When it rolls more times than the trial did, the dice that are over are new.
  const parts = partsOf('repeat(1d4, 1d6)', [1, 2]);
  for (let seed = 1; seed < 9; seed++) {
    const outcome = roll(rewrite(parts, ['repeat(1d4, 1d6)*2']), { redistribute: 'none', random: random.seeded(seed), rollDice: (dice) => dice.map((die) => (die.sides === 4 ? 4 : null)) });
    assert.ok(outcome.dice.length >= 2);
  }
  (parts[0].dice as PartDie[])[0].out = true;
  const four = roll(parts, { rollDice: (dice) => dice.map(() => 4) });
  assert.deepEqual([four.dice.length, four.dice[1].reused, four.dice[4].reused], [5, true, false]);
  // One trial that divides by zero is not enough to give up.
  const divided = preview([{ text: 'repeat(3, 1d6)/2d6>5' }]);
  assert.deepEqual([divided[0].unknown, divided[0].dice.length], [false, 5]);
});

test('a part in functions, wrong in every trial, still says its dice', () => {
  // The trial of a function cannot finish: each term counts once.
  const engine = createEngine({ functions: { add: { broken: { args: { min: 1, max: 1 }, evaluate: (_args, ctx) => ctx.fail('no') } } } });
  assert.equal(line(engine.preview([{ text: 'broken(2d6)' }])), 'n n');
});

test('a long list is quick to preview and to roll', () => {
  const long = Array.from({ length: 300 }, (): RollPart => ({ text: '1d6' }));
  const engine = createEngine({ limits: { length: 10000 } });
  const parts = engine.edit(engine.roll(long));
  assert.equal(parts.length, 300);
  const start = performance.now();
  for (const redistribute of MODES) assert.equal(engine.roll([...parts.slice(1), { text: '1d6' }], { redistribute }).dice.length, 300);
  assert.ok(performance.now() - start < 3000);
});

test('a part with more terms than can be matched keeps the dice by the place of their term', () => {
  // Dice of 2 000 terms, as a program could write them, and a text with 600: too many pairs to compare (Safeguard S19).
  const dice = Array.from({ length: 2000 }, (_, i): PartDie => ({ id: i, die: 'd6', rolls: [(i % 6) + 1], explosions: [], thrownIds: [i], term: i, turn: 0 }));
  const engine = createEngine({ limits: { length: 10000 } });
  const start = performance.now();
  const [part] = engine.preview([{ text: Array.from({ length: 600 }, () => '1d6').join('+'), dice }]);
  assert.ok(performance.now() - start < 2000);
  assert.ok(part.dice.slice(0, 600).every((die, i) => die.state === 'kept' && die.rolls[0] === (i % 6) + 1));
  assert.equal(part.dice.length, 2000);
});

test('a saved formula of signs dice is kept too', () => {
  const engine = createEngine({ resolve: () => ({ formula: '2go1r', notation: 'signs' }) });
  const outcome = engine.roll('attack', { random: random.seeded(1) });
  assert.deepEqual(engine.roll(engine.edit(outcome), { random: NONE }).value, outcome.value);
});

test('a part that is twice in a list has its dice once (Safeguard S66)', () => {
  const engine = createEngine({ notation: 'plain', functions: { add: { handful: { args: { min: 1, max: 1 }, evaluate: ([count], ctx) => ({ items: [{ value: { kind: 'number', value: 0 }, dice: ctx.throwDice(Array.from({ length: count.integer(0, 9) }, () => 6)) }] }) } } } });
  for (const formula of ['2d6', '3d6!kh2', 'handful(2)', '(1d4)d6']) {
    const [part] = copy(engine.edit(engine.roll(formula, { random: random.seeded(1) })));
    for (const redistribute of MODES) {
      const list = copy([part, part, part]);
      const said = engine.preview(list, { redistribute });
      assert.ok(said[0].dice.every((die) => die.state === 'kept'), formula);
      assert.ok(said.slice(1).every((one) => one.dice.every((die) => die.state === 'new')), formula);
      const got = engine.roll(list, { redistribute, random: random.seeded(2) });
      assert.deepEqual(got.dice.filter((die) => die.reused).map((die) => die.rolls), part.dice?.flatMap((die) => [die.rolls, ...die.explosions.map((one) => one.rolls)]), formula);
      const ids = got.dice.flatMap((die) => die.thrownIds);
      assert.equal(new Set(ids).size, ids.length);
    }
  }
  // Two rolls with one id are two rolls, and a part with no dice is as many times as it is there.
  const two = [1, 2].map((seed) => engine.edit(engine.roll('2d6', { rollId: 'mine', random: random.seeded(seed) }))[0]);
  assert.ok(engine.roll(two, { random: () => assert.fail('a die was rolled') }).dice.every((die) => die.reused));
  const five = copy(engine.edit(engine.roll('1d6+5', { random: random.seeded(1) })));
  assert.equal(engine.roll([five[0], five[1], five[1]], { random: () => assert.fail('a die was rolled') }).total, five[0].dice?.[0].rolls[0] as number + 10);
});
