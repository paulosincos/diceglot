// The page: it reads the fields, sends a roll to the Worker, and draws what comes back.
//
// Safeguard S37 (docs/safeguards.md): the roll runs in a Worker with a time limit (`withTimeout`, `ROLL_TIMEOUT_MS`),
// and a link with names, tables or limits above the default does not roll by itself (`holdsRoll` in state.ts).
// Safeguard S54 (docs/safeguards.md): the reading line calls `check` only after a pause in the typing (`pause`),
// and the history is short (`addToHistory`).
// Safeguard S60 (docs/safeguards.md): text of the screen is only shown through `render.ts`, never parsed as HTML.
import { basic, createEngine, DEFAULT_LIMITS, isName, MAX_LIMITS, obsidiandiceroller, random, rpgdiceroller } from 'diceglot';
import { isNarrative, narrative } from 'diceglot-narrative';
import { roll20 } from 'diceglot-roll20';
import { rollem } from 'diceglot-rollem';
import { avrae } from 'diceglot-avrae';
import { fvtt } from 'diceglot-fvtt';
import type { Limits, Outcome, SeededAlgorithm } from 'diceglot';
import type { NotationChoice } from './state.ts';
import { ROLL_TIMEOUT_MS, withTimeout } from './timeout.ts';
import type { Timed } from './timeout.ts';
import type { Request, Response } from './protocol.ts';
import { codeFor, installLine } from './code.ts';
import { parseNames, parseTables } from './config.ts';
import type { LineError } from './config.ts';
import { partsOf, stepOf } from './edit.ts';
import type { EditStep } from './edit.ts';
import { renderEditor } from './editor.ts';
import type { EditorHost } from './editor.ts';
import { EXAMPLES } from './examples.ts';
import {
  button,
  copyText,
  el,
  lazySection,
  renderCode,
  renderDice,
  renderRaw,
  renderTrace,
  showError,
  showFailure,
  showReading,
  showMeta,
  showSummary,
  TOOK_TOO_LONG,
} from './render.ts';
import {
  addToHistory,
  areaOf,
  decodeHash,
  encodeHash,
  isDraws,
  isOpenable,
  optionsProblem,
  pause,
  parseSeed,
  CHECK_PAUSE_MS,
} from './state.ts';
import type { HistoryEntry, Source, State } from './state.ts';

// The Worker is a module, so it shares the code of the package with the page (S38). Its name never changes, so the
// address carries the build: a browser that kept the Worker of an older version does not run it with this page.
const ask = withTimeout<Request, Response>(
  () => new Worker(new URL(`./worker.js?v=${encodeURIComponent(__BUILD__)}`, import.meta.url), { type: 'module' }),
  ROLL_TIMEOUT_MS,
);

const byId = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`The page has no #${id}.`);
  return node as T;
};

const form = byId<HTMLFormElement>('roll-form');
const formula = byId<HTMLInputElement>('formula');
const notation = byId<HTMLSelectElement>('notation');
const fixedSeed = byId<HTMLInputElement>('seed');
const rollButton = byId<HTMLButtonElement>('roll');
const region = byId('result');
// Only the summary is announced by a screen reader (`aria-live`), not the whole region.
const summary = byId('summary');
const metaLine = byId('meta');
const actions = byId('actions');
const reading = byId('reading');
const notices = byId('notices');
const namesArea = byId<HTMLTextAreaElement>('names');
const tablesArea = byId<HTMLTextAreaElement>('tables');
const average = byId<HTMLInputElement>('opt-average');
const algorithm = byId<HTMLSelectElement>('opt-algorithm');
const ddBox = byId('opt-dd');
const ddCount = byId<HTMLInputElement>('opt-dd-count');
const ddFaces = byId<HTMLInputElement>('opt-dd-faces');
const limitsBox = byId('limits');
const optionsError = byId('options-error');

