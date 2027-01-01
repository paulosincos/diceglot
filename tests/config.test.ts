/**
 * The layers of configuration: what is checked, how one layer goes over
 * another, and how the registries come out of the layers. The engine that
 * uses them has its own tests further down this file.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFunctions, functionsOf, mergeConfig } from '../src/config/merge.ts';
import { buildCounts, settingsOf } from '../src/config/resolve.ts';
import { engineCounts } from '../src/engine.ts';
import { configure, createEngine, getConfig, obsidiandiceroller, rpgdiceroller, tryRoll } from '../src/index.ts';
import { plain } from './plain.ts';
import { signs } from './signs.ts';
import type { Notation } from '../src/index.ts';
import type { DiceConfig } from '../src/config/types.ts';
import { validateConfig } from '../src/config/validate.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import type { RollFunction } from '../src/functions/types.ts';
import { DEFAULT_LIMITS, MAX_LIMITS } from '../src/limits.ts';
import { seeded } from '../src/random/index.ts';
import type { DiceModifier } from '../src/modifiers/types.ts';

const fn = (offset: number): RollFunction => ({ args: { min: 1, max: 1 }, map: (value) => value + offset });
const modifier: DiceModifier = { takes: 'nothing', apply: () => undefined } as unknown as DiceModifier;
const names = (registry: ReadonlyMap<string, RollFunction>): string[] => [...registry.keys()].sort();

test('the limits of the package are the documented ones, and the ceilings too', () => {
  assert.deepEqual(DEFAULT_LIMITS, { dice: 10_000, results: 100, names: 1_000, nameDepth: 10, length: 1_000, depth: 100, steps: 200_000, output: 100_000, traceNodes: 10_000 });
  assert.deepEqual(MAX_LIMITS, { dice: 100_000, results: 1_000, names: 3_000, nameDepth: 10, length: 10_000, depth: 100, steps: 1_000_000, output: 1_000_000, traceNodes: 100_000 });
  assert.ok(Object.isFrozen(DEFAULT_LIMITS) && Object.isFrozen(MAX_LIMITS));
});

test('a key that is not known throws a TypeError with its name, at every level', () => {
  assert.throws(() => validateConfig({ notaton: 'plain' }), { name: 'TypeError', message: /notaton/ });
  assert.throws(() => validateConfig({ limits: { dise: 5 } }), { name: 'TypeError', message: /dise/ });
  assert.throws(() => validateConfig({ functions: { ad: {} } }), { name: 'TypeError', message: /"ad"/ });
  assert.throws(() => validateConfig({ modifiers: { remove: [] } }), { name: 'TypeError', message: /remove/ });
  // The defaults of Dice Roller are of its notation, and not a key of the configuration (D68).
  assert.throws(() => validateConfig({ dicerollerDefaults: { faces: 6 } }), { name: 'TypeError', message: /dicerollerDefaults/ });
  assert.throws(() => validateConfig({ mode: 'merge' }), { name: 'TypeError', message: /mode/ });
  assert.doesNotThrow(() => validateConfig({ mode: 'merge' }, true));
  assert.throws(() => validateConfig({ mode: 'both' }, true), RangeError);
  assert.throws(() => validateConfig(null), TypeError);
  assert.throws(() => validateConfig('plain'), TypeError);
  assert.throws(() => validateConfig({ limits: 5 }), TypeError);
  assert.throws(() => validateConfig({ functions: { add: 'x' } }), TypeError);
  assert.throws(() => validateConfig({ functions: { builtIns: 'no' } }), TypeError);
  assert.throws(() => validateConfig({ functions: { remove: 'max' } }), TypeError);
});

test('notation takes a notation, a list of them or a name, and anything else is a TypeError', () => {
  const mine: Notation = { name: 'mine', read: plain.read };
  for (const notation of [plain, mine, [plain, mine], ['auto', plain], 'plain', 'auto', undefined]) assert.doesNotThrow(() => validateConfig({ notation }));
  const wrong = (notation: unknown, message: RegExp) => assert.throws(() => validateConfig({ notation }), { name: 'TypeError', message });
  wrong(5, /notation must be a notation; it is 5/);
  wrong(null, /must be a notation/);
  wrong([], /no notation in it/);
  wrong(['auto'], /no notation in it/);
  wrong(['plain'], /takes the notations, and not their names; it has "plain"/);
  wrong([plain, 'auto'], /"auto" can only be the first one/);
  wrong([plain, { ...mine, name: 'plain' }], /two notations with the name "plain"/);
  wrong([plain, 7], /Each item of the list of notations must be a notation; it is 7/);
  for (const name of [undefined, '', 'auto', 3]) wrong({ ...mine, name }, /a name of its own/);
  wrong({ name: 'mine' }, /"mine" must have a function "read"/);
  wrong({ ...mine, modifierNames: 'kh' }, /modifierNames of the notation "mine"/);
  wrong({ ...mine, modifierNames: [1] }, /modifierNames of the notation "mine"/);
  wrong({ ...mine, functions: 5 }, /functions of the notation "mine"/);
  assert.throws(() => validateConfig({ notation: { ...mine, functions: { d6: fn(0) } } }), /reads as a die/);
});

test('a limit goes down as far as 1 and up to its ceiling, and a limit over the ceiling throws a RangeError', () => {
  for (const [name, max] of Object.entries(MAX_LIMITS)) {
    assert.doesNotThrow(() => validateConfig({ limits: { [name]: 1 } }), name);
    assert.doesNotThrow(() => validateConfig({ limits: { [name]: max } }), name);
    assert.throws(() => validateConfig({ limits: { [name]: max + 1 } }), { name: 'RangeError', message: new RegExp(`limits\\.${name} .*up to ${max}`) });
    assert.throws(() => validateConfig({ limits: { [name]: 0 } }), RangeError, name);
    assert.throws(() => validateConfig({ limits: { [name]: 1.5 } }), RangeError, name);
    assert.throws(() => validateConfig({ limits: { [name]: '5' } }), RangeError, name);
    assert.throws(() => validateConfig({ limits: { [name]: NaN } }), RangeError, name);
  }
  assert.doesNotThrow(() => validateConfig({ limits: { dice: undefined } }));
});

test('depth and nameDepth cannot go above their default, because the stack of JavaScript has to hold them', () => {
  assert.throws(() => validateConfig({ limits: { depth: 101 } }), { name: 'RangeError', message: /only be lowered/ });
  assert.throws(() => validateConfig({ limits: { nameDepth: 11 } }), { name: 'RangeError', message: /only be lowered/ });
  assert.doesNotThrow(() => validateConfig({ limits: { depth: 100, nameDepth: 10 } }));
  assert.doesNotThrow(() => validateConfig({ limits: { depth: 3, nameDepth: 2 } }));
});

test('a default of Dice Roller that is not a whole number from 1 to 1 000 000 000 throws a RangeError (Safeguard S63)', () => {
  assert.doesNotThrow(() => obsidiandiceroller.with({ count: 1, faces: 1_000_000_000 }));
  for (const bad of [0, -1, 1.5, 1_000_000_001, NaN, Infinity, '6', null]) {
    assert.throws(() => obsidiandiceroller.with({ count: bad as number }), { name: 'RangeError', message: /^count must be a whole number/ });
    assert.throws(() => obsidiandiceroller.with({ faces: bad as number }), { name: 'RangeError', message: /^faces must be a whole number/ });
  }
  assert.throws(() => obsidiandiceroller.with({ sides: 6 } as never), { name: 'TypeError', message: /sides/ });
  // One goes over the other, key by key, and the first one does not change.
  const both = obsidiandiceroller.with({ count: 2, faces: 8 }).with({ faces: 10, count: undefined });
  const engine = createEngine({ notation: both, average: true });
  assert.equal(engine.rollTotal('d'), 11);
  assert.equal(createEngine({ notation: obsidiandiceroller, average: true }).rollTotal('3d6'), 10.5);
});

test('the names of functions and of modifiers follow the rules of the registries, with their messages', () => {
  assert.throws(() => validateConfig({ functions: { add: { 'not a name': fn(0) } } }), /"not a name" is not a valid function name/);
  assert.throws(() => validateConfig({ functions: { add: { d6: fn(0) } } }), /"d6" cannot be a function name: it reads as a die/);
  assert.doesNotThrow(() => validateConfig({ functions: { add: { 'user.attack': fn(0) } } }));
  assert.throws(() => validateConfig({ modifiers: { add: { Foo: modifier } } }), /"Foo" is not a valid modifier name/);
  // A name of a notation is only taken where the notation is (Safeguard S57), whichever of the two comes first.
  for (const name of ['kh', 'khd']) {
    const modifiers = { add: { [name]: modifier } };
    const refused = new RegExp(`"${name}" cannot be a modifier name: it reads as modifiers of the notation "plain"`);
    assert.throws(() => createEngine({ notation: plain, modifiers }), refused);
    assert.throws(() => createEngine({ notation: plain }).roll('1d6', { modifiers }), refused);
    assert.throws(() => createEngine({ modifiers }).with({ notation: plain }), refused);
    assert.throws(() => createEngine({ notation: signs, modifiers }).roll('1d6', { notation: plain }), refused);
    assert.doesNotThrow(() => createEngine({ notation: signs, modifiers }));
  }
  assert.throws(() => validateConfig({ modifiers: { add: { foo: { takes: 'nothing' } } } }), /"foo" is not valid/);
  assert.doesNotThrow(() => validateConfig({ modifiers: { add: { foo: modifier } } }));
});

test('merge: a key of the top layer wins, an undefined key leaves the one below, and false and 0 are values', () => {
  const below: DiceConfig = { notation: obsidiandiceroller, average: true, symbolName: (s) => `a ${s}`, table: () => undefined };
  const top: DiceConfig = { notation: undefined, average: false, symbolName: (s) => `b ${s}` };
  const merged = mergeConfig(below, top);
  assert.equal(merged.notation, obsidiandiceroller);
  assert.equal(merged.average, false);
  assert.equal(merged.symbolName?.('x'), 'b x');
  assert.equal(merged.table, below.table);
  assert.deepEqual(Object.keys(mergeConfig({}, { notation: undefined })), []);
});

test('merge: random of null or undefined does not clear the random of the layer below', () => {
  const source = seeded(1);
  assert.equal(mergeConfig({ random: source }, { random: null as unknown as undefined }).random, source);
  assert.equal(mergeConfig({ random: source }, { random: undefined }).random, source);
  const other = (): number => 0.5;
  assert.equal(mergeConfig({ random: source }, { random: other }).random, other);
});

test('merge: limits go key by key', () => {
  const merged = mergeConfig({ limits: { dice: 50, results: 20 } }, { limits: { dice: 60, depth: undefined } });
  assert.deepEqual(merged.limits, { dice: 60, results: 20 });
});

test('merge: notations go before the ones below, a name chooses one, and the result gives the same settings again', () => {
  const other: Notation = { ...plain, suggestsOthers: false };
  const cases: [string, DiceConfig['notation'][], (Notation | 'auto')[], string][] = [
    ['one', [plain], [plain], 'plain'],
    ['a list', [[plain, signs]], [plain, signs], 'plain'],
    ['one over another', [plain, signs], [signs, plain], 'signs'],
    ['a list over a list', [[plain, signs], [rpgdiceroller, signs]], [rpgdiceroller, signs, plain], 'rpgdiceroller'],
    ['the same name takes the place', [[signs, plain], other], [other, signs], 'plain'],
    ['a name', [[plain, signs, rpgdiceroller], 'rpgdiceroller'], [rpgdiceroller, plain, signs], 'rpgdiceroller'],
    ['the name of the first', [[plain, signs], 'plain'], [plain, signs], 'plain'],
    ['auto', [[plain, signs], 'auto'], ['auto', plain, signs], 'auto'],
    ['auto in the list', [['auto', plain, signs]], ['auto', plain, signs], 'auto'],
    ['a name over auto', [['auto', plain, signs], 'signs'], [signs, plain], 'signs'],
    ['one over auto', [['auto', plain], signs], [signs, plain], 'signs'],
  ];
  for (const [what, layers, expected, name] of cases) {
    const merged = layers.reduce<Readonly<DiceConfig>>((all, notation) => mergeConfig(all, { notation }), {});
    const kept = merged.notation as Notation | readonly (Notation | 'auto')[];
    const list = Array.isArray(kept) ? (kept as readonly (Notation | 'auto')[]) : [kept as Notation];
    assert.equal(list.length, expected.length, what);
    list.forEach((one, i) => assert.equal(one, expected[i], what));
    if (Array.isArray(kept)) assert.ok(Object.isFrozen(kept), what);
    validateConfig(merged);
    const settings = settingsOf(merged);
    assert.equal(settings.notation, name, what);
    const layered = layers.reduce((engine, notation) => engine.with({ notation }), createEngine());
    assert.deepEqual(layered.config, merged, what);
  }
  assert.throws(() => mergeConfig({}, { notation: 'plain' }), { name: 'RangeError', message: /There is no notation to read the formula/ });
  assert.throws(() => mergeConfig({ notation: [plain, signs] }, { notation: 'dnd' }), { name: 'RangeError', message: /no notation with the name "dnd" here; there is "plain", "signs"/ });
});

test('merge: resolve chains, the top layer first, and passes the extra arguments to both', () => {
  const seen: unknown[][] = [];
  const below = ((name: string, ...rest: unknown[]) => {
    seen.push(['below', name, ...rest]);
    return name === 'b' ? 2 : undefined;
  }) as NonNullable<DiceConfig['resolve']>;
  const top = ((name: string, ...rest: unknown[]) => {
    seen.push(['top', name, ...rest]);
    return name === 'a' ? 1 : undefined;
  }) as NonNullable<DiceConfig['resolve']>;
  const { resolve } = mergeConfig({ resolve: below }, { resolve: top });
  const call = resolve as (...args: unknown[]) => unknown;
  assert.equal(call('a', 'context'), 1);
  assert.equal(call('b', 'context'), 2);
  assert.equal(call('c', 'context'), undefined);
  assert.deepEqual(seen, [['top', 'a', 'context'], ['top', 'b', 'context'], ['below', 'b', 'context'], ['top', 'c', 'context'], ['below', 'c', 'context']]);
  assert.equal(mergeConfig({ resolve: below }, {}).resolve, below);
  assert.equal(mergeConfig({}, { resolve: top }).resolve, top);
});

test('merge: modifiers.add goes key by key, and the same name in the top layer replaces the one below', () => {
  const other = { ...modifier } as DiceModifier;
  const merged = mergeConfig({ modifiers: { add: { foo: modifier, bar: modifier } } }, { modifiers: { add: { foo: other } } });
  assert.deepEqual(Object.keys(merged.modifiers?.add ?? {}).sort(), ['bar', 'foo']);
  assert.equal(merged.modifiers?.add?.foo, other);
});

test('functions layer by layer: the package, then an add, then a remove that takes the added one out', () => {
  const below = applyFunctions(BUILT_IN, { add: { foo: fn(1) } });
  assert.ok(below.has('foo') && below.has('max'));
  const above = applyFunctions(below, { remove: ['foo', 'max'] });
  assert.ok(!above.has('foo') && !above.has('max') && above.has('floor'));
  const replacement = fn(2);
  assert.equal(applyFunctions(BUILT_IN, { add: { max: replacement } }).get('max'), replacement);
});

test('functions layer by layer: builtIns in a layer ignores what the layers below added and took out', () => {
  const below = applyFunctions(BUILT_IN, { add: { foo: fn(1) }, remove: ['max'] });
  const fresh = applyFunctions(below, { builtIns: true });
  assert.ok(fresh.has('max') && !fresh.has('foo'));
  const none = applyFunctions(below, { builtIns: false, add: { bar: fn(2) } });
  assert.deepEqual(names(none), ['bar']);
});

test('functions: a name in add stays even when the same layer removes it, and replaces the function of the package', () => {
  const replacement = fn(7);
  const layer = applyFunctions(BUILT_IN, { add: { max: replacement }, remove: ['max'] });
  assert.equal(layer.get('max'), replacement);
});

test('functions: __proto__ is a name as any other, in one layer and over another', () => {
  const own = (offset: number): Record<string, RollFunction> => Object.fromEntries([['__proto__', fn(offset)]]);
  const engine = createEngine({ notation: plain, functions: { add: own(1) } });
  const total = (one: typeof engine): number | null => one.roll('__proto__(1)').total;
  assert.equal(total(engine), 2);
  assert.equal(total(engine.with({ functions: { add: { other: fn(5) } } })), 2);
  assert.equal(total(engine.with({ functions: { add: own(2) } })), 3);
  const gone = engine.with({ functions: { remove: ['__proto__'] } }).tryRoll('__proto__(1)');
  assert.ok(!gone.ok && gone.error.code === 'unknownFunction');
});

test('functions: remove with a name that is not there throws an Error, and so does the merge of the same layers', () => {
  assert.throws(() => applyFunctions(BUILT_IN, { remove: ['maxx'] }), { name: 'Error', message: /"maxx"/ });
  assert.throws(() => applyFunctions(BUILT_IN, { builtIns: false, remove: ['max'] }), /"max"/);
  assert.throws(() => mergeConfig({}, { functions: { remove: ['maxx'] } }), /"maxx"/);
  assert.throws(() => mergeConfig({ functions: { builtIns: false } }, { functions: { remove: ['max'] } }), /"max"/);
  // A name that the same layer adds can be removed first and added again.
  assert.doesNotThrow(() => applyFunctions(BUILT_IN, { add: { foo: fn(1) }, remove: ['foo'] }));
});

/** Every layer of functions, one after the other, as a roll would see them. */
function oneByOne(layers: DiceConfig[]): ReadonlyMap<string, RollFunction> {
  return layers.reduce<ReadonlyMap<string, RollFunction>>((registry, layer) => (layer.functions ? applyFunctions(registry, layer.functions) : registry), BUILT_IN);
}

