/**
 * What a result looks like from the items the evaluator works with: the one
 * conversion the end of a roll and the nodes of the trace share, so a node
 * shows its value the way the result does.
 */
import { message } from '../messages.ts';
import { DiceError } from '../errors.ts';
import type { RolledItem } from '../functions/types.ts';
import type { ItemValue, ResultItem, ResultValue } from '../types.ts';
import { highlightOf } from './highlight.ts';
import { numberValue } from './values.ts';

/** A finite number, and never -0; a copy, so a result and a node of the trace never share an object. */
export function cleanValue(value: ItemValue): ItemValue {
  switch (value.kind) {
    case 'number':
      if (!Number.isFinite(value.value)) throw new DiceError(message('notFinite'));
      return numberValue(value.value === 0 ? 0 : value.value);
    case 'text':
      return { kind: 'text', text: value.text };
    default:
      return { kind: 'tally', items: value.items.map((entry) => ({ symbol: entry.symbol, count: entry.count })) };
  }
}

/** The results of a list, each with its highlight: the one a function set, or the one the dice give. */
export function resultItems(items: readonly RolledItem[]): ResultItem[] {
  return items.map((item) => {
    const result: ResultItem = {
      value: cleanValue(item.value),
      highlight: item.highlight !== undefined ? item.highlight : highlightOf(item.dice),
    };
    if (item.label !== undefined) result.label = item.label;
    return result;
  });
}

/** The value of a result: the value of the only item, or a list. */
export function valueOfItems(items: readonly ResultItem[]): ResultValue {
  return items.length === 1 ? items[0].value : { kind: 'list', items: items as ResultItem[] };
}

/** What a node of the trace gave. A single result needs no highlight, so it costs one small object. */
export function nodeValue(items: readonly RolledItem[]): ResultValue {
  return items.length === 1 ? cleanValue(items[0].value) : valueOfItems(resultItems(items));
}