const versionLabel = __NEXT__ ? `${__VERSION__}+${__COMMIT__}` : __VERSION__;
const page = { version: versionLabel, defaults: DEFAULT_LIMITS };
const tools = { isName, isNarrative };

/** A new seed: a whole number from 0 to 2^32 - 1 (a fraction would make `random.seeded` throw a `RangeError`). */
function drawSeed(): number {
  return Math.floor(random.crypto().next() * 2 ** 32);
}

// ---------------------------------------------------------------------------------------------------------
// The fields

const limitKeys = Object.keys(DEFAULT_LIMITS) as (keyof Limits)[];
const limitInputs = new Map<keyof Limits, HTMLInputElement>();
for (const key of limitKeys) {
  const wrap = el('div', undefined, 'limit');
  const label = el('label', key);
  label.htmlFor = `limit-${key}`;
  const input = el('input');
  input.id = `limit-${key}`;
  input.type = 'number';
  input.min = '1';
  input.max = String(MAX_LIMITS[key]);
  input.step = '1';
  input.value = String(DEFAULT_LIMITS[key]);
  limitInputs.set(key, input);
  wrap.append(label, input);
  limitsBox.append(wrap);
}

function numberOrUndefined(input: HTMLInputElement): number | undefined {
  const value = input.value.trim();
  return value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);
}

function readState(): State {
  const limits: Partial<Limits> = {};
  for (const key of limitKeys) {
    const value = numberOrUndefined(limitInputs.get(key)!);
    if (value !== undefined && value !== DEFAULT_LIMITS[key]) limits[key] = value;
  }
  const dicerollerDefaults: State['dicerollerDefaults'] = {};
  const count = numberOrUndefined(ddCount);
  const faces = numberOrUndefined(ddFaces);
  if (count !== undefined) dicerollerDefaults.count = count;
  if (faces !== undefined) dicerollerDefaults.faces = faces;
  return {
    formula: formula.value,
    notation: notation.value as NotationChoice,
    fixedSeed: fixedSeed.value,
    names: namesArea.value,
    tables: tablesArea.value,
    average: average.checked,
    algorithm: algorithm.value as SeededAlgorithm,
    dicerollerDefaults,
    limits,
  };
}

function writeState(state: State): void {
  formula.value = state.formula;
  notation.value = state.notation;
  fixedSeed.value = state.fixedSeed;
  namesArea.value = state.names;
  tablesArea.value = state.tables;
  average.checked = state.average;
  algorithm.value = state.algorithm;
  ddCount.value = state.dicerollerDefaults.count === undefined ? '' : String(state.dicerollerDefaults.count);
  ddFaces.value = state.dicerollerDefaults.faces === undefined ? '' : String(state.dicerollerDefaults.faces);
  for (const key of limitKeys) limitInputs.get(key)!.value = String(state.limits[key] ?? DEFAULT_LIMITS[key]);
  showDefaultsBox();
  showLineErrors();
}

/** The Dice Roller defaults only matter in that notation. */
function showDefaultsBox(): void {
  ddBox.hidden = notation.value !== 'obsidiandiceroller';
}

// ---------------------------------------------------------------------------------------------------------
// Notices, line errors and the reading line

function showNotices(messages: readonly string[]): void {
  notices.replaceChildren(...messages.map((message) => el('p', message, 'notice')));
}

function listErrors(into: HTMLElement, errors: readonly LineError[]): void {
  into.replaceChildren(...errors.map((error) => el('li', error.message)));
}

function showLineErrors(): void {
  const state = readState();
  listErrors(byId('names-errors'), parseNames(state.names, state.notation, tools).errors);
  listErrors(byId('tables-errors'), parseTables(state.tables).errors);
  optionsError.textContent = optionsProblem(state, MAX_LIMITS);
}

/** Reads what is typed, with every notation of the page. */
const reader = createEngine({ notation: [roll20, obsidiandiceroller, rpgdiceroller, basic, fvtt, avrae, rollem, narrative] });