test('the merged config gives the registry that the layers give one by one, and a new engine accepts the stored config', () => {
  const a = fn(1);
  const b = fn(2);
  const c = fn(3);
  const options: DiceConfig['functions'][] = [
    undefined,
    {},
    { add: { foo: a } },
    { add: { foo: b, bar: b } },
    { add: { max: c } },
    { remove: ['max'] },
    { remove: ['foo'] },
    { remove: ['floor', 'foo'] },
    { builtIns: false },
    { builtIns: true },
    { builtIns: false, add: { foo: c } },
    { builtIns: true, remove: ['abs'] },
    { add: { abs: a }, remove: ['abs'] },
  ];
  let combos = 0;
  for (const x of options) {
    for (const y of options) {
      for (const z of options) {
        const layers = [x, y, z].map((functions) => (functions ? { functions } : {})) as DiceConfig[];
        let layered: ReadonlyMap<string, RollFunction> | Error;
        try {
          layered = oneByOne(layers);
        } catch (e) {
          layered = e as Error;
        }
        let merged: Readonly<DiceConfig> | Error;
        try {
          merged = layers.reduce<Readonly<DiceConfig>>((all, layer) => mergeConfig(all, layer), {});
        } catch (e) {
          merged = e as Error;
        }
        combos++;
        if (layered instanceof Error) {
          assert.ok(merged instanceof Error, JSON.stringify([x, y, z]));
          continue;
        }
        assert.ok(!(merged instanceof Error), JSON.stringify([x, y, z]));
        const registry = functionsOf(merged.functions);
        assert.deepEqual(names(registry), names(layered), JSON.stringify([x, y, z]));
        for (const [name, f] of layered) assert.equal(registry.get(name), f, name);
        // The stored config is a config like any other: it validates, and it gives the same registry again.
        validateConfig(merged);
        assert.deepEqual(names(settingsOf(merged).functions), names(layered));
      }
    }
  }
  assert.equal(combos, options.length ** 3);
});

