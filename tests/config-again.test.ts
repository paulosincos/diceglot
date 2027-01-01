/** The config that an engine, or `configure`, gives back makes the same engine again (Safeguard S50). */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

import { configure, DiceEngine, getConfig, obsidiandiceroller, plain, random, roll, rpgdiceroller, signs } from './all.ts';
import type { DiceConfig, RollFunction } from './all.ts';

afterEach(() => {
  configure({}, { mode: 'replace' });
});

/** The one of the package, and not the one of the other tests, which has every notation under its config. */
const createEngine = (config?: DiceConfig): DiceEngine => new DiceEngine(config);
const give = (value: number): RollFunction => ({ args: { min: 0, max: 0 }, evaluate: () => value });
/** What an engine does with formulas that see every part of a config. */
const does = (engine: DiceEngine): unknown[] =>
  ['6d6', '21d6', '1d6+1d8!', 'one()', 'two()', 'floor(5/2)', 'n', 'm', '2d6top', '2go', '[[t]]', '4dF'].map((formula) => {
    try {
      const got = engine.tryRoll(formula, { random: random.seeded(formula) });
      return got.ok ? [got.notation, got.text, got.trace === undefined] : [got.notation, got.error.text];
    } catch (e) {
      return (e as Error).message;
    }
  });
const inherits = <T extends object>(below: T): T => Object.create(below) as T;

test('a limit that is undefined in a layer leaves the one below, in the config too', () => {
  const engine = createEngine({ notation: rpgdiceroller, limits: { dice: 20, length: 50 } }).with({ limits: { dice: undefined } });
  assert.deepEqual(engine.config.limits, { dice: 20, length: 50 });
  assert.equal(createEngine(engine.config).tryRoll('21d6').ok, false);
  configure({ notation: rpgdiceroller, limits: { dice: 20 } });
  configure({ limits: { dice: undefined } });
  configure(configure({ average: true }), { mode: 'replace' });
  assert.throws(() => roll('21d6'), { code: 'tooManyDice' });
});

test('a config that is only auto can be put back', () => {
  configure({ notation: 'auto' });
  const before = configure({ notation: rpgdiceroller });
  configure(before, { mode: 'replace' });
  assert.equal(getConfig().notation, 'auto');
  const engine = createEngine(createEngine({ notation: 'auto' }).config);
  assert.throws(() => engine.roll('1d6'), /There is no notation to read the formula/);
  assert.equal(engine.with({ notation: [rpgdiceroller, signs] }).roll('1d6').notation, 'rpgdiceroller');
  assert.equal(createEngine({ notation: 'auto' }).with({ notation: ['auto', rpgdiceroller, signs] }).roll('2go').notation, 'signs');
});

test('a key that an object of the config inherits counts as its own, and a typo in it is seen (Safeguard S26)', () => {
  assert.equal(createEngine({ notation: rpgdiceroller, limits: inherits({ dice: 1 }) }).tryRoll('6d6').ok, false);
  assert.equal(createEngine(inherits<DiceConfig>({ notation: rpgdiceroller, limits: { dice: 1 } })).tryRoll('6d6').ok, false);
  assert.equal(createEngine({ notation: rpgdiceroller }).tryRoll('6d6', { limits: inherits({ dice: 1 }) }).ok, false);
  assert.throws(() => createEngine(inherits({ notation: rpgdiceroller, limts: {} } as DiceConfig)), /unknown key "limts"/);
  assert.throws(() => createEngine({ notation: rpgdiceroller, limits: inherits({ dices: 1 } as object) }), /unknown key "dices"/);
  // What every object has is not a key of the config, even when another library put it there.
  const shared = Object.prototype as Record<string, unknown>;
  shared.fromAnotherLibrary = true;
  try {
    assert.equal(createEngine({ notation: rpgdiceroller, limits: { dice: 6 } }).tryRoll('6d6').ok, true);
  } finally {
    delete shared.fromAnotherLibrary;
  }
});

test('an engine reads an add object again when it is made, for its config and for its formulas', () => {
  const layer: DiceConfig = { functions: { add: { one: give(1) } } };
  const base = createEngine({ notation: plain });
  assert.equal(base.with(layer).roll('one()').total, 1);
  (layer.functions?.add as Record<string, RollFunction>).two = give(2);
  const engine = base.with(layer);
  assert.ok('two' in (engine.config.functions?.add ?? {}));
  assert.equal(engine.roll('two()').total, 2);
});

test('the config of any engine makes the same engine', () => {
  const pick = ((state) => <T>(list: readonly T[]): T => list[Math.floor((state = (state * 48271) % 2147483647) / 2147483647 * list.length)])(20270101);
  const top = { takes: 'nothing', required: false, groups: false, average: false, apply: () => undefined } as const;
  const layers: readonly DiceConfig[] = [
    { limits: { dice: 20 } },
    { limits: { dice: undefined, length: 50 } },
    { limits: inherits({ dice: 5 }) },
    { functions: { add: { one: give(1) } } },
    { functions: { add: { two: give(2), one: give(3) }, remove: ['floor'] } },
    { functions: { builtIns: false } },
    { functions: { builtIns: true, add: { two: give(4) } } },
    { modifiers: { add: { top } } },
    { notation: obsidiandiceroller },
    { notation: ['auto', rpgdiceroller, signs] },
    { notation: 'auto' },
    { resolve: (name) => (name === 'n' ? 7 : undefined) },
    { resolve: (name) => (name === 'n' ? 8 : name === 'm' ? { formula: '1d6', notation: 'rpgdiceroller' } : undefined), average: undefined },
    { table: () => ({ pick: () => ({ text: 'a sword' }) }) },
    { detail: 'none' },
    { detail: 'full', random: null as never },
  ];
  for (let i = 0; i < 400; i++) {
    let engine = createEngine(pick([{}, { notation: rpgdiceroller }, { notation: 'auto' as const }]));
    for (let n = 1 + (i % 5); n > 0; n--) {
      try {
        engine = engine.with(pick(layers));
      } catch {
        // Some layers do not go together, as a function taken out twice.
      }
    }
    const again = createEngine(engine.config);
    assert.deepEqual(again.config, engine.config);
    assert.deepEqual(does(again), does(engine), `case ${i}`);
  }
});
