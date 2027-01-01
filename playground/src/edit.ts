// The editing of a roll, decided without a page, so Node can test it: the rows of the screen, what they are as a list of
// parts, what each die says, and the change as the Code panel writes it (see docs/guides/editing-a-roll.md).
//
// Safeguard S40 (docs/safeguards.md): the screen edits at most 100 parts, and shows at most 100 dice of them.
import type { PartDie, PartPreview, PreviewDie, Redistribute, RollPart } from 'diceglot';
import { MAX_ROWS } from './layers.ts';
import type { Source } from './state.ts';

/** The most parts that the screen edits (S40). */
export const MAX_PARTS = 100;

/** One line of the screen. */
export interface Row {
  op: '+' | '-';
  text: string;
  /** The part as `edit` gave it, or null for one that the person added. */
  part: RollPart | null;
  /** The place of the part in the list that `edit` gave, or null for one that the person added. */
  at: number | null;
  /** Taken out by the person: it does not count, but its text stays, to put it back. */
  removed: boolean;
  /** The places, in `part.dice`, of the dice that the person took out. */
  out: ReadonlySet<number>;
}

/** The lines of a roll that was not changed yet. */
export function rowsOf(parts: readonly RollPart[]): Row[] {
  return parts.map((part, at) => ({ op: part.op ?? '+', text: part.text, part, at, removed: false, out: new Set() }));
}

/** A line for one more part. It can go anywhere in the list. */
export function newRow(): Row {
  return { op: '+', text: '', part: null, at: null, removed: false, out: new Set() };
}

/** The list of parts for the package. A line that was taken out has an empty text, so its dice can go to other parts. */
export function partsOf(rows: readonly Row[]): RollPart[] {
  return rows.map(({ op, text, part, removed, out }) => ({
    ...part,
    op,
    text: removed ? '' : text,
    ...(part?.dice ? { dice: part.dice.map((die, i) => (out.has(i) ? { ...die, out: true } : die)) } : {}),
  }));
}

