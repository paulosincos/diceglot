/**
 * The random sources of the `random` namespace, their golden values (a contract: S13) and how a roll request takes them.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { random, tryRoll } from './all.ts';
import type { SeededAlgorithm } from './all.ts';
import { fixZeros } from '../src/random/seeded.ts';
import { unnamed } from './helpers.ts';

const ALGORITHMS: SeededAlgorithm[] = ['xoshiro128**', 'sfc32', 'mulberry32'];

// The two numbers of the 53-bit calculation, from known words.
const float53 = (a: number, b: number): number => ((a >>> 5) * 67108864 + (b >>> 6)) / 9007199254740992;

// Sources without a seed

test('math() reads the Math.random of the moment', () => {
  const original = Math.random;
  const source = random.math();
  try {
    Math.random = () => 0.25;
    assert.equal(source.next(), 0.25);
    Math.random = () => 0.75;
    assert.equal(source.next(), 0.75);
  } finally {
    Math.random = original;
  }
});

/** Replaces `globalThis.crypto` for a test, and puts the original back. */
function withCrypto(fake: unknown, body: () => void): void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  assert.ok(descriptor === undefined || descriptor.configurable, 'globalThis.crypto must be configurable for this test');
  Object.defineProperty(globalThis, 'crypto', { value: fake, configurable: true, writable: true });
  try {
    body();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else delete (globalThis as { crypto?: unknown }).crypto;
  }
}

test('crypto() makes a number of 53 bits from two words, and one call fills 64 numbers', () => {
  let calls = 0;
  let counter = 0;
  withCrypto(
    {
      getRandomValues(array: Uint32Array) {
        calls++;
        for (let i = 0; i < array.length; i++) array[i] = counter++ * 1000003;
        return array;
      },
    },
    () => {
      const source = random.crypto();
      assert.equal(calls, 0, 'nothing is read at creation');
      assert.equal(source.next(), float53(0, 1000003));
      assert.equal(calls, 1);
      for (let i = 1; i < 64; i++) source.next();
      assert.equal(calls, 1, '64 numbers use 128 words');
      assert.equal(source.next(), float53(128 * 1000003, 129 * 1000003));
      assert.equal(calls, 2, 'the 65th number refills');
    },
  );
});

test('crypto() throws when it is created, not when it rolls, if there is no Web Crypto', () => {
  withCrypto(undefined, () => assert.throws(() => random.crypto(), /no Web Crypto/));
  withCrypto({}, () => assert.throws(() => random.crypto(), /no Web Crypto/));
});

test('crypto() gives numbers from 0 up to 1 with the real Web Crypto', () => {
  const source = random.crypto();
  for (let i = 0; i < 200; i++) {
    const value = source.next();
    assert.ok(value >= 0 && value < 1);
  }
});

test('sequence() gives its values in order, from a copy', () => {
  const values = [0.1, 0.2, 0.3];
  const source = random.sequence(values);
  values[0] = 0.9;
  assert.deepEqual([source.next(), source.next(), source.next()], [0.1, 0.2, 0.3]);
});

test('sequence() checks every value when it is created, and names the first bad index', () => {
  assert.throws(() => random.sequence([0.1, 1, -1]), (e: unknown) => e instanceof RangeError && /index 1\b/.test(e.message));
  assert.throws(() => random.sequence([0.1, 0.2, Number.NaN]), (e: unknown) => e instanceof RangeError && /index 2\b/.test(e.message));
  assert.throws(() => random.sequence([-0.5]), (e: unknown) => e instanceof RangeError && /index 0\b/.test(e.message));
  assert.throws(() => random.sequence(['0.5' as unknown as number]), RangeError);
});

test('sequence() throws when it runs out, or goes on with `then`', () => {
  const plain = random.sequence([0.5]);
  plain.next();
  assert.throws(() => plain.next(), { message: 'The sequence ran out after 1 numbers.' });

  const withFunction = random.sequence([0.5], { then: () => 0.125 });
  assert.deepEqual([withFunction.next(), withFunction.next(), withFunction.next()], [0.5, 0.125, 0.125]);

  const withSource = random.sequence([], { then: random.sequence([0.4, 0.6]) });
  assert.deepEqual([withSource.next(), withSource.next()], [0.4, 0.6]);
  assert.throws(() => withSource.next(), /ran out/);
});

