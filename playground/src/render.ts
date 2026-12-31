// Draws the result. Safeguard S60 (docs/safeguards.md): the page never treats text of the screen or of
// the link as HTML: everything is put in with `textContent` and `createElement`, so a formula such as
// `<img src=x onerror=alert(1)>` is only text.
//
// Safeguard S62 (docs/safeguards.md): only what is open is put on the page (see `layers.ts`). The Dice section is
// made when it opens, the children of a node when the node opens, and the tree opens by itself down to depth 2.
// Safeguard S40 (docs/safeguards.md): at most 100 rows of dice and 100 kB of each block of Raw are shown.
import { formatNumber, nodeText } from 'diceglot';
import type { CheckResult, DieTrace, Failure, Highlight, Outcome, ResultValue } from 'diceglot';
import type { NotationChoice } from './state.ts';
import { highlightHelp, highlightWord } from './highlight.ts';
import { childrenOf, clipBlock, excerpt, limitRows, opensItself, symbolNodes } from './layers.ts';
import type { TraceItem } from './layers.ts';
import { isDraws } from './state.ts';
import type { Source } from './state.ts';

/** A new element with some text, made without parsing any HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** A button that is not a submit button. */
export function button(text: string, onClick: () => void, className?: string): HTMLButtonElement {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** The message for a roll that was stopped by the time limit. */
export const TOOK_TOO_LONG = 'This roll took too long (over 3 seconds), so it was stopped.';

/** Two projects are called almost the same, so the name of each one says where it comes from. */
export const NOTATION_NAMES: Record<NotationChoice, string> = {
  auto: 'Auto',
  roll20: 'Roll20',
  obsidiandiceroller: 'Dice Roller (Obsidian)',
  rpgdiceroller: 'RPG Dice Roller (JS)',
  basic: 'Basic',
  fvtt: 'Foundry VTT',
  avrae: 'Avrae',
  rollem: 'Rollem',
  narrative: 'Narrative',
};

/** The name on the screen of the notation of a result. */
const shownName = (notation: string): string => NOTATION_NAMES[notation as NotationChoice];

/** Puts text on the clipboard. It gives the label the button should show afterwards. */
export async function copyText(text: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(text);
    return 'Copied';
  } catch {
    return 'Could not copy';
  }
}

/** Offers text as a file. The address is made in the page and never leaves it. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = el('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** A button that copies `text()` and says so for a moment. */
export function copyButton(label: string, text: () => string): HTMLButtonElement {
  const node = button(label, () => {
    void copyText(text()).then((said) => {
      node.textContent = said;
      setTimeout(() => (node.textContent = label), 1500);
    });
  }, 'small');
  return node;
}

// ---------------------------------------------------------------------------------------------------------
// The result

/** A value as a short text. */
export function describeValue(value: ResultValue): string {
  switch (value.kind) {
    case 'number':
      return formatNumber(value.value);
    case 'text':
      return value.text;
    case 'tally':
      return value.items.length === 0 ? 'nothing' : value.items.map((item) => `${item.count} ${item.symbol}`).join(', ');
    case 'list':
      return value.items.map((item) => (item.label ? `${item.label}: ` : '') + describeValue(item.value)).join(', ');
  }
}

/** The highlight of the dice. Only the badge has its color: a colored total would read as a high or a low total. */
function badge(highlight: Highlight, { notation, notes }: Outcome): HTMLElement | null {
  const word = highlightWord(highlight, notation, notes);
  return word === null ? null : el('span', word, `badge ${highlight}`);
}

/** One value, big: a number, a text or a tally. */
function bigValue(value: Exclude<ResultValue, { kind: 'list' }>): HTMLElement {
  return el('span', describeValue(value), 'value');
}

/** The total, drawn from `value` (`totals` loses the labels and the highlight of each item). */
export function renderTotal(into: HTMLElement, outcome: Outcome): void {
  const { value } = outcome;
  if (value.kind === 'list') {
    const list = el('ul', undefined, 'items');
    for (const item of value.items) {
      const row = el('li');
      if (item.label) row.append(el('span', `${item.label}: `, 'label'));
      row.append(bigValue(item.value));
      const tag = badge(item.highlight, outcome);
      if (tag) row.append(' ', tag);
      list.append(row);
    }
    into.append(list);
    return;
  }
  const block = el('p', undefined, 'total');
  block.append(bigValue(value));
  const tag = badge(outcome.highlight, outcome);
  if (tag) block.append(' ', tag);
  into.append(block);
}

