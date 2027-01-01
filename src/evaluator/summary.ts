/**
 * The shortcuts of a result that come from its value: `total`, `totals`,
 * the `comment` and the line of `text`. They only read what the roll already
 * gave; nothing here rolls or draws.
 */
import { formatNumber } from '../format.ts';
import type { ItemValue, ResultValue } from '../types.ts';
import { shownName } from './symbols.ts';
import type { Run } from './types.ts';

/** The number of the result, when it is one number. */
export function totalOf(value: ResultValue): number | null {
  return value.kind === 'number' ? value.value : null;
}

/** The numbers of the result: the number itself, every item of a list of numbers, and nothing else. */
export function totalsOf(value: ResultValue): number[] {
  if (value.kind === 'number') return [value.value];
  if (value.kind !== 'list') return [];
  const numbers: number[] = [];
  for (const item of value.items) {
    if (item.value.kind !== 'number') return [];
    numbers.push(item.value.value);
  }
  return numbers;
}

/** The text after the formula, trimmed and without the `mark` that starts it (`Rules.comment`); null when the notation has no comments, or nothing is left. */
export function commentOf(text: string, end: number, mark: RegExp | undefined): string | null {
  if (!mark) return null;
  const comment = text.slice(end).replace(mark, '').trim();
  return comment === '' ? null : comment;
}

function itemText(run: Run, value: ItemValue): string {
  switch (value.kind) {
    case 'number':
      return formatNumber(value.value);
    case 'text':
      return value.text;
    default:
      return value.items.map((item) => `${item.count} ${shownName(run, item.symbol)}`).join(', ');
  }
}

/**
 * The value as shown people: a number, a text, `2 Success, 1 Advantage`, or the items of a list, each as `label: value`.
 * In a list with symbols, a `;` is between the results, because a `,` is between the symbols of one, and a `-` is a result
 * with no symbols left.
 */
export function valueText(run: Run, value: ResultValue): string {
  if (value.kind !== 'list') return itemText(run, value);
  const symbols = value.items.some((item) => item.value.kind === 'tally');
  return value.items.map((item) => (item.label !== undefined ? `${item.label}: ` : '') + (symbols ? itemText(run, item.value) || '-' : itemText(run, item.value))).join(symbols ? '; ' : ', ');
}

/**
 * The line of text of a result: `formula = detail = value`, joined by ` = `, and the comment at the end in
 * parentheses. The detail goes away when it is the same as the formula, and a part that is empty goes away too.
 * `formula` is the text up to where the formula ends, `detail` its breakdown up to the same place.
 */
export function lineOf(formula: string, detail: string, value: string, comment: string | null): string {
  const parts = [formula];
  if (detail !== '' && detail !== formula) parts.push(detail);
  if (value !== '') parts.push(value);
  return parts.join(' = ') + (comment === null ? '' : ` (${comment})`);
}
