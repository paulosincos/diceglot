/**
 * The two highlight rules. `any`, as in Roll20: one critical die is enough.
 * `all`, as in Dice Roller: every die of the formula must be at its largest
 * face, or at its smallest. Only the kept dice that make up a result count
 * (see "Destaque" in the syntax).
 */
import type { Node } from '../ast.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { Highlight } from '../types.ts';
import type { Evaluated } from './types.ts';

/** What the rule reads from a die besides the contract: the evaluator's own dice carry it. */
interface Critical {
  readonly good: boolean;
  readonly bad: boolean;
}

/** A condition on the value of a die, such as the target of `cs` or `cf`. */
export type ValueTest = (value: number) => boolean;

/**
 * Is the final value of a die a critical success (`good`) or a failure (`bad`)?
 * `cs` replaces the default success and `cf` the default failure; the default,
 * when `faces` is true, is the largest or the smallest face.
 */
export function criticalOf(
  die: Pick<RolledDie, 'value' | 'min' | 'max'>,
  faces: boolean,
  cs: readonly ValueTest[],
  cf: readonly ValueTest[],
): Critical {
  const good = cs.length > 0 ? cs.some((test) => test(die.value)) : faces && die.value === die.max;
  const bad = cf.length > 0 ? cf.some((test) => test(die.value)) : faces && die.value === die.min;
  return { good, bad };
}

/**
 * The dice that color a result. An inline roll `[[...]]` is worth a finished number, so its dice do not color
 * the formula around it: `[[1d1]]+1d20` is colored by the d20 alone. The Roll20 reference does not say what Roll20 does
 * here, so this is a choice, and this function is the one place to change it. A formula that is nothing but an
 * inline roll has no outside, so it is colored by the dice inside.
 */
export function coloringDice(root: Node, evaluated: Evaluated, item: RolledItem): readonly RolledDie[] {
  return root.type === 'inline' && evaluated.inside ? evaluated.inside : item.dice;
}

/** Only successes give `max`, only failures give `min`, and both give `mixed`. */
export function highlightFor(good: boolean, bad: boolean): Highlight {
  if (good && bad) return 'mixed';
  if (good) return 'max';
  return bad ? 'min' : null;
}

/** The highlight a result gets from its dice (the rule `any`). */
export function highlightOf(dice: readonly RolledDie[]): Highlight {
  let good = false;
  let bad = false;
  for (const die of dice as readonly (RolledDie & Partial<Critical>)[]) {
    if (!die.kept) continue;
    if (die.good) good = true;
    if (die.bad) bad = true;
  }
  return highlightFor(good, bad);
}

/** The dice of one term written in the formula, and whether the rule `all` looks at them. */
export interface Term {
  dice: readonly RolledDie[];
  plain: boolean;
}

/**
 * The rule `all`: `max` when every kept die of the plain terms shows its largest
 * face, `min` for the smallest. A die with a single face is both, and so neither.
 */
export function highlightAll(terms: readonly Term[], average: boolean): Highlight {
  const plain = terms.filter((term) => term.plain && term.dice.some((die) => die.kept));
  const every = (pick: 'max' | 'min'): boolean => !average && plain.length > 0 && plain.every((term) => term.dice.every((die) => !die.kept || die.value === die[pick]));
  const high = every('max');
  const low = every('min');
  return high && !low ? 'max' : low && !high ? 'min' : null;
}

/** Two highlights set by functions, added in one operation: `min` and `max` together are `mixed`. */
export function joinHighlights(a: Highlight, b: Highlight): Highlight {
  return highlightFor(a === 'max' || a === 'mixed' || b === 'max' || b === 'mixed', a === 'min' || a === 'mixed' || b === 'min' || b === 'mixed');
}

/** A list has a highlight only when all of its items have the same one. */
export function commonHighlight(highlights: readonly Highlight[]): Highlight {
  const first = highlights[0] ?? null;
  return highlights.every((h) => h === first) ? first : null;
}