/** The summary that a screen reader announces: the total and the text. */
export function showSummary(into: HTMLElement, outcome: Outcome): void {
  const parts: HTMLElement[] = [];
  const holder = el('div');
  renderTotal(holder, outcome);
  parts.push(...(Array.from(holder.children) as HTMLElement[]));
  parts.push(el('p', outcome.text, 'text'));
  into.replaceChildren(...parts);
}

/** How many dice of an edited roll are old, when the result says it (narrative dice do not, and neither does a link). */
function reusedText(dice: readonly DieTrace[]): string {
  const old = dice.filter((die) => die.reused === true).length;
  const made = dice.filter((die) => die.reused === false).length;
  if (old + made === 0) return '';
  const now = made === 0 ? 'none was rolled now' : `${made} ${made === 1 ? 'was' : 'were'} rolled now`;
  return ` ${old} of its dice ${old === 1 ? 'was' : 'were'} already on the table, and ${now}.`;
}

/** The small lines under the result: what the badge means, the notation and the seed (with Pin), and the notes. */
export function showMeta(into: HTMLElement, outcome: Outcome, source: Source, pinned: boolean, onPin: () => void): void {
  const line = el('p', undefined, 'meta');
  line.append(`Notation: ${shownName(outcome.notation)}. `);
  if (isDraws(source)) {
    line.append(`This roll was edited.${reusedText(outcome.dice)} No seed repeats it, but its link does.`);
  } else {
    line.append('Seed: ', el('code', String(source)), '. ');
    if (!pinned) line.append(button('Pin', onPin, 'small'));
    else line.append('Pinned.');
  }
  const help = highlightHelp(outcome);
  const parts: HTMLElement[] = help === null ? [line] : [el('p', help, 'meta'), line];
  for (const note of outcome.notes) parts.push(el('p', `Note: ${note.text}`, 'meta'));
  into.replaceChildren(...parts);
}

/** A failure of the formula: the text, the code, and a button for the other notation. */
export function showFailure(into: HTMLElement, failure: Failure, formula: string, onTry?: (notation: string) => void): void {
  const parts: HTMLElement[] = [el('p', failure.error.text, 'error'), ...marker(formula, failure.error.vars)];
  parts.push(el('p', `Code: ${failure.error.code}. Notation: ${shownName(failure.notation)}.`, 'meta'));
  if (failure.otherNotation && onTry) parts.push(tryButton(failure.otherNotation, onTry));
  into.replaceChildren(...parts);
}

/** Something that is not a failure of the formula, such as a limit that is out of range. */
export function showError(into: HTMLElement, message: string): void {
  into.replaceChildren(el('p', message, 'error'));
}

function tryButton(notation: string, onTry: (notation: string) => void): HTMLButtonElement {
  const name = shownName(notation);
  return button(`Try with ${name}`, () => onTry(notation), 'try');
}

/** The formula with a mark under the position of the error, when the error has one. */
function marker(formula: string, vars: unknown): HTMLElement[] {
  const pos = (vars as { pos?: unknown } | null)?.pos;
  if (typeof pos !== 'number') return [];
  const { text, mark } = excerpt(formula, pos);
  const pre = el('pre', `${text}\n${mark}`, 'mark');
  pre.setAttribute('aria-hidden', 'true');
  return [pre];
}