test('a name that only a layer below added leaves no trace when a layer above removes it', () => {
  const merged = mergeConfig({ functions: { add: { foo: fn(1) } } }, { functions: { remove: ['foo'] } });
  assert.deepEqual(merged.functions?.add, {});
  assert.deepEqual(merged.functions?.remove, []);
  assert.doesNotThrow(() => settingsOf(merged));
});

test('the merged config is frozen one level deep, and the objects inside it, but not random, functions or what table gives', () => {
  const source = seeded(7);
  const table = (): undefined => undefined;
  const merged = mergeConfig({}, { random: source, table, limits: { dice: 50 }, functions: { add: { foo: fn(1) } }, modifiers: { add: { foo: modifier } } });
  assert.ok(Object.isFrozen(merged));
  for (const inside of [merged.limits, merged.functions, merged.functions?.add, merged.modifiers, merged.modifiers?.add]) assert.ok(Object.isFrozen(inside));
  assert.throws(() => {
    (merged.limits as { dice: number }).dice = 1;
  }, TypeError);
  assert.equal(merged.limits?.dice, 50);
  assert.ok(!Object.isFrozen(source));
  assert.ok(!Object.isFrozen(table));
  assert.ok(!Object.isFrozen(merged.functions?.add?.foo));
  // A source with a seed goes on moving its own state.
  const first = source.next();
  assert.notEqual(source.next(), first);
  // The layers that went into it are not changed.
  const layer: DiceConfig = { limits: { dice: 5 } };
  mergeConfig({}, layer);
  assert.ok(!Object.isFrozen(layer) && !Object.isFrozen(layer.limits));
});