test('record() remembers every number in order, with Math.random as the default', () => {
  const original = Math.random;
  try {
    Math.random = () => 0.5;
    const recorder = random.record();
    assert.equal(recorder.next(), 0.5);
    Math.random = () => 0.75;
    assert.equal(recorder.next(), 0.75);
    assert.deepEqual(recorder.draws, [0.5, 0.75]);
  } finally {
    Math.random = original;
  }
  const fromFunction = random.record(() => 0.3);
  fromFunction.next();
  assert.deepEqual(fromFunction.draws, [0.3]);
  const fromSource = random.record(random.sequence([0.2]));
  fromSource.next();
  assert.deepEqual(fromSource.draws, [0.2]);
});

test('takeDraws() gives the numbers and forgets them', () => {
  const recorder = random.record(random.sequence([0.1, 0.2, 0.3]));
  recorder.next();
  recorder.next();
  assert.deepEqual(recorder.takeDraws(), [0.1, 0.2]);
  assert.deepEqual(recorder.draws, []);
  recorder.next();
  assert.deepEqual(recorder.takeDraws(), [0.3]);
});

// Seeded sources: golden values (Safeguard S13)

const SEEDS: [string, number | string][] = [
  ['42', 42],
  ["'diceglot'", 'diceglot'],
  ["''", ''],
];

const HASHES: [number | string, number[]][] = [
  [42, [2814168319, 14930478, 1039855864, 944835771]],
  ['42', [2814168319, 14930478, 1039855864, 944835771]],
  ['diceglot', [1842616777, 1034687065, 3276564355, 1087723583]],
  ['', [41608494, 3485963809, 1435736333, 1262568316]],
  ['ação 🎲', [2323131343, 2109455106, 24041001, 2979925302]],
];

test('the hash of a seed gives the words of the state', () => {
  for (const [seed, words] of HASHES) {
    assert.deepEqual(random.seeded(seed).getState(), { algorithm: 'xoshiro128**', words }, String(seed));
    assert.deepEqual(random.seeded(seed, 'sfc32').getState(), { algorithm: 'sfc32', words }, String(seed));
    assert.deepEqual(random.seeded(seed, 'mulberry32').getState(), { algorithm: 'mulberry32', words: [words[0]] }, String(seed));
  }
});

const NEXT: Record<string, Record<SeededAlgorithm, number[]>> = {
  '42': {
    'xoshiro128**': [0.02333134847669993, 0.4696653591101819, 0.7995689655793959],
    sfc32: [0.8786876157108918, 0.3978636080624508, 0.5700749062077833],
    mulberry32: [0.6706536269030907, 0.07160529270098337, 0.25547713497281554],
  },
  "'diceglot'": {
    'xoshiro128**': [0.6234867208258589, 0.8357105431256269, 0.46891346110661036],
    sfc32: [0.9231798899190551, 0.8821436161452164, 0.25150973369305474],
    mulberry32: [0.4781785538482667, 0.47429750535833837, 0.6333601755585562],
  },
  "''": {
    'xoshiro128**': [0.04177705290398903, 0.09987216442864988, 0.8952699869579211],
    sfc32: [0.11529152179924773, 0.5237536425603319, 0.1764069331836119],
    mulberry32: [0.02388156643095607, 0.6664838017881444, 0.27699435217693413],
  },
};

test('three next() from a seed are fixed, for each algorithm', () => {
  for (const [name, seed] of SEEDS) {
    for (const algorithm of ALGORITHMS) {
      const source = random.seeded(seed, algorithm);
      assert.deepEqual([source.next(), source.next(), source.next()], NEXT[name][algorithm], `${name} ${algorithm}`);
    }
  }
});

test('three uint32() from the seed 42 are fixed, for each algorithm', () => {
  const expected: Record<SeededAlgorithm, number[]> = {
    'xoshiro128**': [100207378, 2507053714, 2017197372],
    sfc32: [3773934568, 1728522555, 1708811191],
    mulberry32: [2880435419, 334545794, 307542373],
  };
  for (const algorithm of ALGORITHMS) {
    const source = random.seeded(42, algorithm);
    assert.deepEqual([source.uint32(), source.uint32(), source.uint32()], expected[algorithm], algorithm);
  }
});

