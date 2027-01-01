// The screen that edits a roll: one line for each part, with its sign, its text and its dice. It asks the Worker where
// each die goes while the person types, and hands the list over when they press the button. Nothing here rolls.
//
// Safeguard S37 (docs/safeguards.md): the parts and the preview come from the Worker, with the time limit of a roll.
// Safeguard S40 (docs/safeguards.md): a roll of more than 100 parts is not edited, and at most 100 dice are shown.
// Safeguard S54 (docs/safeguards.md): the preview waits for a pause in the typing (`pause`).
// Safeguard S60 (docs/safeguards.md): every text is put in with `textContent` or `value` (see render.ts).
import type { DiceMessage, PartPreview, PreviewDie, Redistribute, RollPart } from 'diceglot';
import { faceOf, fateOf, isChanged, limitDice, MAX_PARTS, moveRow, newRow, partsOf, placesOf, rowsOf, summaryOf, whyFixed } from './edit.ts';
import type { DiePlace, Row } from './edit.ts';
import { button, el } from './render.ts';
import { CHECK_PAUSE_MS, pause } from './state.ts';

/** The answer to a preview: where the dice go, the mistake in a text, or a message for anything else. */
export type PreviewAnswer = { preview: PartPreview[] } | { mistake: DiceMessage } | { message: string };

/** What the screen needs of the page. */
export interface EditorHost {
  preview(parts: RollPart[], redistribute: Redistribute): Promise<PreviewAnswer>;
  /** Rolls the list. It gives the mistake when there is one, and null when the page has a new result (or left this one). */
  roll(rows: readonly Row[], redistribute: Redistribute): Promise<{ mistake: DiceMessage } | { message: string } | null>;
}

const CHOICES: readonly [Redistribute, string][] = [
  ['none', 'Discard it'],
  ['samePart', 'Use it in the same part'],
  ['removed', 'Use it in any part'],
  ['all', 'Give all the dice again'],
];

/** The choice of the last edit, for the next one. */
let redistribute: Redistribute = 'samePart';

/** Something put in the page only for a screen reader. */
const spoken = (text: string): HTMLElement => el('span', text, 'sr-only');