// The engine: the global config, the instances and the layer of the call

/** Runs `body` with the global config as the package ships it, and puts the one that was there back. */
function withGlobal(body: () => void): void {
  const before = configure({}, { mode: 'replace' });
  try {
    body();
  } finally {
    configure(before, { mode: 'replace' });
  }
}

const seeds = (...values: number[]): (() => number) => {
  let i = 0;
  return () => values[i++ % values.length];
};
const totalOf = (result: ReturnType<typeof tryRoll>): number => {
  assert.ok(result.ok, JSON.stringify(result));
  const { value } = result;
  assert.equal(value.kind, 'number');
  return value.kind === 'number' ? value.value : NaN;
};

test('without any config there is no notation, and every way of reading says what to do', () => {
  withGlobal(() => {
    assert.deepEqual(getConfig(), {});
    const none = { name: 'TypeError', message: /There is no notation to read the formula\. Import one and give it to `notation`/ };
    assert.throws(() => tryRoll('2d6'), none);
    const empty = createEngine();
    for (const call of [() => empty.roll('2d6'), () => empty.check('2d6'), () => empty.check([{ text: '2d6' }]), () => empty.preview([{ text: '2d6' }]), () => empty.tryRoll([{ text: '2d6' }], {})]) assert.throws(call, none);
    assert.throws(() => empty.roll('2d6', { notation: 'auto' }), none);
    assert.throws(() => empty.check([{ text: '2d6' }], { notation: 'auto' }), none);
    assert.throws(() => empty.roll('2d6', { notation: 'plain' }), { ...none, name: 'RangeError' });
    // The notation of the call is enough.
    assert.equal(totalOf(tryRoll('2d6', { notation: plain, random: seeds(0.5) })), 8);
    const outcome = createEngine({ notation: plain }).roll('2d6');
    assert.throws(() => empty.edit(outcome), none);
    assert.throws(() => createEngine({ notation: signs }).edit(outcome), /no notation with the name "plain" here; there is "signs"/);
  });
});

