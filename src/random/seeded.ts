/**
 * The seeded sources: three small generators, the hash that turns a seed into
 * their state, and the 53-bit number made of two outputs.
 *
 * Safeguard S13 (docs/safeguards.md): the three algorithms, the hash `cyrb128`
 * and the 53-bit calculation are a contract. The same seed gives the same
 * numbers within a major version, so nothing here changes without a new major.
 *
 * Safeguard S51 (docs/safeguards.md): a seed, a state and a word are checked,
 * and xoshiro128** never keeps four zero words, because it would stop.
 */
import type { SeededAlgorithm, SeededRandom, SeededState } from './types.ts';

const ALGORITHMS: readonly SeededAlgorithm[] = ['xoshiro128**', 'sfc32', 'mulberry32'];

/** How many words each algorithm keeps. */
const SIZE: Readonly<Record<SeededAlgorithm, number>> = { 'xoshiro128**': 4, sfc32: 4, mulberry32: 1 };

const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));

/** The hash of a text, in four unsigned 32-bit words. It reads UTF-16 code units. */
function cyrb128(text: string): number[] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Each step changes the words in place and gives the next 32-bit output. */
const STEPS: Readonly<Record<SeededAlgorithm, (s: number[]) => number>> = {
  'xoshiro128**'(s) {
    const result = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
    const t = s[1] << 9;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotl(s[3], 11);
    for (let i = 0; i < 4; i++) s[i] >>>= 0;
    return result;
  },
  // s = [a, b, c, counter]
  sfc32(s) {
    const t = (((s[0] + s[1]) | 0) + s[3]) | 0;
    s[3] = (s[3] + 1) >>> 0;
    s[0] = (s[1] ^ (s[1] >>> 9)) >>> 0;
    s[1] = (s[2] + (s[2] << 3)) >>> 0;
    s[2] = (rotl(s[2], 21) + t) >>> 0;
    return t >>> 0;
  },
  // s = [state]
  mulberry32(s) {
    let z = (s[0] = (s[0] + 0x6d2b79f5) >>> 0);
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return (z ^ (z >>> 14)) >>> 0;
  },
};

/** xoshiro128** with four zero words would give zeros forever, so the first word becomes 1. */
export function fixZeros(words: number[], algorithm: SeededAlgorithm): number[] {
  if (algorithm === 'xoshiro128**' && words.every((w): boolean => w === 0)) words[0] = 1;
  return words;
}

/** The words a seed gives: the hash of its text. A number is hashed as its decimal text. */
function wordsOf(seed: number | string, algorithm: SeededAlgorithm): number[] {
  if (typeof seed === 'number') {
    if (!Number.isSafeInteger(seed)) throw new RangeError(`A numeric seed must be a safe integer; it was ${String(seed)}.`);
  } else if (typeof seed !== 'string') {
    throw new TypeError(`A seed must be a number or a text; it was ${seed === null ? 'null' : typeof seed}.`);
  }
  const hash = cyrb128(String(seed));
  return fixZeros(algorithm === 'mulberry32' ? [hash[0]] : hash, algorithm);
}

/** A number from 0 up to 1 with 53 random bits: two 32-bit outputs. */
const float53 = (next32: () => number): number => ((next32() >>> 5) * 67108864 + (next32() >>> 6)) / 9007199254740992;

/** The fmix32 of murmur3 after adding the golden ratio: it spreads one output into a new word. */
function mix32(x: number): number {
  let z = (x + 0x9e3779b9) | 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

function checkAlgorithm(algorithm: unknown): asserts algorithm is SeededAlgorithm {
  if (!ALGORITHMS.includes(algorithm as SeededAlgorithm)) {
    throw new RangeError(`Unknown algorithm ${String(algorithm)}; use ${ALGORITHMS.map((a) => `'${a}'`).join(', ')}.`);
  }
}

/** Checks a state and gives a copy of its words. */
function checkedWords(state: SeededState, algorithm: SeededAlgorithm): number[] {
  if (typeof state !== 'object' || state === null) throw new TypeError('A state must be an object with an algorithm and words.');
  checkAlgorithm(state.algorithm);
  if (state.algorithm !== algorithm) throw new RangeError(`The state is for ${state.algorithm}, and this source is ${algorithm}.`);
  const { words } = state;
  if (!Array.isArray(words) || words.length !== SIZE[algorithm]) {
    throw new RangeError(`The state of ${algorithm} needs ${SIZE[algorithm]} words.`);
  }
  for (const word of words) {
    if (!Number.isInteger(word) || word < 0 || word > 0xffffffff) throw new RangeError(`A word of the state must be a whole number from 0 up to 4294967295; it was ${String(word)}.`);
  }
  if (algorithm === 'xoshiro128**' && words.every((w): boolean => w === 0)) throw new RangeError('The four words of xoshiro128** cannot all be zero.');
  return [...words];
}

/** A source with these words. The words are changed in place as it goes. */
function build(algorithm: SeededAlgorithm, words: number[]): SeededRandom {
  const step = STEPS[algorithm];
  const uint32 = (): number => step(words);
  return {
    algorithm,
    uint32,
    next: () => float53(uint32),
    getState: () => ({ algorithm, words: [...words] }),
    setState(state) {
      const next = checkedWords(state, algorithm);
      for (let i = 0; i < next.length; i++) words[i] = next[i];
    },
    // One output of the parent for each word, each one mixed; the parent moves on.
    fork: () => build(algorithm, fixZeros(words.map(() => mix32(step(words))), algorithm)),
  };
}

/**
 * A seeded source. `algorithm` is `'xoshiro128**'` when absent. The same seed gives the same numbers within a major version.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const source = random.seeded('campaign-1');
 * roll('3d6', { random: source }).total; // the same number every time the seed is 'campaign-1'
 * ```
 */
export function seeded(seed: number | string, algorithm: SeededAlgorithm = 'xoshiro128**'): SeededRandom {
  checkAlgorithm(algorithm);
  return build(algorithm, wordsOf(seed, algorithm));
}

/**
 * A seeded source that continues from a saved state (`getState()` of another one), so a game can stop and go on later.
 *
 * @example
 * ```ts
 * const source = random.seeded(42);
 * const saved = source.getState(); // plain JSON: save it anywhere
 * const again = random.fromState(saved); // gives the numbers `source` gives next
 * ```
 */
export function fromState(state: SeededState): SeededRandom {
  if (typeof state !== 'object' || state === null) throw new TypeError('A state must be an object with an algorithm and words.');
  checkAlgorithm(state.algorithm);
  return build(state.algorithm, checkedWords(state, state.algorithm));
}