/** The reading line under the formula: what `check` read, the text after it, and the notation. */
export function showReading(into: HTMLElement, formula: string, result: CheckResult, onTry: (notation: string) => void): void {
  if (formula.trim() === '') {
    into.replaceChildren();
    return;
  }
  if (result.ok) {
    const line = el('p', undefined, 'reading');
    line.append(el('span', formula.slice(0, result.end), 'read'));
    if (result.end < formula.length) line.append(el('span', formula.slice(result.end), 'rest'));
    line.append(' ', el('span', shownName(result.notation), 'badge notation'));
    into.replaceChildren(line);
    return;
  }
  const parts: HTMLElement[] = [el('p', result.error.text, 'error'), ...marker(formula, result.error.vars)];
  if (result.otherNotation) parts.push(tryButton(result.otherNotation, onTry));
  into.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------------------------------------
// The layers

/** A section that is made only when it is open, and made again after a new roll if it is still open. */
export function lazySection(details: HTMLDetailsElement, body: HTMLElement, build: (body: HTMLElement) => void): { reset(): void } {
  let made = false;
  const make = (): void => {
    if (made || !details.open) return;
    made = true;
    build(body);
  };
  details.addEventListener('toggle', make);
  return {
    reset() {
      made = false;
      body.replaceChildren();
      make();
    },
  };
}

function row(cells: (string | Node)[], header = false): HTMLTableRowElement {
  const tr = el('tr');
  for (const cell of cells) {
    const td = el(header ? 'th' : 'td');
    if (header) td.scope = 'col';
    td.append(cell);
    tr.append(td);
  }
  return tr;
}

function named(label: string, key: string): HTMLElement {
  const span = el('span');
  span.append(`${label} (`, el('code', key, 'api'), ')');
  return span;
}

/** The labels of the marks of a die. Only the true ones are shown. */
function tagsOf(die: DieTrace): HTMLElement[] {
  const tags: HTMLElement[] = [];
  const add = (label: string, key: string): void => {
    tags.push(named(label, key));
  };
  if (die.kept) add('kept', 'kept');
  else add('dropped', 'kept: false');
  if (die.exploded) add('exploded', 'exploded');
  if (die.rerolled) add('rerolled', 'rerolled');
  if (die.matched) add('matched', 'matched');
  if (die.unique) add('unique', 'unique');
  if (die.success) add('success', 'success');
  if (die.failure) add('failure', 'failure');
  if (die.criticalSuccess) add('critical success', 'criticalSuccess');
  if (die.criticalFailure) add('critical failure', 'criticalFailure');
  if (die.from !== null) add(`from die ${die.from}`, 'from');
  if (die.origin === 'function') add('rolled by a function', 'origin');
  if (die.reused) add('from before the edit', 'reused');
  return tags;
}

function renderDiceTable(body: HTMLElement, dice: readonly DieTrace[], showAll: boolean): void {
  const { shown, hidden } = limitRows(dice, showAll);
  const table = el('table');
  const head = el('thead');
  head.append(row(['Die', 'Faces', named('Faces drawn', 'rolls'), 'Value', 'Marks'], true));
  const bodyRows = el('tbody');
  for (const die of shown) {
    const tags = tagsOf(die);
    const marks = el('td');
    tags.forEach((tag, index) => marks.append(index > 0 ? ', ' : '', tag));
    const tr = row([String(die.id), `${die.min}–${die.max}`, die.rolls.join(', '), String(die.value)]);
    tr.append(marks);
    bodyRows.append(tr);
  }
  table.append(head, bodyRows);
  const parts: HTMLElement[] = [table];
  if (hidden > 0) {
    parts.push(el('p', `Showing the first ${shown.length} of ${dice.length} dice.`, 'meta'));
    parts.push(button(`Show all ${dice.length}`, () => renderDiceTable(body, dice, true), 'small'));
  }
  body.replaceChildren(...parts);
}

/** The Dice section: a table of the numeric dice, or the faces of narrative dice. Called when the section opens. */
export function renderDice(body: HTMLElement, outcome: Outcome): void {
  if (outcome.dice.length > 0) {
    renderDiceTable(body, outcome.dice, false);
    return;
  }
  const symbols = outcome.trace ? symbolNodes({ node: outcome.trace, formula: outcome.formula }, outcome.texts) : [];
  if (symbols.length === 0) {
    body.replaceChildren(el('p', outcome.trace ? 'No dice were rolled.' : 'The dice are not kept: this roll has no detail.', 'meta'));
    return;
  }
  const { shown, hidden } = limitRows(symbols, false);
  const table = el('table');
  const head = el('thead');
  head.append(row(['Dice', 'Faces rolled'], true));
  const tbody = el('tbody');
  for (const group of shown) {
    const faces = group.faces.map((face) => (face.length === 0 ? 'blank' : face.join(' + '))).join('; ');
    tbody.append(row([group.formula.slice(group.start, group.end), faces || 'none']));
  }
  table.append(head, tbody);
  body.replaceChildren(table, ...(hidden > 0 ? [el('p', `Showing the first ${shown.length} of ${symbols.length} groups of dice.`, 'meta')] : []));
}

const LABEL_LENGTH = 100;

function nodeLabel(item: TraceItem): (string | Node)[] {
  const { node } = item;
  if (node.kind === 'omitted') return [`${node.count} more steps not shown`];
  const shown = nodeText(node, item.formula);
  const text = shown.length > LABEL_LENGTH ? `${shown.slice(0, LABEL_LENGTH)}…` : shown;
  return [el('code', node.kind, 'kind'), ' ', text === '' ? '' : el('span', text, 'node-text'), ' → ', describeValue(node.value)];
}

/** The "How it was rolled" section: nested `details`, whose children are made when they open. */
export function renderTrace(body: HTMLElement, outcome: Outcome): void {
  if (!outcome.trace) {
    body.replaceChildren(el('p', 'This roll has no trace: `detail` is not "full".', 'meta'));
    return;
  }
  const texts = outcome.texts;
  // The nodes that are not made yet, so "Expand all" can make them.
  const waiting = new Map<HTMLDetailsElement, () => void>();
  const make = (item: TraceItem, depth: number): HTMLElement => {
    const children = childrenOf(item, texts);
    const label = nodeLabel(item);
    if (children.length === 0) {
      const leaf = el('div', undefined, 'leaf');
      leaf.append(...label);
      return leaf;
    }
    const details = el('details');
    const summary = el('summary');
    summary.append(...label);
    details.append(summary);
    let made = false;
    const mount = (): void => {
      if (made) return;
      made = true;
      waiting.delete(details);
      for (const child of children) details.append(make(child, depth + 1));
    };
    if (opensItself(depth)) {
      details.open = true;
      mount();
    } else {
      waiting.set(details, mount);
      details.addEventListener('toggle', () => {
        if (details.open) mount();
      });
    }
    return details;
  };
  const expand = button('Expand all', () => {
    // A loop, not recursion: a big tree is made one level after another.
    while (waiting.size > 0) {
      for (const [details, mount] of [...waiting]) {
        details.open = true;
        mount();
      }
    }
    for (const details of Array.from(body.querySelectorAll('details'))) details.open = true;
  }, 'small');
  body.replaceChildren(expand, make({ node: outcome.trace, formula: outcome.formula }, 0));
}

function rawBlock(title: string, text: string, download?: { filename: string; label: string }): HTMLElement {
  const block = el('div', undefined, 'raw');
  const head = el('div', undefined, 'raw-head');
  head.append(el('h4', title), copyButton('Copy', () => text));
  const clip = clipBlock(text);
  block.append(head, el('pre', clip.text));
  if (clip.clipped) {
    block.append(el('p', `Only the first ${clip.text.length} of ${clip.length} characters are shown.`, 'meta'));
    block.append(button(download?.label ?? 'Download', () => downloadText(download?.filename ?? 'diceglot.txt', text), 'small'));
  }
  return block;
}

/** The Raw section: `breakdown`, `comment`, `draws` and the JSON of the result. */
export function renderRaw(body: HTMLElement, outcome: Outcome): void {
  body.replaceChildren(
    rawBlock('breakdown', outcome.breakdown),
    rawBlock('comment', outcome.comment ?? 'null'),
    rawBlock('draws', JSON.stringify(outcome.draws), { filename: 'draws.json', label: 'Download draws' }),
    rawBlock('JSON', JSON.stringify(outcome, null, 2), { filename: 'outcome.json', label: 'Download JSON' }),
  );
}

/** The Code section. */
export function renderCode(body: HTMLElement, code: string): void {
  const head = el('div', undefined, 'raw-head');
  head.append(copyButton('Copy code', () => code));
  body.replaceChildren(head, el('pre', code, 'code'));
}
