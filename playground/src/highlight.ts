// The words of the highlight, decided without a page, so Node can test them. The highlight is about the dice and
// says nothing of the total: a 6 in `4d6kh3+5` gives `max` to a total of 13. So the words name the dice, and never
// say "max" or "min". Each notation has its own rule (see "Highlight" in docs/notations/index.md).
import type { Highlight, Outcome } from 'diceglot';
import type { NotationName } from './notations.ts';

type Side = 'max' | 'min';

/** The words of a notation: the badge for each highlight, and what each side means. */
interface Words {
  badge: Record<Side | 'mixed', string>;
  help: Record<Side, string>;
  end: string;
}

/** Where one critical die is enough, and `cs` and `cf` say which one is critical. */
const ONE_DIE: Words = {
  badge: { max: 'die: critical success', min: 'die: critical failure', mixed: 'dice: critical success and failure' },
  help: {
    max: 'Critical success: at least one kept die shows its highest face or meets its cs target.',
    min: 'Critical failure: at least one kept die shows its lowest face or meets its cf target.',
  },
  end: 'This is about the dice, not the total.',
};

/** Where no target makes a die critical: only its faces do. */
const FACES: Words = {
  ...ONE_DIE,
  help: {
    max: 'Critical success: at least one kept die shows its highest face.',
    min: 'Critical failure: at least one kept die shows its lowest face.',
  },
};

const WORDS: Record<NotationName, Words> = {
  roll20: ONE_DIE,
  rpgdiceroller: ONE_DIE,
  basic: FACES,
  // Its `cs` and `cf` only count the dice.
  fvtt: FACES,
  avrae: FACES,
  // Its `c` is the only target of a critical die, and it is of the high side.
  rollem: {
    ...FACES,
    help: { ...FACES.help, max: 'Critical success: at least one kept die shows its highest face or meets its c target.' },
  },
  // Here one critical die is not enough, so there is no `mixed`.
  obsidiandiceroller: {
    badge: { max: 'all dice: critical success', min: 'all dice: critical failure', mixed: 'dice: critical success and failure' },
    help: {
      max: 'Critical success: every die that counts shows its highest face.',
      min: 'Critical failure: every die that counts shows its lowest face.',
    },
    end: 'This is about the dice, not the total.',
  },
  narrative: {
    badge: { max: 'die: triumph', min: 'die: despair', mixed: 'dice: triumph and despair' },
    help: {
      max: 'Triumph: at least one die rolled a triumph.',
      min: 'Despair: at least one die rolled a despair.',
    },
    end: 'This is about the dice, before the symbols cancel.',
  },
};

type Notes = Outcome['notes'];

/**
 * Is a `mixed` of this roll a messy critical of `hunger`? The function gives it for a 10 on a Hunger die, with no die on
 * its lowest face. With a failure in the same roll, it can also be the two together.
 */
function isMessy(notes: Notes): boolean {
  const has = (code: string): boolean => notes.some((note) => note.code === code);
  return has('messyCritical') && !has('bestialFailure') && !has('criticalFailure');
}

/** The word that says what a color says, because color alone is not enough (WCAG 1.4.1). */
export function highlightWord(highlight: Highlight, notation: string, notes: Notes): string | null {
  if (highlight === null) return null;
  return highlight === 'mixed' && isMessy(notes) ? 'dice: messy critical' : WORDS[notation as NotationName].badge[highlight];
}

/** What the badges on the screen mean, in one text for all of them, or null when there is no badge. */
export function highlightHelp({ value, highlight, notation, notes }: Pick<Outcome, 'value' | 'highlight' | 'notation' | 'notes'>): string | null {
  // The page shows the badge of each item of a list, and not the one of the whole list.
  const shown = value.kind === 'list' ? value.items.map((item) => item.highlight) : [highlight];
  const { help, end } = WORDS[notation as NotationName];
  const messy = shown.includes('mixed') && isMessy(notes);
  const sides = (['max', 'min'] as const).filter((side) => shown.includes(side) || (shown.includes('mixed') && !(messy && side === 'min')));
  if (sides.length === 0) return null;
  return [...sides.map((side) => help[side]), ...(messy ? ['Messy critical: one of the 10 is on a Hunger die.'] : []), end].join(' ');
}