test('configure changes the loose functions and not an instance of createEngine, and gives back the config it replaced', () => {
  withGlobal(() => {
    const own = createEngine({ notation: plain });
    const before = configure({ notation: obsidiandiceroller });
    assert.deepEqual(before, {});
    assert.equal(getConfig().notation, obsidiandiceroller);
    // `d` alone is a die only in the Dice Roller notation; the plain one reads it as a name.
    assert.ok(tryRoll('d6', { random: seeds(0.5) }).ok);
    assert.equal(own.config.notation, plain);
    assert.ok('error' in own.tryRoll('3d'), 'the instance reads the plain notation, where `3d` is not a formula');
    assert.ok(tryRoll('3d', { random: seeds(0.5) }).ok);
    const previous = configure({ average: true });
    assert.deepEqual(previous, { notation: obsidiandiceroller });
    assert.deepEqual(getConfig(), { notation: obsidiandiceroller, average: true });
    configure(previous, { mode: 'replace' });
    assert.deepEqual(getConfig(), { notation: obsidiandiceroller });
  });
});

test('with makes a new instance and leaves the first one alone; replace ignores the first', () => {
  const base = createEngine({ notation: obsidiandiceroller, limits: { dice: 50 } });
  const next = base.with({ average: true, limits: { length: 20 } });
  assert.deepEqual(base.config, { notation: obsidiandiceroller, limits: { dice: 50 } });
  assert.deepEqual(next.config, { notation: obsidiandiceroller, average: true, limits: { dice: 50, length: 20 } });
  const fresh = base.with({ average: true }, { mode: 'replace' });
  assert.deepEqual(fresh.config, { average: true });
  assert.notEqual(base, next);
  assert.throws(() => base.with({}, { mode: 'other' as 'merge' }), RangeError);
  assert.throws(() => base.with({}, { mod: 'merge' } as never), TypeError);
});

