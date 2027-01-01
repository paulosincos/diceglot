/** What is wrong in a config is an error when the config is made, and never in the middle of a roll. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, plain, random, roll, rpgdiceroller, tryRollAsync } from './all.ts';
import type { DiceConfig, RollFunction } from './all.ts';

const wrong = (config: unknown): (() => unknown) => () => createEngine({ notation: plain, ...(config as DiceConfig) });

test('a wrong value of a key is a TypeError in the config, in `with` and in a call', () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ average: 'false' }, /^TypeError: average must be true or false; it is "false"\.$/],
    [{ average: 1 }, /^TypeError: average must be true or false; it is 1\.$/],
    [{ resolve: { str: 3 } }, /^TypeError: resolve must be a function; it is object\. For an object of names, give \(name\) => names\.get\(name\), with a Map\.$/],
    [{ resolve: 'str' }, /^TypeError: resolve must be a function; it is "str"\.$/],
    [{ table: {} }, /^TypeError: table must be a function; it is object\. For an object of tables/],
    [{ symbolName: {} }, /^TypeError: symbolName must be a function; it is object\.$/],
    [{ random: 5 }, /^TypeError: random must be a function that returns a number/],
    [{ random: {} }, /^TypeError: random must be a function that returns a number/],
  ];
  const engine = createEngine({ notation: plain, resolve: () => 1, average: true });
  for (const [config, error] of cases) {
    assert.throws(wrong(config), error);
    assert.throws(() => engine.with(config), error);
    assert.throws(() => engine.roll('1+2', config), error);
    assert.throws(() => roll('1+2', { notation: plain, ...config }), error);
  }
});

test('null is taken as none, as before', () => {
  const none = { average: null, resolve: null, table: null, symbolName: null, random: null } as unknown as DiceConfig;
  const outcome = createEngine({ notation: plain, average: true }).roll('1d6', none);
  assert.deepEqual([outcome.average, outcome.dice[0].rolls.length], [false, 1]);
  assert.equal(createEngine({ notation: plain, ...none }).roll('1d6').average, false);
});

test('a function with a wrong shape is a TypeError in the config', () => {
  const args = { min: 1, max: 1 };
  const evaluate = (): number => 1;
  const shapes: unknown[] = [() => 1, null, 5, {}, { evaluate }, { args }, { args, evaluate: 1 }, { args, map: 1, evaluate }, { args: { min: 1 }, evaluate }, { args: { min: -1, max: 1 }, evaluate }, { args: { min: 2, max: 1 }, evaluate }, { args: { min: 0.5, max: 1 }, evaluate }, { args: null, evaluate }];
  for (const foo of shapes) assert.throws(wrong({ functions: { add: { foo } } }), /^TypeError: The function "foo" is not valid: it needs "args", with "min" and "max", and "map" or "evaluate"\.$/);
  for (const foo of [{ args, evaluate }, { args, map: evaluate }, { args: { min: 0, max: null }, evaluate }]) wrong({ functions: { add: { foo } } })();
  // The functions of a notation have the same check.
  assert.throws(() => createEngine({ notation: { ...plain, name: 'bad', functions: { foo: { evaluate } as unknown as RollFunction } } }), /The function "foo" is not valid/);
});

test('a function that is undefined is not set', () => {
  const one: RollFunction = { args: { min: 0, max: 0 }, evaluate: () => 1 };
  const engine = createEngine({ notation: plain, functions: { add: { one } } });
  const add = { one: undefined, floor: undefined } as unknown as Record<string, RollFunction>;
  for (const other of [engine.with({ functions: { add } }), createEngine(engine.with({ functions: { add } }).config)]) {
    assert.deepEqual([other.rollTotal('one()'), other.rollTotal('floor(2.5)')], [1, 2]);
  }
  assert.equal(engine.rollTotal('one()+floor(2.5)', { functions: { add } }), 3);
});

test('a sequence and a recorder refuse a source that is not one (Safeguard S51)', () => {
  assert.throws(() => random.sequence([0.5], { then: 5 as never }), /^TypeError: then must be a function/);
  assert.throws(() => random.record({} as never), /^TypeError: The source to record must be a function/);
  const source = random.sequence([0.5], { then: null as never });
  source.next();
  assert.throws(() => source.next(), /ran out after 1 numbers/);
});

test('a loader that aborts in its own call stops the ones that did not start', async () => {
  const abort = new AbortController();
  const asked: string[] = [];
  const reason = new Error('stop');
  const rolled = tryRollAsync('a+b+c+e', {
    notation: plain,
    signal: abort.signal,
    resolve: (name) => {
      asked.push(name);
      abort.abort(reason);
      return Promise.resolve(1);
    },
  });
  await assert.rejects(rolled, (e) => e === reason);
  assert.equal(asked.length, 1);
});

test('a part with a sign too many has the error of the part', () => {
  const result = createEngine({ notation: rpgdiceroller }).tryRoll([{ text: '--1d6' }, { text: '5' }]);
  assert.ok(!result.ok && result.error.code === 'part' && result.error.vars.index === 1 && result.error.vars.message.code === 'unexpected');
});
