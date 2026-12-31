// The notations of the playground: their names, where each one comes from, and what the engine of a roll takes.
import type { DiceRollerNotation, Notation } from 'diceglot';
import type { State } from './state.ts';

export type NotationName = 'roll20' | 'obsidiandiceroller' | 'rpgdiceroller' | 'basic' | 'fvtt' | 'avrae' | 'rollem' | 'narrative';

/** The package each one is imported from: five are of packages outside this repository. With Auto, the first reads what no other knows by its look. */
export const PACKAGES: Readonly<Record<NotationName, string>> = {
  roll20: 'diceglot-roll20',
  obsidiandiceroller: 'diceglot',
  rpgdiceroller: 'diceglot',
  basic: 'diceglot',
  fvtt: 'diceglot-fvtt',
  avrae: 'diceglot-avrae',
  rollem: 'diceglot-rollem',
  narrative: 'diceglot-narrative',
};

export const NAMES = Object.keys(PACKAGES) as readonly NotationName[];

/** The ones that read with Auto: the first of all, and the ones that know a formula by its look (`detects`). */
export const READ_BY_AUTO: readonly NotationName[] = ['roll20', 'narrative'];

/** The notations themselves. The files of the playground do not import them, so Node can test them without `dist/`. */
export type Notations = Readonly<Record<NotationName, Notation>> & { readonly obsidiandiceroller: DiceRollerNotation };

/** Every notation, for an engine: the one of the screen first, and Dice Roller with the defaults of the screen. */
export function notationsFor({ notation, dicerollerDefaults }: Pick<State, 'notation' | 'dicerollerDefaults'>, all: Notations): readonly (Notation | 'auto')[] {
  const one = (name: NotationName): Notation => (name === 'obsidiandiceroller' ? all[name].with(dicerollerDefaults) : all[name]);
  if (notation === 'auto') return ['auto', ...NAMES.map(one)];
  return [one(notation), ...NAMES.filter((name) => name !== notation).map(one)];
}
