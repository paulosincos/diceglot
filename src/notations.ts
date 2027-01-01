/**
 * The notations of an engine: which ones it has, and which one reads a formula. The package has no notation of its own
 * accord: a program imports the ones it wants and gives them to `DiceConfig.notation` (decision D68).
 */
import type { Notation, NotationChoice } from './notation.ts';

/** The notations a layer leaves in the engine. */
export interface Notations {
  /** In the order that `'auto'` and the suggestions use; the default first. */
  readonly notations: readonly Notation[];
  /** The name of the one that reads, or `'auto'`. Empty when there is none. */
  readonly notation: string;
}

/** What says that there is no notation with this name, or no notation at all, and what to do. */
export function missingNotation(name: string, notations: readonly Notation[]): string {
  if (notations.length === 0) return 'There is no notation to read the formula. Import one and give it to `notation`, as in createEngine({ notation: rpgdiceroller }), or in configure for the functions that are not of an engine.';
  return `There is no notation with the name ${JSON.stringify(name)} here; there is ${notations.map((one) => JSON.stringify(one.name)).join(', ')}. Import it and add it to \`notation\`.`;
}

/** The notation with this name, or undefined. */
export function findNotation(name: string, notations: readonly Notation[]): Notation | undefined {
  return notations.find((one) => one.name === name);
}

/** The notation with this name. A name that is not there is a mistake of the program: a `TypeError`. */
export function notationNamed(name: string, notations: readonly Notation[]): Notation {
  const found = findNotation(name, notations);
  if (!found) throw new TypeError(missingNotation(name, notations));
  return found;
}

/** The name of the notation `'auto'` picks for `formula`: the first that knows it by its look, or the first of all. */
export function detect(formula: string, notations: readonly Notation[]): string {
  if (notations.length === 0) throw new TypeError(missingNotation('auto', notations));
  return (notations.find((one) => one.detects?.(formula)) ?? notations[0]).name;
}

/** What a layer says, over what is below it. A name chooses one of the notations; an object, or a list, puts them before the others, in the place of the ones with the same name. */
export function chooseNotation(below: Notations, given: NotationChoice): Notations {
  if (given === 'auto') return { notations: below.notations, notation: 'auto' };
  if (typeof given === 'string') {
    const chosen = findNotation(given, below.notations);
    if (!chosen) throw new RangeError(missingNotation(given, below.notations));
    // The default is always the first one.
    return { notations: chosen === below.notations[0] ? below.notations : [chosen, ...below.notations.filter((one) => one !== chosen)], notation: given };
  }
  const list = 'read' in given ? [given] : given.filter((one): one is Notation => one !== 'auto');
  const notations = [...list, ...below.notations.filter((one) => !findNotation(one.name, list))];
  return { notations, notation: 'read' in given || given[0] !== 'auto' ? list[0].name : 'auto' };
}

/** The same, as a config keeps it: a value that gives these notations again. */
export function asChoice({ notations, notation }: Notations): NotationChoice {
  // A list with no notation is a mistake in a config, and the word alone is not: the notations may come in a layer above.
  if (notation === 'auto') return notations.length === 0 ? 'auto' : Object.freeze(['auto' as const, ...notations]);
  return notations.length === 1 ? notations[0] : Object.freeze([...notations]);
}
