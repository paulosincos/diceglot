/** What a notation reads with, made from the settings of a roll, or from the options of a program (decisions D67 and D68). */
import { Builder } from './build.ts';
import { DEFAULT_SETTINGS, overlay } from './config/resolve.ts';
import type { DiceConfig } from './config/types.ts';
import { validateConfig } from './config/validate.ts';
import type { ReadContext } from './notation.ts';
import type { Settings } from './types.ts';

/** What a notation needs of these settings to read one text. */
export function contextOf({ limits, functions, modifiers }: Pick<Settings, 'limits' | 'functions' | 'modifiers'>): ReadContext & { readonly build: Builder } {
  return { build: new Builder(functions), limits, functions, modifiers };
}

/**
 * What `readContext` takes: the keys of the configuration that a notation reads with.
 *
 * @category Notations
 */
export type ReadOptions = Pick<DiceConfig, 'functions' | 'modifiers' | 'limits'>;

/**
 * What a notation reads with, for a program that calls its `read` and not an engine: a test of a notation, or a tool that
 * looks at the tree of a formula. An engine makes one for each formula, and checks the tree after.
 *
 * @example
 * ```ts
 * rpgdiceroller.read('2d6', readContext()).tree.type; // → 'dice'
 * ```
 * @category Notations
 */
export function readContext(options?: ReadOptions): ReadContext {
  if (options === undefined) return contextOf(DEFAULT_SETTINGS);
  validateConfig(options);
  return contextOf(overlay(DEFAULT_SETTINGS, options));
}