function updateReading(): void {
  const state = readState();
  // With an option that is wrong there is no roll, and the line reads with the usual limits.
  const limits = optionsProblem(state, MAX_LIMITS) === '' ? state.limits : {};
  showReading(reading, state.formula, reader.check(state.formula, { notation: state.notation, limits }), tryNotation);
}

// The reading line waits for a pause in the typing (S54).
const readLater = pause(updateReading, CHECK_PAUSE_MS);

function tryNotation(other: string): void {
  notation.value = other;
  showDefaultsBox();
  updateReading();
  askRoll();
}

// ---------------------------------------------------------------------------------------------------------
// The roll

interface Current {
  state: State;
  /** The seed, or the random numbers of a roll that was edited. */
  source: Source;
  outcome: Outcome;
  /** How the roll began, and the edits that were made in it, for the Code panel. */
  first: { state: State; source: Source };
  steps: EditStep[];
}

let current: Current | null = null;
let rolls: HistoryEntry[] = [];
/** The seed (or the numbers) of a link that was just opened: the first roll uses it, and the next ones draw a new seed. */
let linkSource: Source | null = null;

/** The hash that repeats a roll. */
function linkHash(state: State, source: Source): string {
  return `#${encodeHash(state, source, versionLabel, DEFAULT_LIMITS)}`;
}

/** The whole link of the roll on the screen, for "Copy link", whether or not it is in the address bar. */
function currentLink(): string {
  return current ? new URL(linkHash(current.state, current.source), location.href).href : location.href;
}

/**
 * Makes the link of a roll and, when `write` is true, puts it in the address bar. The roll that the page makes by
 * itself when it opens with no link does not write it: the address stays the one that was opened, so a reload of
 * the page is a reload of the page, not of an old roll.
 */
function updateLink(state: State, source: Source, write = true): string {
  const hash = linkHash(state, source);
  const canOpen = isOpenable(hash);
  // An address that the page cannot open would lose the roll when the page is loaded again, and the one of the roll before is not of this one.
  if (write) window.history.replaceState(null, '', canOpen ? hash : location.pathname + location.search);
  byId<HTMLButtonElement>('copy-link').disabled = !canOpen;
  let warning = '';
  if (!canOpen) warning = 'This roll is too long for a link, so it has none. To keep it, copy its text and your names and tables.';
  else if (new URL(hash, location.href).href.length > 2000) warning = 'This link is long; it may not fit in a chat message.';
  byId('link-warning').textContent = warning;
  return hash;
}

const dice = lazySection(byId<HTMLDetailsElement>('dice-section'), byId('dice-body'), (body) => (current ? renderDice(body, current.outcome) : body.append(el('p', 'Roll first.', 'meta'))));
const trace = lazySection(byId<HTMLDetailsElement>('trace-section'), byId('trace-body'), (body) => (current ? renderTrace(body, current.outcome) : body.append(el('p', 'Roll first.', 'meta'))));
const raw = lazySection(byId<HTMLDetailsElement>('raw-section'), byId('raw-body'), (body) => (current ? renderRaw(body, current.outcome) : body.append(el('p', 'Roll first.', 'meta'))));
const code = lazySection(byId<HTMLDetailsElement>('code-section'), byId('code-body'), (body) => {
  if (!current) {
    body.append(el('p', 'Roll first.', 'meta'));
    return;
  }
  const { first: { state, source }, steps, outcome } = current;
  const written = codeFor({ state, source, steps, text: outcome.text, names: parseNames(state.names, state.notation, tools).names, tables: parseTables(state.tables).tables });
  renderCode(body, `${installLine(state, __VERSION__, __NEXT__)}\n${written}`);
});

const editing = lazySection(byId<HTMLDetailsElement>('edit-section'), byId('edit-body'), (body) => {
  if (current) void openEditor(body, current);
  else body.append(el('p', 'Roll first.', 'meta'));
});

function resetLayers(): void {
  editing.reset();
  dice.reset();
  trace.reset();
  code.reset();
  raw.reset();
}