/** Fills `body` with the editor of a roll. `narrative` dice have no signs. */
export function renderEditor(body: HTMLElement, parts: readonly RollPart[], narrative: boolean, host: EditorHost): void {
  if (parts.length > MAX_PARTS) {
    body.replaceChildren(el('p', `This roll has ${parts.length} parts, and this page edits rolls of up to ${MAX_PARTS}.`, 'meta'));
    return;
  }
  let rows = rowsOf(parts);
  let shown: PartPreview[] = [];
  let busy = false;
  /** The number of the last preview that was asked for: an older answer is left out. */
  let asked = 0;

  const form = el('form', undefined, 'editor');
  form.autocomplete = 'off';
  const list = el('ol', undefined, 'parts');
  const status = el('p', undefined, 'meta');
  status.setAttribute('role', 'status');
  const more = el('p', undefined, 'meta');
  const go = el('button', 'Apply');
  go.type = 'submit';
  /** Puts an empty line before the one at `index`, or at the end. The dice are drawn again, because the lines have new numbers. */
  const insertAt = (index: number): void => {
    rows.splice(index, 0, newRow());
    drawRows();
    refresh();
    fields[index].focus();
  };
  /** The `+` of a place in the list: the same before each part and after the last one. */
  const inserter = (index: number, label: string): HTMLButtonElement => {
    const node = button('+', () => insertAt(index), 'small insert');
    node.setAttribute('aria-label', label);
    node.title = 'Insert a part here';
    inserts.push(node);
    return node;
  };
  const undo = button('Undo the changes', () => {
    rows = rowsOf(parts);
    drawRows();
    refresh();
    fields[0]?.focus();
  }, 'small');
  /** The text field and the dice of each line. */
  let fields: HTMLInputElement[] = [];
  let diceBoxes: HTMLElement[] = [];
  let inserts: HTMLButtonElement[] = [];

  const setButtons = (): void => {
    const changed = isChanged(rows);
    go.disabled = busy || !changed;
    undo.disabled = busy || (!changed && rows.length === parts.length);
    for (const node of inserts) node.disabled = busy || rows.length >= MAX_PARTS;
  };

  const showProblem = (problem: { mistake: DiceMessage } | { message: string }): void => {
    const mistake = 'mistake' in problem ? problem.mistake : null;
    const index = mistake?.code === 'part' ? (mistake.vars as { index: number }).index - 1 : -1;
    fields.forEach((field, i) => (i === index ? field.setAttribute('aria-invalid', 'true') : field.removeAttribute('aria-invalid')));
    for (const box of diceBoxes) box.classList.add('stale');
    status.className = 'error';
    status.textContent = mistake ? mistake.text : (problem as { message: string }).message;
    go.textContent = 'Roll';
  };

  const refresh = (): void => {
    const mine = ++asked;
    setButtons();
    void host.preview(partsOf(rows), redistribute).then((answer) => {
      if (mine !== asked) return;
      if (!('preview' in answer)) {
        showProblem(answer);
        return;
      }
      shown = answer.preview;
      for (const field of fields) field.removeAttribute('aria-invalid');
      const summary = summaryOf(shown);
      const changed = isChanged(rows);
      status.className = 'meta';
      status.textContent = changed ? summary.text : 'Nothing changed yet.';
      go.textContent = changed ? summary.action : 'Apply';
      drawDice();
    });
  };
  const refreshLater = pause(refresh, CHECK_PAUSE_MS);
  const typed = (): void => {
    // What is asked from here on is newer than any answer on its way.
    asked++;
    setButtons();
    refreshLater();
  };

  const chip = (die: PreviewDie, row: number, place: DiePlace): HTMLElement => {
    const isOut = place !== null && rows[place.row].out.has(place.index);
    const fate = fateOf(die, row, isOut);
    const parts = [el('span', faceOf(die), 'face'), el('span', die.die, 'die-type')];
    // Read aloud, "3" and "d6" would be the formula "3d6".
    for (const part of parts) part.setAttribute('aria-hidden', 'true');
    const name = `${die.die}: ${die.state === 'new' ? 'a new die' : faceOf(die)}, ${fate}`;
    // A die that has no place cannot be taken out: it is not in the roll. One that was taken out can come back.
    if (place === null || (die.state === 'discarded' && !isOut)) {
      const node = el('span', undefined, `chip ${die.state}`);
      const why = whyFixed(die, place);
      node.append(...parts, spoken(why === '' ? name : `${name}. ${why}`));
      node.title = why === '' ? fate : `${fate}. ${why}`;
      return node;
    }
    const node = button('', () => {
      const out = new Set(rows[place.row].out);
      if (isOut) out.delete(place.index);
      else out.add(place.index);
      rows[place.row] = { ...rows[place.row], out };
      refresh();
    }, `chip ${die.state}`);
    node.append(...parts, spoken(`${name}. ${isOut ? 'Put it back' : 'Take it out'}`));
    node.title = `${fate}. Press to ${isOut ? 'put it back' : 'take it out'}.`;
    node.dataset.die = `${place.row}:${place.index}`;
    return node;
  };

  const drawDice = (): void => {
    // The dice are made again, so the focus goes back to the one that had it.
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.die;
    const places = placesOf(rows, shown);
    const { shown: counts, hidden } = limitDice(shown);
    diceBoxes.forEach((box, row) => {
      const dice = shown[row]?.dice.slice(0, counts[row]) ?? [];
      box.classList.remove('stale');
      box.replaceChildren(...dice.map((die, i) => chip(die, row, places[row][i])));
    });
    more.textContent = hidden > 0 ? `${hidden} more dice are not shown.` : '';
    if (focused !== undefined) list.querySelector<HTMLElement>(`[data-die="${focused}"]`)?.focus();
  };

  const drawRow = (row: Row, index: number): HTMLElement => {
    const item = el('li', undefined, row.removed ? 'part removed' : 'part');
    const line = el('div', undefined, 'part-line');
    const name = `part ${index + 1}`;
    if (!narrative) {
      const op = el('select');
      op.setAttribute('aria-label', `Sign of ${name}`);
      for (const [value, text] of [['+', '+'], ['-', '−']]) {
        const option = el('option', text);
        option.value = value;
        op.append(option);
      }
      op.value = row.op;
      op.disabled = row.removed;
      op.addEventListener('change', () => {
        rows[index] = { ...rows[index], op: op.value as Row['op'] };
        refresh();
      });
      line.append(op);
    }
    const field = el('input');
    field.type = 'text';
    field.value = row.text;
    field.spellcheck = false;
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('aria-label', `Text of ${name}`);
    field.placeholder = narrative ? 'g' : '1d6';
    field.disabled = row.removed;
    field.addEventListener('input', () => {
      rows[index] = { ...rows[index], text: field.value };
      typed();
    });
    fields.push(field);
    const mover = (by: -1 | 1): HTMLButtonElement => {
      const way = by < 0 ? 'up' : 'down';
      const node = button(by < 0 ? '↑' : '↓', () => {
        rows = moveRow(rows, index, by);
        drawRows();
        refresh();
        // The focus follows the part, so it can be moved again. At the end of the list that button is off.
        const line = list.children[index + by];
        (line.querySelector<HTMLElement>(`button.${way}:not(:disabled)`) ?? line.querySelector<HTMLElement>('button.move:not(:disabled)'))?.focus();
      }, `small icon move ${way}`);
      node.setAttribute('aria-label', `Move ${name} ${way}`);
      node.title = `Move ${way}`;
      node.disabled = by < 0 ? index === 0 : index === rows.length - 1;
      return node;
    };
    const act = row.removed ? 'Put back' : 'Remove';
    const remove = button(row.removed ? '↺' : '✕', () => {
      if (row.part === null) rows.splice(index, 1);
      else rows[index] = { ...rows[index], removed: !row.removed };
      drawRows();
      refresh();
      // The button that was pressed is another one now, or is gone.
      (list.children[index].querySelector<HTMLElement>('button.remove') ?? inserts[index]).focus();
    }, 'small icon remove');
    remove.setAttribute('aria-label', `${act} ${name}`);
    remove.title = act;
    line.append(field, mover(-1), mover(1), remove);
    const dice = el('div', undefined, 'part-dice');
    diceBoxes.push(dice);
    item.append(inserter(index, `Insert a part before ${name}`), line, dice);
    return item;
  };

  const drawRows = (): void => {
    fields = [];
    diceBoxes = [];
    inserts = [];
    // The preview speaks of the lines by their number, so it is of no use for another list.
    shown = [];
    const end = el('li', undefined, 'part-end');
    list.replaceChildren(...rows.map(drawRow), end);
    end.append(inserter(rows.length, 'Insert a part at the end'));
    setButtons();
  };

  const chooser = el('div', undefined, 'row inline');
  const choice = el('select');
  choice.id = 'edit-redistribute';
  for (const [value, text] of CHOICES) {
    const option = el('option', text);
    option.value = value;
    choice.append(option);
  }
  choice.value = redistribute;
  choice.addEventListener('change', () => {
    redistribute = choice.value as Redistribute;
    refresh();
  });
  const label = el('label', 'A die that lost its place');
  label.htmlFor = choice.id;
  chooser.append(label, choice);

  const buttons = el('div', undefined, 'actions');
  buttons.append(go, undo);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || !isChanged(rows)) return;
    busy = true;
    // A preview that is on its way says nothing about the new result.
    asked++;
    setButtons();
    void host.roll(rows, redistribute).then((problem) => {
      busy = false;
      setButtons();
      if (problem) showProblem(problem);
    });
  });

  const help = el('p', 'Write what the roll should have been. The dice that fell are kept, and only the missing ones are rolled. Press a die to take it out.', 'hint');
  form.append(help, list, more, chooser, status, buttons);
  body.replaceChildren(form);
  drawRows();
  refresh();
}
