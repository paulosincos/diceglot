/**
 * Small things that one wrong character in the code would change, and that no other test looks at: the mark of a die, the
 * place of a node, a total of zero, which of two equal dice is kept, and the exact value of a limit.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, edit, obsidiandiceroller, random, roll, rpgdiceroller, signs, tryRoll } from './all.ts';
import type { DieRequest, Limits, RollPart, TraceNode } from './all.ts';
import { asyncCounts } from '../src/attempts.ts';
import { faces, script } from './helpers.ts';

const node = (tree: TraceNode | null): TraceNode & Record<string, unknown> => tree as TraceNode & Record<string, unknown>;

test('a die that shows the ceiling of max or the floor of min was not changed, so it has no mark', () => {
  assert.equal(roll('2d6max4', { notation: rpgdiceroller, random: script(faces(6, 4, 5)) }).breakdown, '[4, 4v]');
  assert.equal(roll('2d6min2', { notation: rpgdiceroller, random: script(faces(6, 2, 1)) }).breakdown, '[2, 2^]');
});

test('a total of zero is 0 in the trace of the dice and of a group', () => {
  const dice = roll('2dF', { random: script(faces(3, 1, 3)) });
  assert.equal(dice.total, 0);
  assert.deepEqual(node(dice.trace).value, { kind: 'number', value: 0 });
  const group = roll('{2dF,1}', { random: script(faces(3, 1, 3)) });
  assert.deepEqual((node(group.trace).units as { value: number }[]).map((unit) => unit.value), [0, 1]);
});

test('what the trace leaves out of a call counts the nodes of its arguments', () => {
  const { trace } = roll('1+max(1,2)', { limits: { traceNodes: 2 } });
  assert.deepEqual(node(trace).right, { kind: 'omitted', count: 3 });
});

test('a count of a group takes the place of the count of the dice inside it, so a die has one mark', () => {
  assert.equal(roll('{2d6>3}>2', { random: script(faces(6, 4, 1)) }).breakdown, '{[4*, 1]}');
});

test('without a condition, a match takes the zeros of Fate dice, and not the negative ones', () => {
  assert.equal(roll('5dFm', { random: script(faces(3, 2, 2, 1, 1, 3)) }).breakdown, '[0m, 0m, -1, -1, 1]');
});

test('of two equal arguments, min and max of RPG Dice Roller take the first', () => {
  for (const name of ['min', 'max']) assert.equal(roll(`${name}(1d6,1d6)`, { notation: rpgdiceroller, random: script(faces(6, 3, 3)) }).breakdown, `${name}([3],[3d])`);
});

test('the faces of a target cannot be stunt dice', () => {
  const got = tryRoll('3d6>1dS', { notation: obsidiandiceroller, random: random.seeded('target') });
  assert.equal(got.ok, false);
});

test('a formula of exactly the limit of characters is read, also when the notation is found by its look', () => {
  assert.equal(roll('2d6', { notation: rpgdiceroller, limits: { length: 3 }, random: script(faces(6, 1, 2)) }).total, 3);
  // 'auto' gives the same notation with room to spare and with none.
  const formula = '2go1r';
  const notation = (length: number): string => createEngine({ notation: 'auto', limits: { length } }).check(formula).notation;
  assert.deepEqual([notation(formula.length), notation(100)], [signs.name, signs.name]);
});

test('no dice that would always explode are no dice, also when the program throws them', () => {
  const rollDice = (): number[] => assert.fail('nobody has to throw');
  assert.equal(roll('0d6!>=1', { rollDice }).total, 0);
  assert.equal(roll('0d6!>=1').total, 0);
});

test('the program is not asked for dice that do not fit in the limit of dice after the ones that were rolled', () => {
  const asked: number[] = [];
  const rollDice = (wants: readonly DieRequest[]): number[] => (asked.push(wants.length), wants.map(() => 1));
  const got = tryRoll('1d6+2d6r1', { limits: { dice: 4 }, rollDice });
  assert.equal(!got.ok && got.error.code, 'tooManyDice');
  assert.deepEqual(asked, [3], 'the two rerolls do not fit, so nobody throws them');
});

test('the steps of the attempts are not kept outside the tests, or the list would grow for ever', () => {
  assert.equal(asyncCounts.record, false);
  const before = asyncCounts.steps.length;
  roll('1d6', { rollDice: () => [1] });
  assert.equal(asyncCounts.steps.length, before);
});

test('a place of a die that is not a whole number is refused', () => {
  const [part] = edit(roll('1d6', { random: random.seeded('place') }));
  const die = (part.dice as object[])[0];
  for (const change of [{ term: 0.5 }, { turn: 0.5 }, { thrownIds: [0.5] }]) assert.throws(() => roll([{ ...part, dice: [{ ...die, ...change }] } as unknown as RollPart]), /dice that are not the ones edit gives/, JSON.stringify(change));
});

test('the faces of the dice of a part count as steps, and a list of exactly the limit is read', () => {
  const [part] = edit(roll('1d6r<3', { random: script(faces(6, 1, 1, 1, 1, 5)) }));
  const code = (steps: number): string | null => {
    const got = tryRoll([part], { limits: { steps } });
    return got.ok ? null : got.error.code;
  };
  const size = 1 + 5 + 5 + 1 + 1; // the die, its faces, and the numbers, the thrown dice and the term of the part
  assert.equal(code(size), null);
  assert.equal(code(size - 1), 'tooManySteps');
});

test('the dice of a saved formula are not dice of the term that is at the same place of the formula', () => {
  const engine = createEngine({ notation: 'plain', resolve: () => ({ formula: '1d6', notation: 'plain' }), table: () => ({ pick: (next) => (next(), { text: '1d6' }) }) });
  for (const formula of ['1d6*a', '1d6*[[T]]']) {
    const [part] = engine.edit(engine.roll(formula, { random: script(formula.endsWith('a') ? [0.2, 0.3] : [0.2, 0.5, 0.3]) }));
    assert.deepEqual(part.dice?.map((die) => die.term), [0, null], formula);
  }
});

test('a list of exactly the limit of dice is rolled', () => {
  const engine = createEngine({ notation: 'plain', limits: { dice: 2 } });
  assert.equal(engine.tryRoll([{ text: '2d6' }]).ok, true);
  assert.equal(engine.preview([{ text: '2d6' }])[0].dice.length, 2);
});

test('a signal that is not one is refused with the words of the engine', async () => {
  const { rollAsync } = createEngine({ notation: 'plain' });
  for (const signal of [null, 5, {}, { removeEventListener() {} }, { addEventListener() {} }]) await assert.rejects(async () => rollAsync('1d6', { signal: signal as never }), /^TypeError: signal must be an AbortSignal\.$/);
});

test('a comment that starts right after the last part is not a piece of it', () => {
  assert.deepEqual(edit(roll('2d6+3[fire], to hit', { random: script(faces(6, 1, 2)) })).map(({ text }) => text), ['2d6', '3[fire]']);
});

test('each limit takes its exact value, and one more is an error', () => {
  const code = (formula: string, limits: Partial<Limits>, notation: string): string | null => {
    // `c1` is the end of a chain of saved formulas, and `c3` has two below it.
    const resolve = (name: string) => ({ formula: { a: '1', b: '2', c1: '3', c2: 'c1', c3: 'c2' }[name] ?? '', notation });
    const got = tryRoll(formula, { notation, limits, resolve, random: () => 0.5 });
    return got.ok ? null : got.error.code;
  };
  const cases: [limit: keyof Limits, formula: string, exact: number, error: string][] = [
    ['length', '1d6+1d6', 7, 'tooLong'],
    ['dice', '3d6+2d6', 5, 'tooManyDice'],
    ['depth', '((1))', 3, 'tooDeep'],
    ['names', 'a+b', 2, 'tooManyNames'],
    ['nameDepth', 'c3', 3, 'namesTooDeep'],
    ['results', 'repeat(3, 1d6)', 3, 'argInteger'],
  ];
  for (const notation of ['obsidiandiceroller', 'rpgdiceroller', 'plain']) {
    for (const [limit, formula, exact, error] of cases) {
      // RPG Dice Roller has no names, and only a test notation has lists.
      if (notation === 'rpgdiceroller' && /^(a|c3)/.test(formula)) continue;
      if (notation !== 'plain' && limit === 'results') continue;
      assert.deepEqual([code(formula, { [limit]: exact }, notation), code(formula, { [limit]: exact - 1 }, notation)], [null, error], `${limit} of ${formula} in ${notation}`);
    }
  }
});