test('a call goes over the instance, and replace in the call ignores the instance', () => {
  const engine = createEngine({ notation: [obsidiandiceroller, plain] });
  assert.ok(engine.tryRoll('3d', { random: seeds(0.5) }).ok);
  assert.ok('error' in engine.tryRoll('3d', { notation: 'plain' }));
  // `replace` drops the notations of the instance too, so the call has to bring its own.
  assert.throws(() => engine.tryRoll('3d', { mode: 'replace', random: seeds(0.5) }), { name: 'TypeError', message: /no notation to read/ });
  assert.ok('error' in engine.tryRoll('3d', { mode: 'replace', notation: plain, random: seeds(0.5) }));
  assert.throws(() => engine.tryRoll('2d6', { mode: 'merge', notaton: 'plain' } as never), TypeError);
});

test('resolve is chained: the call finds one name, the instance another, and both work in one formula', () => {
  const engine = createEngine({ notation: plain, resolve: (name) => (name === 'a' ? { formula: '10', notation: 'plain' } : undefined) });
  const result = engine.tryRoll('a+b', { resolve: (name) => (name === 'b' ? { formula: '5', notation: 'plain' } : undefined) });
  assert.equal(totalOf(result), 15);
  // The one of the call goes first.
  const first = engine.tryRoll('a', { resolve: () => ({ formula: '3', notation: 'plain' }) });
  assert.equal(totalOf(first), 3);
});

