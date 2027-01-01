/** What an average is: a number that the roll can give, and nothing random (decision D97). */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, message, obsidiandiceroller, plain, rpgdiceroller } from './all.ts';
import type { DiceModifier, FormulaNode, Notation } from './all.ts';

const near = (given: number, wanted: number, what: string): void => assert.ok(Math.abs(given - wanted) < 1e-9, `${what}: ${given}, and not ${wanted}`);
const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
const range = (min: number, max: number): number[] => Array.from({ length: max - min + 1 }, (_, i) => min + i);

test('an average with min and max is the one of the faces, raised and lowered', () => {
  const engine = createEngine({ notation: rpgdiceroller, average: true });
  const cases: [string, number[]][] = [
    ['1d6min5', [5, 5, 5, 5, 5, 6]],
    ['1d6max2', [1, 2, 2, 2, 2, 2]],
    ['1d6min2max4', [2, 2, 3, 4, 4, 4]],
    ['1d6min9', [9]],
    ['1d6max0', [0]],
    ['1d6min1', range(1, 6)],
    ['1d6max6', range(1, 6)],
    ['1d%min50', range(1, 100).map((face) => Math.max(face, 50))],
    ['1dFmin0', [0, 0, 1]],
    // What else an average ignores.
    ['1d6!min5', [5, 5, 5, 5, 5, 6]],
    ['1d6r=1min3', [3, 3, 3, 4, 5, 6]],
  ];
  for (const [formula, faces] of cases) near(engine.rollTotal(formula), mean(faces), formula);
  near(engine.rollTotal('4d6min4'), 4 * mean([4, 4, 4, 4, 5, 6]), '4d6min4');
  near(engine.rollTotal('4d6min4kh1'), mean([4, 4, 4, 4, 5, 6]), '4d6min4kh1');
});

/** A notation that gives one tree, whatever the text is. */
const tree = (make: (build: Parameters<Notation['read']>[1]['build']) => FormulaNode, rules: Notation['rules'] = {}): Notation => ({ name: 'tree', rules, read: (_, { build }) => ({ tree: make(build) }) });

test('the average of any clamps of any die is the one of all its faces', () => {
  let seed = 20270101;
  const random = (max: number): number => (seed = (seed * 48271) % 2147483647) % max;
  for (let i = 0; i < 500; i++) {
    const min = random(9) - 4;
    const list = random(2) === 0;
    const faces = list ? Array.from({ length: 1 + random(6) }, () => random(21) - 10) : range(min, min + random(12));
    const clamps = Array.from({ length: 1 + random(3) }, () => {
      const low = (random(41) - 20) / 2;
      const high = (random(41) - 20) / 2;
      return random(3) === 0 ? { low, high: null } : random(2) === 0 ? { low: null, high } : { low, high };
    });
    let wanted = faces;
    for (const { low, high } of clamps) wanted = wanted.map((face) => Math.min(Math.max(face, low ?? -Infinity), high ?? Infinity));
    const notation = tree((build) =>
      build.dice({
        count: build.number({ value: 1, start: 0, end: 1 }),
        faces: list ? { type: 'list', values: faces } : { type: 'range', min: faces[0], max: faces[faces.length - 1] },
        steps: clamps.map((clamp) => ({ type: 'clamp', ...clamp })),
        start: 0,
        end: 1,
      }),
    );
    near(createEngine({ notation, average: true }).rollTotal('x'), mean(wanted), JSON.stringify({ faces, clamps }));
  }
});

test('a die of digits in an average has its value raised or lowered', () => {
  const total = (low: number | null, high: number | null): number =>
    createEngine({ notation: tree((build) => build.dice({ faces: { type: 'digits', digits: [6, 6] }, steps: [{ type: 'clamp', low, high }], start: 0, end: 1 })), average: true }).rollTotal('x');
  assert.deepEqual([total(1, null), total(50, null), total(null, 20), total(1, 99)], [38.5, 50, 20, 38.5]);
});

test('a notation that ignores the count in an average adds the dice, in a group too', () => {
  for (const counts of ['dice', 'total'] as const) {
    const notation = (averageOfCount: 'error' | 'ignoreCount', grouped: boolean): Notation =>
      tree(
        (build) => {
          const at = { start: 0, end: 1 };
          const steps = [{ type: 'count' as const, successes: [{ op: '>=' as const, value: build.number({ value: 3, ...at }), ...at }], ...(grouped && { counts }) }];
          return grouped ? build.group({ args: [{ expr: build.dice({ count: build.number({ value: 4, ...at }), faces: 6, ...at }), ...at }], steps, ...at }) : build.dice({ count: build.number({ value: 4, ...at }), faces: 6, steps, ...at });
        },
        { averageOfCount },
      );
    for (const grouped of [true, false]) {
      const outcome = createEngine({ notation: notation('ignoreCount', grouped), average: true }).roll('x');
      assert.deepEqual([outcome.total, outcome.breakdown], [14, '[3.5, 3.5, 3.5, 3.5]'], String(grouped));
      const refused = createEngine({ notation: notation('error', grouped), average: true }).tryRoll('x');
      assert.ok(!refused.ok && refused.error.code === 'noAverage');
    }
  }
});

test('a modifier knows that the roll is an average, and can refuse it', () => {
  const seen: boolean[] = [];
  const odd: DiceModifier = {
    takes: 'nothing',
    required: false,
    groups: true,
    average: true,
    apply(dice) {
      seen.push(dice.average);
      if (dice.average) dice.fail(message('noAverage'));
    },
  };
  const engine = createEngine({ notation: plain, modifiers: { add: { odd } } });
  for (const formula of ['4d6odd', '{1d6, 1d8}odd']) {
    assert.ok(engine.tryRoll(formula).ok, formula);
    const refused = engine.tryRoll(formula, { average: true });
    assert.ok(!refused.ok && refused.error.code === 'noAverage', formula);
  }
  assert.deepEqual(seen, [false, true, false, true]);
});

test('what the pages say of an average is true', () => {
  const [dice, rpg] = [obsidiandiceroller, rpgdiceroller].map((notation) => createEngine({ notation, average: true }));
  assert.deepEqual([rpg.rollTotal('2d20kh1'), rpg.rollTotal('1d6!')], [10.5, 3.5]);
  assert.deepEqual([dice.rollTotal('5d6>4'), dice.rollTotal('(1d4)d6')], [17.5, 7]);
  const refused = rpg.tryRoll('5d6>4');
  assert.ok(!refused.ok && refused.error.code === 'noAverage');
});