function renderHistory(): void {
  byId('history').replaceChildren(
    ...rolls.map((entry) => {
      const item = el('li');
      if (entry.hash === null) {
        item.append(el('span', entry.text, 'history-text'));
        return item;
      }
      const link = el('a', entry.text, 'history-text');
      link.href = entry.hash;
      link.title = 'Open this roll again';
      // With the same address there is no `hashchange`, and the fields may have something else now.
      link.addEventListener('click', (event) => {
        if (link.hash !== location.hash) return;
        event.preventDefault();
        openLink();
      });
      item.append(link);
      return item;
    }),
  );
}

function showMetaLine(): void {
  if (!current) return;
  const { outcome, source, state } = current;
  showMeta(metaLine, outcome, source, state.fixedSeed.trim() !== '', () => {
    fixedSeed.value = String(source);
    current = { ...current!, state: { ...current!.state, fixedSeed: String(source) } };
    updateLink(current.state, source);
    showMetaLine();
    // The button that was pressed is gone.
    rollButton.focus();
  });
}

/** Puts a result on the page, with its link and its line in the history. */
function showRoll(next: Current, writeLink = true): void {
  current = next;
  showSummary(summary, next.outcome);
  const hash = updateLink(next.state, next.source, writeLink);
  rolls = addToHistory(rolls, { text: next.outcome.text, hash: isOpenable(hash) ? hash : null });
  renderHistory();
  showMetaLine();
  actions.hidden = false;
}

/** Takes the result off the page, with everything that is about it. */
function clearResult(): void {
  current = null;
  summary.replaceChildren();
  metaLine.replaceChildren();
  actions.hidden = true;
  byId('link-warning').textContent = '';
}

/** How many rolls wait for the Worker. */
let waiting = 0;
/** How long a roll takes before the page says so, in milliseconds. */
const SAY_ROLLING_MS = 300;
let slowTimer: ReturnType<typeof setTimeout> | undefined;

/** The button stays where the focus is: a button that is off would lose it, so it only says that it is off. */
function showWaiting(change: 1 | -1): void {
  waiting += change;
  const isBusy = waiting > 0;
  rollButton.setAttribute('aria-disabled', String(isBusy));
  if (isBusy) region.setAttribute('aria-busy', 'true');
  else region.removeAttribute('aria-busy');
  clearTimeout(slowTimer);
  const say = (isSlow: boolean): void => {
    rollButton.textContent = isSlow ? 'Rolling…' : 'Roll';
    region.classList.toggle('slow', isSlow);
  };
  if (isBusy) slowTimer = setTimeout(() => say(true), SAY_ROLLING_MS);
  else say(false);
}

/** A roll that the person asked for: what was said of the link is old, and the result has to be on the screen. */
function askRoll(): void {
  showNotices([]);
  // The button that was pressed, such as "Try with", goes away with the old result.
  const pressed = document.activeElement;
  void rollNow().then(() => {
    if (pressed && !pressed.isConnected) rollButton.focus({ preventScroll: true });
    region.scrollIntoView({ block: 'nearest' });
  });
}

async function rollNow(writeLink = true): Promise<void> {
  const state = readState();
  const problem = optionsProblem(state, MAX_LIMITS);
  if (problem !== '') {
    clearResult();
    showError(summary, `${problem} See Options.`);
    resetLayers();
    return;
  }
  const source = state.fixedSeed.trim() !== '' ? parseSeed(state.fixedSeed) : (linkSource ?? drawSeed());
  linkSource = null;
  showWaiting(1);
  updateReading();
  const answer = await ask({ kind: 'roll', state, source });
  showWaiting(-1);
  clearResult();
  if (answer.kind === 'timeout') {
    showError(summary, TOOK_TOO_LONG);
  } else if (answer.kind === 'crashed') {
    showError(summary, `The roll failed: ${answer.message}`);
  } else if (answer.response.kind === 'outcome') {
    showRoll({ state, source, outcome: answer.response.outcome, first: { state, source }, steps: [] }, writeLink);
  } else if (answer.response.kind === 'failure') {
    showFailure(summary, answer.response.failure, state.formula, tryNotation);
    updateLink(state, source, writeLink);
  } else {
    // The numbers of a link that someone changed, or that another version made, can be fewer than the dice.
    showError(summary, isDraws(source) ? 'The dice of this link do not fit its formula. Press Roll to roll new ones.' : problemOf(answer));
  }
  resetLayers();
}