/** The lines with the one at `index` in another place, one up (`-1`) or one down (`1`). At the end of the list nothing moves. */
export function moveRow(rows: readonly Row[], index: number, by: -1 | 1): Row[] {
  const next = [...rows];
  const to = index + by;
  if (to >= 0 && to < next.length) [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Did the person change anything? With no change, every way to give the dice gives the same roll again. */
export function isChanged(rows: readonly Row[]): boolean {
  const order = rows.flatMap((row) => (row.at === null ? [] : [row.at]));
  if (order.some((at, i) => at !== i)) return true;
  return rows.some(({ op, text, part, removed, out }) =>
    part === null ? text.trim() !== '' : removed || out.size > 0 || text.trim() !== part.text || op !== (part.op ?? '+'),
  );
}

// ---------------------------------------------------------------------------------------------------------
// The dice

/** Where a die of the preview is in the first roll: the line and the place in it. Null for a new die. */
export type DiePlace = { row: number; index: number } | null;

const keyOf = ({ die, rolls, thrownIds }: PartDie | PreviewDie): string => JSON.stringify([die, rolls, thrownIds]);

/**
 * Finds each die of the preview in the first roll, so a click knows which one it takes out. A narrative die has no
 * number, so two dice of a kind with the same face take turns: the ones that are out go with the discarded. It looks at each die
 * once: this runs on the page, where the time limit of the Worker does not hold, and a roll can have 10 000 dice.
 */
export function placesOf(rows: readonly Row[], preview: readonly PartPreview[]): DiePlace[][] {
  /** The places of the dice that are alike, by line, in order, and how many of them were given. */
  const alike = rows.map(({ part, out }) => {
    const places = new Map<string, { list: number[]; given: number }>();
    (part?.dice ?? []).forEach((own, i) => {
      const key = `${out.has(i)} ${keyOf(own)}`;
      const known = places.get(key);
      if (known) known.list.push(i);
      else places.set(key, { list: [i], given: 0 });
    });
    return places;
  });
  const find = (die: PreviewDie, wantOut: boolean): DiePlace => {
    if (die.from === null) return null;
    const known = alike[die.from]?.get(`${wantOut} ${keyOf(die)}`);
    if (!known || known.given === known.list.length) return null;
    return { row: die.from, index: known.list[known.given++] };
  };
  return preview.map(({ dice }) => dice.map((die) => (die.state === 'discarded' ? (find(die, true) ?? find(die, false)) : find(die, false))));
}

/** The dice of each line that the screen shows: the first `MAX_ROWS` of all of them (S40). */
export function limitDice(preview: readonly PartPreview[], max: number = MAX_ROWS): { shown: number[]; hidden: number } {
  let left = max;
  let hidden = 0;
  const shown = preview.map(({ dice }) => {
    const count = Math.min(left, dice.length);
    left -= count;
    hidden += dice.length - count;
    return count;
  });
  return { shown, hidden };
}

/** What a die shows: its last face and its explosions, the symbols of a narrative die, or `?` when it was not rolled. */
export function faceOf(die: PreviewDie): string {
  if (die.state === 'new') return '?';
  if (die.symbols) return die.symbols.length === 0 ? 'blank' : die.symbols.join(' + ');
  const faces = [die.rolls, ...die.explosions.map((made) => made.rolls)].map((rolls) => String(rolls[rolls.length - 1]));
  return faces.join('! ');
}

/** What happens to a die, in words. `row` is the line that shows it, from 0. */
export function fateOf(die: PreviewDie, row: number, isOut: boolean): string {
  switch (die.state) {
    case 'kept':
      return 'stays';
    case 'moved':
      return die.from === null || die.from === row ? 'takes another place in this part' : `comes from part ${die.from + 1}`;
    case 'new':
      return 'will be rolled';
    case 'discarded':
      return isOut ? 'taken out' : 'is discarded';
  }
}

/** Why a die that fell cannot be taken out, or an empty text: it has no place of its own in the first roll when it was an explosion of another die. */
export function whyFixed(die: PreviewDie, place: DiePlace): string {
  return place === null && die.from !== null && die.state !== 'discarded' ? 'It is an explosion of another die, and leaves only with that one.' : '';
}

const count = (amount: number, one: string, many: string): string => `${amount} ${amount === 1 ? one : many}`;

/** What the whole list will do, in one line, and the words of the button. */
export function summaryOf(preview: readonly PartPreview[]): { text: string; action: string } {
  let made = 0;
  let moved = 0;
  let discarded = 0;
  for (const { dice } of preview) {
    for (const { state } of dice) {
      if (state === 'new') made++;
      else if (state === 'moved') moved++;
      else if (state === 'discarded') discarded++;
    }
  }
  const unknown = preview.some((part) => part.unknown);
  const said = [made > 0 ? `${count(made, 'die', 'dice')} will be rolled` : unknown ? '' : 'No die will be rolled'];
  if (moved > 0) said.push(`${count(moved, 'die moves', 'dice move')}`);
  if (discarded > 0) said.push(`${count(discarded, 'die is', 'dice are')} discarded`);
  const known = said.filter((text) => text !== '').join(', ');
  const text = [known === '' ? '' : `${known}.`, unknown ? 'Some dice are only known when it is rolled.' : ''].filter((part) => part !== '').join(' ');
  return { text, action: unknown ? 'Roll what is missing' : made === 0 ? 'Apply' : `Roll ${count(made, 'die', 'dice')}` };
}

// ---------------------------------------------------------------------------------------------------------
// The change, for the Code panel

/** One edit of a roll: enough to write it as code, with no dice in it. */
export interface EditStep {
  /** The dice that were taken out: the part and the place in it. */
  out: [part: number, die: number][];
  /** Each part of the new list: which one it was, and only what is new in it. */
  list: { from: number | null; op?: '+' | '-'; text?: string }[];
  redistribute: Redistribute;
  source: Source;
}

/** The edit that the lines of the screen make. An added line with no text is left out. */
export function stepOf(rows: readonly Row[], redistribute: Redistribute, source: Source): EditStep {
  const step: EditStep = { out: [], list: [], redistribute, source };
  for (const { op, text, part, at, removed, out } of rows) {
    if (part === null || at === null) {
      if (!removed && text.trim() !== '') step.list.push({ from: null, ...(op === '-' ? { op } : {}), text });
      continue;
    }
    for (const die of [...out].sort((a, b) => a - b)) step.out.push([at, die]);
    const now = removed ? '' : text;
    step.list.push({ from: at, ...(op !== (part.op ?? '+') ? { op } : {}), ...(now !== part.text ? { text: now } : {}) });
  }
  return step;
}
