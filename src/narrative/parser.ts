import { message } from '../messages.ts';
import type { Formula, Node, Rules, SymbolDice, SymbolId } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { Reader } from '../reader.ts';

/**
 * Parser of the narrative dice of Genesys and Star Wars, written as the Dice
 * Roller plugin writes them: `2g1y1p`, `3pro boo`. It builds the same tree as
 * the other notations, with the faces of each die and the pairs of symbols
 * that cancel out, so the evaluator needs to know nothing of the game.
 *
 *   narrative := die (' '? die)*
 *   die       := digits? (word | letter)
 *
 * A formula is narrative when all of it is dice, and it has two or more dice
 * or one die with a number (`1w`, `3pro`). See `isNarrative`.
 */

/** The rules of the Roll20 notation hold for these dice too. */
export const NARRATIVE_RULES: Rules = { highlight: 'any', averageCounts: false, finite: true, countsNames: true, constantNames: false };

type Kind = 'boost' | 'setback' | 'ability' | 'difficulty' | 'proficiency' | 'challenge' | 'force';

const S: SymbolId = 'success';
const F: SymbolId = 'failure';
const V: SymbolId = 'advantage';
const A: SymbolId = 'threat';
const T: SymbolId = 'triumph';
const D: SymbolId = 'despair';
const L: SymbolId = 'light';
const E: SymbolId = 'dark';

/** The faces of each die, from the first to the last. */
const FACES: Readonly<Record<Kind, readonly (readonly SymbolId[])[]>> = {
  boost: [[], [], [V, V], [V], [S, V], [S]],
  setback: [[], [], [F], [F], [A], [A]],
  ability: [[], [S], [S], [S, S], [V], [V], [S, V], [V, V]],
  difficulty: [[], [F], [F, F], [A], [A], [A], [A, A], [F, A]],
  proficiency: [[], [S], [S], [S, S], [S, S], [V], [S, V], [S, V], [S, V], [V, V], [V, V], [T]],
  challenge: [[], [F], [F], [F, F], [F, F], [A], [A], [F, A], [F, A], [A, A], [A, A], [D]],
  force: [[E], [E], [E], [E], [E], [E], [E, E], [L], [L], [L, L], [L, L], [L, L]],
};

/** The words that write a die, the longest first. Only in lower case. */
const WORDS: readonly (readonly [string, Kind])[] = [
  ['diff', 'difficulty'],
  ['pro', 'proficiency'],
  ['boo', 'boost'],
  ['blk', 'setback'],
  ['sb', 'setback'],
];

/** The letters that write a die, in either case. `p` is told apart by the formula (see `letterKind`) and `d` is only a die after another one. */
const LETTERS: Readonly<Record<string, Kind>> = {
  g: 'ability',
  a: 'ability',
  y: 'proficiency',
  r: 'challenge',
  c: 'challenge',
  b: 'boost',
  s: 'setback',
  k: 'setback',
  w: 'force',
  f: 'force',
};

const letter = '[GgAaYyPpRrCcBbKkWwFfS]|s(?!b(?!lk|oo))';
const word = 'pro|diff|boo|blk|sb';
/**
 * The whole formula is narrative dice. `sb` is one die, so a lower case `s` that
 * comes before a `b` is not a die of its own (`Sb` is two): this keeps the match from
 * trying both readings of every `sb` when it fails. The one case where `sb` cannot
 * be the word is `sblk` and `sboo`, which are `s` and then `blk` or `boo`.
 */
const NARRATIVE = new RegExp(`^(?:\\d*(?:${word}|${letter})(?: ?\\d*(?:${word}|${letter}|[Dd]))+|\\d+(?:${word}|${letter}))$`);

/**
 * Is `formula`, as it is, narrative dice? It cannot start with the letter `d`,
 * so `1dS`, `4dF` and `3d` stay ordinary dice. A name that is the same word
 * (`cab`) is for the program to tell apart: a name wins over the dice.
 */
export function isNarrative(formula: string): boolean {
  return NARRATIVE.test(formula);
}

/** Which die a `p` is: a proficiency die when the formula has an `a`, a `c` or a `d`, and a difficulty die otherwise. */
function letterKind(c: string, formula: string): Kind | null {
  const lower = c.toLowerCase();
  if (lower === 'p') return /[acd]/i.test(formula) ? 'proficiency' : 'difficulty';
  if (lower === 'd') return 'difficulty';
  return LETTERS[lower] ?? null;
}

/** Parses `formula`, throwing a `DiceError` with a short readable reason. */
export function parseNarrative(formula: string): Formula {
  const r = new Reader(formula);
  if (r.done) throw new DiceError(message('empty'));
  const dice: SymbolDice[] = [];
  let numbered = false;
  while (!r.done) {
    // Between two dice there may be one space.
    if (dice.length > 0 && r.peek() === ' ') r.i++;
    const start = r.i;
    const digits = r.readDigits();
    const count = digits === '' ? 1 : r.numberValue(digits);
    numbered = numbered || digits !== '';
    let kind: Kind | null = null;
    for (const [text, wordKind] of WORDS) {
      // `sblk` is an `s` and then `blk`: after `sb`, an `l` or an `o` cannot start a die.
      if (r.startsWith(text) && !(text === 'sb' && (r.startsWith('lk', r.i + 2) || r.startsWith('oo', r.i + 2)))) {
        kind = wordKind;
        r.i += text.length;
        break;
      }
    }
    // The first die cannot be written with `d`: `3d` is a die with faces.
    const c = r.peek();
    if (kind === null && c !== undefined && !(dice.length === 0 && c.toLowerCase() === 'd')) {
      kind = letterKind(c, formula);
      if (kind !== null) r.i++;
    }
    if (kind === null) throw new DiceError(r.done ? message('endsEarly') : message('unexpected', { char: r.s[r.i], pos: r.i + 1 }));
    dice.push({ start, end: r.i, count, faces: FACES[kind] });
  }
  // A single die needs its number, as in `1w`: `w` alone is a name.
  if (dice.length === 1 && !numbered) throw new DiceError(message('unexpected', { char: formula[0], pos: 1 }));
  const node: Node = {
    type: 'symbols',
    start: 0,
    end: formula.length,
    dice,
    cancels: [
      [S, F],
      [V, A],
    ],
    counts: [
      [T, S],
      [D, F],
    ],
    highlight: { max: T, min: D },
    order: [S, F, V, A, T, D, L, E],
  };
  return { node, end: formula.length, rules: NARRATIVE_RULES };
}