// ---------------------------------------------------------------------------------------------------------
// Editing the roll

/** What went wrong, in words, in an answer that has nothing to show. */
function problemOf(answer: Timed<Response>): string {
  if (answer.kind === 'timeout') return TOOK_TOO_LONG;
  if (answer.kind === 'crashed') return `The roll failed: ${answer.message}`;
  if (answer.response.kind === 'mistake') return answer.response.error.text;
  // A `TypeError` of `edit` says why a result cannot be edited, in words for a person, and a `RangeError` says which value is wrong.
  if (answer.response.kind === 'error') return ['TypeError', 'RangeError'].includes(answer.response.name) ? answer.response.message : `${answer.response.name}: ${answer.response.message}`;
  return 'The roll failed.';
}

/** The notation that reads the new formula as its parts were read, so its link gives the same roll. */
function notationOf(choice: NotationChoice, { formula: text, notation: read }: Outcome): NotationChoice {
  return choice === 'auto' && isNarrative(text) === (read === 'narrative') ? 'auto' : (read as NotationChoice);
}

/** Fills the section with the parts of a roll. The roll keeps the names, the tables and the options it was made with. */
async function openEditor(body: HTMLElement, base: Current): Promise<void> {
  const answer = await ask({ kind: 'edit', state: base.state, outcome: base.outcome });
  if (current?.outcome !== base.outcome) return;
  if (answer.kind !== 'response' || answer.response.kind !== 'parts') {
    body.replaceChildren(el('p', problemOf(answer), 'meta'));
    return;
  }
  const host: EditorHost = {
    async preview(parts, redistribute) {
      const got = await ask({ kind: 'preview', state: base.state, parts, redistribute });
      if (got.kind === 'response' && got.response.kind === 'preview') return { preview: got.response.preview };
      if (got.kind === 'response' && got.response.kind === 'mistake') return { mistake: got.response.error };
      return { message: problemOf(got) };
    },
    async roll(rows, redistribute) {
      // Always a new seed, even when the field has one: the same seed would give the first faces again.
      const source = drawSeed();
      const got = await ask({ kind: 'rollParts', state: base.state, parts: partsOf(rows), redistribute, source });
      if (current?.outcome !== base.outcome) return null;
      if (got.kind === 'response' && got.response.kind === 'mistake') return { mistake: got.response.error };
      if (got.kind !== 'response' || got.response.kind !== 'outcome') return { message: problemOf(got) };
      const { outcome } = got.response;
      const state = { ...base.state, formula: outcome.formula, notation: notationOf(base.state.notation, outcome), fixedSeed: '' };
      formula.value = state.formula;
      notation.value = state.notation;
      showDefaultsBox();
      updateReading();
      showRoll({ state, source: outcome.draws, outcome, first: base.first, steps: [...base.steps, stepOf(rows, redistribute, source)] });
      resetLayers();
      // The button that was pressed is gone with the old lines, and the result can be above what is on the screen.
      byId('edit-title').focus({ preventScroll: true });
      region.scrollIntoView({ block: 'nearest' });
      return null;
    },
  };
  renderEditor(body, answer.response.parts, base.outcome.notation === 'narrative', host);
}

