/**
 * How much one roll may do. The defaults are the limits of the reference engine; a program
 * may lower any of them, and raise most of them up to a ceiling. Parsers, the
 * evaluator and the functions all read them from here, so nothing keeps its
 * own copy of a number.
 */

/**
 * How much one roll may do.
 *
 * @category Configuration
 */
export interface Limits {
  /** Dice drawn in one roll, with explosions, rerolls and saved formulas. Default 10 000, at most 100 000. */
  dice: number;
  /** Results in one list. Default 100, at most 1 000. */
  results: number;
  /** Saved formulas used in one roll, and table cells that are formulas. Default 1 000, at most 3 000. */
  names: number;
  /** Saved formulas inside saved formulas. Default 10, and it can only be lowered. */
  nameDepth: number;
  /** The longest formula, in characters as written. Default 1 000, at most 10 000. */
  length: number;
  /** Expressions inside expressions, counting signs. Default 100, and it can only be lowered. */
  depth: number;
  /** The work of one roll: every part of a formula worked out, every saved formula or table cell, and every die count one step. Default 200 000, at most 1 000 000. */
  steps: number;
  /** The longest breakdown, and the longest text a table cell may give, in characters. Default 100 000, at most 1 000 000. */
  output: number;
  /** The nodes of the `trace` of a result. Past it, the rest of the tree is left out. Default 10 000, at most 100 000. Only the evaluator reads it. */
  traceNodes: number;
}

// Safeguard S1 (docs/safeguards.md): at most 10 000 dice in a roll by default.
// Safeguard S2 (docs/safeguards.md): at most 100 results in a list by default.
// Safeguard S3 (docs/safeguards.md): at most 1 000 uses of saved formulas in a roll by default.
// Safeguard S4 (docs/safeguards.md): saved formulas nest at most 10 deep.
// Safeguard S5 (docs/safeguards.md): a formula has at most 1 000 characters by default.
// Safeguard S6 (docs/safeguards.md): at most 100 levels of expressions.
/**
 * The limits of a roll when nothing changes them.
 *
 * @category Configuration
 */
export const DEFAULT_LIMITS: Readonly<Limits> = /* @__PURE__ */ Object.freeze({
  dice: 10_000,
  results: 100,
  names: 1_000,
  nameDepth: 10,
  length: 1_000,
  depth: 100,
  // Safeguard S19 (docs/safeguards.md): the work of one roll, counted in steps.
  steps: 200_000,
  output: 100_000,
  // Safeguard S28 (docs/safeguards.md): the trace of a result has at most 10 000 nodes by default.
  traceNodes: 10_000,
});

// Safeguard S17 (docs/safeguards.md): a limit goes up to a ceiling, 10 times the default, and 3 000 for `names`.
// Safeguard S18 (docs/safeguards.md): `depth` and `nameDepth` only go down: the ceiling is the default, because the stack of JavaScript overflows between 1 000 and 2 500 levels.
/**
 * The highest value of each limit.
 *
 * @category Configuration
 */
export const MAX_LIMITS: Readonly<Limits> = /* @__PURE__ */ Object.freeze({
  dice: 100_000,
  results: 1_000,
  names: 3_000,
  nameDepth: 10,
  length: 10_000,
  depth: 100,
  steps: 1_000_000,
  output: 1_000_000,
  traceNodes: 100_000,
});