test('the state and the fork after three next() from the seed 42 are fixed', () => {
  const expected: Record<SeededAlgorithm, { state: number[]; child: number[]; childNext: number[]; parentNext: number }> = {
    'xoshiro128**': {
      state: [2978396224, 996956466, 3086351873, 1285862798],
      child: [3499794298, 3187495579, 2673078148, 2778291385],
      childNext: [0.7646886526206219, 0.17421955516751175],
      parentNext: 0.6208094966431519,
    },
    sfc32: {
      state: [1890232129, 3907120879, 1516274236, 944835777],
      child: [1427085273, 8431994, 2110591852, 2720700934],
      childNext: [0.9676949535170474, 0.6164175817612275],
      parentNext: 0.808080643212001,
    },
    mulberry32: {
      state: [918661309],
      child: [1511783055],
      childNext: [0.9779465240086788, 0.9982034963312583],
      parentNext: 0.8529721201469586,
    },
  };
  for (const algorithm of ALGORITHMS) {
    const parent = random.seeded(42, algorithm);
    for (let i = 0; i < 3; i++) parent.next();
    const want = expected[algorithm];
    assert.deepEqual(parent.getState(), { algorithm, words: want.state }, algorithm);
    const child = parent.fork();
    assert.deepEqual(child.getState(), { algorithm, words: want.child }, algorithm);
    assert.equal(child.algorithm, algorithm);
    assert.deepEqual([child.next(), child.next()], want.childNext, algorithm);
    assert.equal(parent.next(), want.parentNext, algorithm);
  }
});

test('xoshiro128** is the default, and a number and its text are the same seed', () => {
  assert.equal(random.seeded(1).algorithm, 'xoshiro128**');
  assert.equal(random.seeded('7').next(), random.seeded(7).next());
  // The test vector of the algorithm itself: the state [1, 2, 3, 4] gives 11520, 0, 5927040, 70819200.
  const source = random.fromState({ algorithm: 'xoshiro128**', words: [1, 2, 3, 4] });
  assert.deepEqual([source.uint32(), source.uint32(), source.uint32(), source.uint32()], [11520, 0, 5927040, 70819200]);
});

test('the state is a copy, and it can be saved as JSON and continued', () => {
  for (const algorithm of ALGORITHMS) {
    const a = random.seeded('save', algorithm);
    a.next();
    const state = a.getState();
    state.words[0] = 0;
    assert.notDeepEqual(a.getState().words[0], 0, 'changing the copy changes nothing');
    const saved = JSON.parse(JSON.stringify(a.getState()));
    const b = random.fromState(saved);
    assert.deepEqual([b.next(), b.next()], [a.next(), a.next()], algorithm);
  }
});

test('fromState() and setState() copy the state they are given', () => {
  const state = { algorithm: 'sfc32' as const, words: [1, 2, 3, 4] };
  const source = random.fromState(state);
  state.words[0] = 99;
  assert.deepEqual(source.getState().words, [1, 2, 3, 4]);
  const given = { algorithm: 'sfc32' as const, words: [5, 6, 7, 8] };
  source.setState(given);
  given.words[0] = 99;
  assert.deepEqual(source.getState().words, [5, 6, 7, 8]);
});

test('a saved state, after more numbers, goes back to the same point', () => {
  for (const algorithm of ALGORITHMS) {
    const source = random.seeded(3, algorithm);
    source.next();
    const saved = source.getState();
    const first = [source.next(), source.next(), source.next()];
    source.setState(saved);
    assert.deepEqual([source.next(), source.next(), source.next()], first, algorithm);
  }
});

test('setState() refuses the state of another algorithm', () => {
  const source = random.seeded(1, 'sfc32');
  assert.throws(() => source.setState(random.seeded(1, 'mulberry32').getState()), RangeError);
});

// Safeguard S51: seeds and states are checked