// ---------------------------------------------------------------------------------------------------------
// Events

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (waiting === 0) askRoll();
});
formula.addEventListener('input', readLater);
notation.addEventListener('change', () => {
  showDefaultsBox();
  showLineErrors();
  readLater();
});
namesArea.addEventListener('input', showLineErrors);
tablesArea.addEventListener('input', showLineErrors);
for (const input of [...limitInputs.values(), ddCount, ddFaces]) {
  input.addEventListener('input', () => {
    showLineErrors();
    readLater();
  });
}

byId('copy-text').addEventListener('click', (event) => {
  const target = event.currentTarget as HTMLButtonElement;
  void copyText(current?.outcome.text ?? '').then((said) => flash(target, 'Copy text', said));
});
byId('copy-link').addEventListener('click', (event) => {
  const target = event.currentTarget as HTMLButtonElement;
  void copyText(currentLink()).then((said) => flash(target, 'Copy link', said));
});

byId('edit-roll').addEventListener('click', () => {
  const section = byId<HTMLDetailsElement>('edit-section');
  section.open = true;
  section.scrollIntoView({ block: 'nearest' });
  byId('edit-title').focus();
});

function flash(node: HTMLElement, label: string, said: string): void {
  node.textContent = said;
  setTimeout(() => (node.textContent = label), 1500);
}

// The examples: each one fills the formula, the notation, the names and the tables, and rolls.
const notationsLink = byId<HTMLAnchorElement>('notations-link');
const exampleBox = byId('examples');
const exampleNote = byId('example-note');
/** What the last example wrote in the two areas. */
let ofExample = { names: '', tables: '' };
for (const example of EXAMPLES) {
  exampleBox.append(
    button(example.label, () => {
      formula.value = example.formula;
      notation.value = example.notation;
      const names = areaOf(namesArea.value, ofExample.names, example.names);
      const tables = areaOf(tablesArea.value, ofExample.tables, example.tables);
      namesArea.value = names.text;
      tablesArea.value = tables.text;
      ofExample = { names: example.names ?? '', tables: example.tables ?? '' };
      // The dice of a link that waits are of the formula of that link.
      linkSource = null;
      showDefaultsBox();
      showLineErrors();
      const about = el('a', 'about this');
      about.href = new URL(example.about, new URL('./', notationsLink.href)).href;
      exampleNote.replaceChildren(`${example.description}. `, about);
      if (names.lost !== null || tables.lost !== null) {
        const back = button('Put back your names and tables', () => {
          if (names.lost !== null) namesArea.value = names.lost;
          if (tables.lost !== null) tablesArea.value = tables.lost;
          showLineErrors();
          back.remove();
          rollButton.focus();
        }, 'small');
        exampleNote.append(' ', back);
      }
      askRoll();
    }, 'example'),
  );
}

// The footer: the version (and, on the page of the main branch, the commit) and how to install it. A pre-release
// has its own tag on npm (`next`), and a stable version is `latest`.
byId('version').textContent = __NEXT__ ? `${__VERSION__} + ${__COMMIT__}` : __VERSION__;
byId('install').textContent = __VERSION__.includes('-') ? 'npm install diceglot@next' : 'npm install diceglot';

// ---------------------------------------------------------------------------------------------------------
// The link: on opening, and when the hash changes (a link of the history, or one pasted in the address bar)

function openLink(): void {
  const decoded = decodeHash(location.hash, page);
  const messages = [...decoded.warnings];
  writeState(decoded.state);
  linkSource = decoded.source;
  updateReading();
  // Safeguard S37: a link with names, tables or limits above the default waits for the Roll button.
  if (decoded.holdRoll) {
    messages.push('This link has names, tables or limits above the default, so it did not roll by itself. Press Roll.');
    showNotices(messages);
    // The result on the screen is of another roll.
    clearResult();
    resetLayers();
    return;
  }
  showNotices(messages);
  // With no link, the first roll is the page's own: it leaves the address as it was opened.
  void rollNow(decoded.link);
}

window.addEventListener('hashchange', openLink);
// The first screen already has a result: the link, or `4d6kh3`.
openLink();
