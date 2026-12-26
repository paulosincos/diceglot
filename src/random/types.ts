/**
 * The types of the seeded and recording sources. `RandomSource` and
 * `RandomInput` live in `../types.ts`, because the evaluator needs them.
 */
import type { RandomSource } from '../types.ts';

/**
 * The algorithms of the seeded sources.
 *
 * @category Random
 */
export type SeededAlgorithm = 'xoshiro128**' | 'sfc32' | 'mulberry32';

/**
 * The state of a seeded source, as plain JSON. `words` are unsigned 32-bit integers: 4 for xoshiro128** and sfc32 (a, b, c, counter), 1 for mulberry32.
 *
 * @category Random
 */
export interface SeededState {
  /** The algorithm that the words belong to. */
  algorithm: SeededAlgorithm;
  /** The words of the state. */
  words: number[];
}

/**
 * A random source with a seed. The same seed gives the same numbers within a major version.
 *
 * @category Random
 */
export interface SeededRandom extends RandomSource {
  /** The algorithm of this source. */
  readonly algorithm: SeededAlgorithm;
  /** One raw output: a whole number from 0 up to 2^32 - 1. */
  uint32(): number;
  /** A copy of the state; changing it changes nothing here. */
  getState(): SeededState;
  /** Continues from a saved state. The algorithm must be the same; the words must be whole numbers from 0 up to 2^32 - 1. */
  setState(state: SeededState): void;
  /** A new, independent source of the same algorithm. This one moves on as it makes it. */
  fork(): SeededRandom;
}

/**
 * A source that remembers every number it gave.
 *
 * @category Random
 */
export interface RecordingRandom extends RandomSource {
  /** Every number given so far, in order. It grows as the source is used. */
  readonly draws: readonly number[];
  /** Gives the numbers recorded so far and forgets them, so a recorder used for many rolls does not grow forever. */
  takeDraws(): number[];
}