test('engine.config is frozen one level deep and has no defaults of the package; random keeps going', () => {
  const source = seeded(42);
  const engine = createEngine({ notation: plain, random: source, limits: { dice: 5 } });
  assert.ok(Object.isFrozen(engine.config) && Object.isFrozen(engine.config.limits));
  assert.deepEqual(Object.keys(engine.config).sort(), ['limits', 'notation', 'random']);
  assert.ok(!Object.isFrozen(source));
  const a = totalOf(engine.tryRoll('1d1000'));
  const b = totalOf(engine.tryRoll('1d1000'));
  const again = seeded(42);
  assert.deepEqual([a, b], [Math.floor(again.next() * 1000) + 1, Math.floor(again.next() * 1000) + 1]);
  assert.ok(Object.isFrozen(getConfig()));
});

test("'auto' reads signs dice as signs and the rest as plain, in roll, rollFormula and check", () => {
  const engine = createEngine({ notation: ['auto', plain, signs], random: seeds(0.5) });
  assert.ok(engine.tryRoll('2g1y').ok);
  assert.equal(totalOf(engine.tryRoll('2d6')), 8);
  assert.equal(engine.roll('2d6').value.kind, 'number');
  assert.ok(engine.roll('2g1y').value.kind !== 'number');
  assert.deepEqual(engine.check('2g1y'), { ok: true, end: 4, notation: 'signs' });
  assert.deepEqual(engine.check('2d6'), { ok: true, end: 3, notation: 'plain' });
  assert.ok('error' in engine.check('2d6+'));
  // A saved formula keeps the notation `resolve` gives it.
  const saved = createEngine({ notation: ['auto', plain], random: seeds(0.5), resolve: () => ({ formula: '1d6', notation: 'plain' }) });
  assert.equal(totalOf(saved.tryRoll('hit+1')), 5);
});

