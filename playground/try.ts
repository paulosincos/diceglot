/**
 * Rolls every example of the page, as the Worker does, with the engine that the page is built with. `build.mjs` runs it
 * before it takes the page as good: the engine can be one that is already out, and not the one of this folder (D114).
 */
import { basic, createEngine, DiceError, isName, obsidiandiceroller, random, rpgdiceroller } from 'diceglot';
import { avrae } from 'diceglot-avrae';
import { fvtt } from 'diceglot-fvtt';
import { isNarrative, narrative } from 'diceglot-narrative';
import { roll20 } from 'diceglot-roll20';
import { rollem } from 'diceglot-rollem';
import { answerWith } from './src/answer.ts';
import { EXAMPLES } from './src/examples.ts';
import { DEFAULT_STATE } from './src/state.ts';

const answer = answerWith({ createEngine, DiceError, isName, isNarrative, notations: { roll20, obsidiandiceroller, rpgdiceroller, basic, fvtt, avrae, rollem, narrative }, random });

/** The examples that do not roll, each with what the Worker answered. */
export const failed: readonly string[] = EXAMPLES.flatMap(({ label, formula, notation, names = '', tables = '' }) => {
  const response = answer({ kind: 'roll', state: { ...DEFAULT_STATE, dicerollerDefaults: {}, limits: {}, formula, notation, names, tables }, source: 42 });
  return response.kind === 'outcome' ? [] : [`${label} (${formula}): ${JSON.stringify(response)}`];
});
