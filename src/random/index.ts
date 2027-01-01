/**
 * The namespace `random`: ready-made sources for `DiceConfig.random`.
 * `src/index.ts` exports this file as `random`. It must not re-export types:
 * they would end up inside the namespace, and they leave from `types.ts`.
 */
import { checkSource } from '../types.ts';
import type { RandomInput, RandomSource } from '../types.ts';
import { fromState, seeded } from './seeded.ts';
import type { RecordingRandom } from './types.ts';

export { fromState, seeded };

/** How many 32-bit words one refill of the Web Crypto buffer gets: 64 numbers. */
const BUFFER_WORDS = 128;

type CryptoLike = { getRandomValues?(array: Uint32Array): Uint32Array };

/**
 * A source that calls `Math.random` for every number. It reads `Math.random` at that moment, so a test may replace it.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * roll('2d6', { random: random.math() }).total; // the same as with no `random`
 * ```
 */
export function math(): RandomSource {
  return { next: () => Math.random() };
}

/**
 * A source made of Web Crypto (`crypto.getRandomValues`). It throws an `Error` at once when the
 * environment has no Web Crypto, not later in a roll.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * roll('4d6kh3', { random: random.crypto() }).total; // numbers that nobody can predict
 * ```
 */
export function crypto(): RandomSource {
  const web = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!web || typeof web.getRandomValues !== 'function') {
    throw new Error('This environment has no Web Crypto (globalThis.crypto.getRandomValues), so random.crypto() cannot be used.');
  }
  const buffer = new Uint32Array(BUFFER_WORDS);
  let used = BUFFER_WORDS;
  const word = (): number => {
    if (used >= BUFFER_WORDS) {
      web.getRandomValues?.(buffer);
      used = 0;
    }
    return buffer[used++];
  };
  // The same calculation as the seeded sources: two words, 53 bits.
  return { next: () => ((word() >>> 5) * 67108864 + (word() >>> 6)) / 9007199254740992 };
}

/**
 * A source that gives `values` in order, for tests. Each value must be a number from 0 up to, but not
 * including, 1; the first one that is not throws a `RangeError` at once. When the values end, it goes on
 * with `options.then`, or throws an `Error`.
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * // 0.5 is the middle of a die: a d6 shows 4.
 * roll('1d6', { random: random.sequence([0.5]) }).total; // → 4
 * // The same roll again, from the numbers a roll used.
 * const first = roll('3d6');
 * roll('3d6', { random: random.sequence(first.draws) }).total === first.total; // → true
 * ```
 */
export function sequence(values: readonly number[], options: { then?: RandomInput } = {}): RandomSource {
  // Safeguard S51 (docs/safeguards.md): the values are checked when the sequence is made, not when a roll reaches a bad one.
  const copy = [...values];
  copy.forEach((value, index) => {
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value >= 1) {
      throw new RangeError(`The value at index ${index} of the sequence must be a number from 0 up to, but not including, 1; it was ${String(value)}.`);
    }
  });
  const { then } = options;
  checkSource(then, 'then');
  let at = 0;
  return {
    next() {
      if (at < copy.length) return copy[at++];
      if (then === undefined || then === null) throw new Error(`The sequence ran out after ${copy.length} numbers.`);
      return typeof then === 'function' ? then() : then.next();
    },
  };
}

/**
 * A source that gives what `source` gives (`random.math()` when absent) and remembers it. It does not check
 * the numbers: the roll does. Use one recorder for each roll, or call `takeDraws()` between rolls: a recorder
 * used for many large rolls keeps everything (1000 rolls of 100 000 dice take about 800 MB).
 *
 * @example
 * ```ts
 * configure({ notation: rpgdiceroller });
 * const recorder = random.record(random.seeded(7));
 * roll('2d6', { random: recorder });
 * recorder.draws; // the numbers it gave, in order
 * recorder.takeDraws(); // the same numbers, and the recorder starts again
 * ```
 */
export function record(source: RandomInput = math()): RecordingRandom {
  checkSource(source, 'The source to record');
  const draws: number[] = [];
  return {
    get draws() {
      return draws;
    },
    next() {
      const value = typeof source === 'function' ? source() : source.next();
      draws.push(value);
      return value;
    },
    takeDraws: () => draws.splice(0, draws.length),
  };
}