test('a seed that is not a safe integer or a text is refused', () => {
  for (const seed of [1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
    assert.throws(() => random.seeded(seed), RangeError, String(seed));
  }
  for (const seed of [null, undefined, {}, true, 10n]) {
    assert.throws(() => random.seeded(seed as unknown as number), TypeError, String(seed));
  }
  assert.doesNotThrow(() => random.seeded(-5));
  assert.doesNotThrow(() => random.seeded(Number.MAX_SAFE_INTEGER));
});

test('an unknown algorithm is refused', () => {
  assert.throws(() => random.seeded(1, 'pcg' as SeededAlgorithm), RangeError);
  assert.throws(() => random.fromState({ algorithm: 'pcg' as SeededAlgorithm, words: [1] }), RangeError);
});

test('a state with the wrong number of words, or a bad word, is refused', () => {
  assert.throws(() => random.fromState({ algorithm: 'sfc32', words: [1, 2, 3] }), RangeError);
  assert.throws(() => random.fromState({ algorithm: 'mulberry32', words: [1, 2] }), RangeError);
  assert.throws(() => random.fromState({ algorithm: 'mulberry32', words: 5 as unknown as number[] }), RangeError);
  for (const word of [-1, 1.5, 2 ** 32, Number.NaN, '1' as unknown as number]) {
    assert.throws(() => random.fromState({ algorithm: 'sfc32', words: [1, 2, 3, word] }), RangeError, String(word));
  }
  assert.doesNotThrow(() => random.fromState({ algorithm: 'sfc32', words: [0, 0, 0, 2 ** 32 - 1] }));
  assert.throws(() => random.fromState(null as never), TypeError);
  assert.throws(() => random.seeded(1).setState(undefined as never), TypeError);
});

test('xoshiro128** never has four zero words', () => {
  assert.throws(() => random.fromState({ algorithm: 'xoshiro128**', words: [0, 0, 0, 0] }), RangeError);
  assert.throws(() => random.seeded(1).setState({ algorithm: 'xoshiro128**', words: [0, 0, 0, 0] }), RangeError);
  // No real seed hashes to four zeros, so the function that fixes it is called by hand.
  assert.deepEqual(fixZeros([0, 0, 0, 0], 'xoshiro128**'), [1, 0, 0, 0]);
  assert.deepEqual(fixZeros([0, 0, 0, 0], 'sfc32'), [0, 0, 0, 0]);
  assert.deepEqual(fixZeros([0, 5, 0, 0], 'xoshiro128**'), [0, 5, 0, 0]);
  // sfc32 and mulberry32 may keep zeros.
  assert.doesNotThrow(() => random.fromState({ algorithm: 'sfc32', words: [0, 0, 0, 0] }));
  assert.doesNotThrow(() => random.fromState({ algorithm: 'mulberry32', words: [0] }));
});

test('the numbers of a seeded source are from 0 up to 1', () => {
  for (const algorithm of ALGORITHMS) {
    const source = random.seeded('range', algorithm);
    for (let i = 0; i < 2000; i++) {
      const value = source.next();
      assert.ok(value >= 0 && value < 1, algorithm);
    }
  }
});

// A roll request takes a source

test('a roll takes each kind of source, and a function', () => {
  const sources = [random.math(), random.seeded(1), random.sequence([0.5, 0.5]), random.record(random.seeded(1)), () => 0.5];
  for (const source of sources) {
    const result = tryRoll('2d6', { notation: 'plain', random: source });
    assert.ok(result.ok);
  }
  // A source is called as a method: it may need its `this`.
  const withThis = { base: 0.5, next(): number { return this.base; } };
  assert.deepEqual((tryRoll('1d6', { notation: 'plain', random: withThis }) as { value: unknown }).value, { kind: 'number', value: 4 });
});

test('a random that is neither a function nor a source throws a TypeError, even in a formula without dice', () => {
  for (const bad of [5, {}, 'x', { next: 1 }, true]) {
    assert.throws(() => tryRoll('1+2', { notation: 'plain', random: bad as never }), TypeError, String(bad));
    assert.throws(() => tryRoll('1d6', { notation: 'obsidiandiceroller', random: bad as never }), TypeError, String(bad));
  }
});

test('a random of null or undefined is no random: Math.random is used', () => {
  const original = Math.random;
  try {
    Math.random = () => 0.5;
    for (const none of [null, undefined]) {
      const result = tryRoll('1d6', { notation: 'plain', random: none as never });
      assert.deepEqual((result as { value: unknown }).value, { kind: 'number', value: 4 });
    }
  } finally {
    Math.random = original;
  }
});

test('a recorder does not check the numbers: the roll does', () => {
  assert.throws(() => tryRoll('1d6', { notation: 'plain', random: random.record(() => 7) }), RangeError);
});

test('a roll can be repeated with the numbers of an earlier one (the replay of tables)', () => {
  const first = random.record(random.seeded(5));
  const a = tryRoll('4d6', { notation: 'plain', random: first });
  const replay = random.record(random.sequence(first.draws, { then: random.math() }));
  const b = tryRoll('4d6', { notation: 'plain', random: replay });
  assert.deepEqual(unnamed(b), unnamed(a));
  assert.deepEqual(replay.draws, first.draws);
});

test('a roll of 4d6 with the seed 42 gives fixed faces, for each algorithm', () => {
  const expected: Record<SeededAlgorithm, number[]> = {
    'xoshiro128**': [1, 3, 5, 1],
    sfc32: [6, 3, 4, 4],
    mulberry32: [5, 1, 2, 2],
  };
  for (const algorithm of ALGORITHMS) {
    const result = tryRoll('4d6', { notation: 'plain', random: random.seeded(42, algorithm) });
    assert.ok(result.ok);
    const faces = expected[algorithm];
    assert.deepEqual(result.value, { kind: 'number', value: faces.reduce((a, b) => a + b, 0) }, algorithm);
    assert.equal(result.breakdown, `[${faces.join(', ')}]`, algorithm);
  }
});