test('a call without options makes no settings, and the same add object builds its registry once', () => {
  const engine = createEngine({ notation: plain, random: seeds(0.5) });
  const add = { twice: { args: { min: 1, max: 1 }, map: (value: number) => value * 2 } as RollFunction };
  const addModifiers = { top: modifier };
  engineCounts.settings = 0;
  buildCounts.functions = 0;
  buildCounts.modifiers = 0;
  engine.tryRoll('2d6');
  engine.check('2d6');
  engine.roll('2d6');
  assert.equal(engineCounts.settings, 0, 'no options: the settings of the instance, as they are');
  assert.equal(buildCounts.functions + buildCounts.modifiers, 0);
  engine.tryRoll('twice(2)', { functions: { add } });
  engine.tryRoll('twice(3)', { functions: { add } });
  engine.tryRoll('twice(4)', { functions: { add } });
  assert.equal(buildCounts.functions, 1, 'the same add object: one registry');
  engine.tryRoll('twice(2)', { functions: { add: { ...add } } });
  assert.equal(buildCounts.functions, 2, 'another object that is equal by content: another registry');
  engine.tryRoll('2d6', { modifiers: { add: addModifiers } });
  engine.tryRoll('2d6', { modifiers: { add: addModifiers } });
  assert.equal(buildCounts.modifiers, 1);
  // Neither the name of a notation nor another order of them builds the registry again.
  const two = createEngine({ notation: [plain, signs], modifiers: { add: addModifiers } });
  const built = buildCounts.modifiers;
  two.tryRoll('2d6', { notation: 'signs' });
  two.tryRoll('2d6', { notation: 'signs', modifiers: { add: addModifiers } });
  assert.equal(buildCounts.modifiers - built, 1);
  engineCounts.settings -= 2;
  // A call with other options but no functions or modifiers builds no registry.
  const before = buildCounts.functions + buildCounts.modifiers;
  engine.tryRoll('2d6', { average: true });
  assert.equal(buildCounts.functions + buildCounts.modifiers, before);
  assert.equal(engineCounts.settings, 7, "one for each call that has options");
});

test('a configure with a function added shows in the loose functions only', () => {
  withGlobal(() => {
    const add = { twice: { args: { min: 1, max: 1 }, map: (value: number) => value * 2 } as RollFunction };
    configure({ notation: plain, functions: { add } });
    assert.equal(totalOf(tryRoll('twice(4)')), 8);
    assert.ok('error' in createEngine({ notation: plain }).tryRoll('twice(4)'));
    configure({ functions: { remove: ['twice'] } });
    assert.ok('error' in tryRoll('twice(4)'));
  });
});

test('the options of a call are checked at the start of the call', () => {
  const engine = createEngine({ notation: plain });
  assert.throws(() => engine.tryRoll('1d6', { notation: 'nope' }), { name: 'RangeError', message: /"nope" here; there is "plain"/ });
  assert.throws(() => engine.tryRoll('1d6', { notation: [] }), TypeError);
  assert.throws(() => engine.check('1d6', { limits: { dice: 1_000_000 } }), RangeError);
});
