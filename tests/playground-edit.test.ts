/**
 * The screen of the playground that edits a roll, decided without a page: the lines, the dice, what the Worker answers,
 * the link of an edited roll and its code.
 *
 * Safeguard S40: the screen edits at most 100 parts, and shows at most 100 of their dice.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { basic, createEngine, DEFAULT_LIMITS, DiceError, isName, obsidiandiceroller, random, rpgdiceroller } from '../src/index.ts';
import { avrae, fvtt, isNarrative, narrative as narrativeDice, roll20, rollem } from './external.ts';
import type { Outcome, PartPreview, Redistribute, RollPart } from './all.ts';
import { answerWith } from '../playground/src/answer.ts';
import { codeFor } from '../playground/src/code.ts';
import { parseNames, parseTables } from '../playground/src/config.ts';
import { faceOf, fateOf, isChanged, limitDice, MAX_PARTS, moveRow, newRow, partsOf, placesOf, rowsOf, stepOf, summaryOf, whyFixed } from '../playground/src/edit.ts';
import type { EditStep, Row } from '../playground/src/edit.ts';
import { decodeHash, DEFAULT_STATE, encodeHash } from '../playground/src/state.ts';
import type { Source, State } from '../playground/src/state.ts';

const notations = { roll20, obsidiandiceroller, rpgdiceroller, basic, fvtt, avrae, rollem, narrative: narrativeDice };
const tools = { createEngine, DiceError, isName, isNarrative, notations, random };
const answer = answerWith(tools);
const page = { version: '1', defaults: DEFAULT_LIMITS };
const state = (change: Partial<State> = {}): State => ({ ...DEFAULT_STATE, dicerollerDefaults: {}, limits: {}, ...change });

function rolled(of: State, source: Source = 3): Outcome {
  const got = answer({ kind: 'roll', state: of, source });
  assert.ok(got.kind === 'outcome', JSON.stringify(got));
  return got.outcome;
}

function opened(of: State, outcome: Outcome = rolled(of)): Row[] {
  const got = answer({ kind: 'edit', state: of, outcome });
  assert.ok(got.kind === 'parts', JSON.stringify(got));
  return rowsOf(got.parts);
}

function previewed(of: State, rows: readonly Row[], redistribute: Redistribute = 'samePart'): PartPreview[] {
  const got = answer({ kind: 'preview', state: of, parts: partsOf(rows), redistribute });
  assert.ok(got.kind === 'preview', JSON.stringify(got));
  return got.preview;
}

function applied(of: State, rows: readonly Row[], redistribute: Redistribute = 'samePart', source: Source = 9): Outcome {
  const got = answer({ kind: 'rollParts', state: of, parts: partsOf(rows), redistribute, source });
  assert.ok(got.kind === 'outcome', JSON.stringify(got));
  return got.outcome;
}

const change = (rows: readonly Row[], index: number, to: Partial<Row>): Row[] => rows.map((row, i) => (i === index ? { ...row, ...to } : row));
/** The dice as the screen shows them. */
const shown = (preview: readonly PartPreview[]): string[] => preview.map(({ dice }, row) => dice.map((die) => `${faceOf(die)} ${fateOf(die, row, false)}`).join(', '));

test('the die of an explosion becomes the new d6, and nothing is rolled', () => {
  const of = state({ formula: '3d6!+5' });
  const rows = [...change(opened(of), 0, { text: '3d6' }), { ...newRow(), text: '1d6' }];
  assert.deepEqual(shown(previewed(of, rows)), ['3 stays, 5 stays, 6 stays, 2 is discarded', '', '? will be rolled']);
  const preview = previewed(of, rows, 'removed');
  assert.deepEqual(shown(preview), ['3 stays, 5 stays, 6 stays', '', '2 comes from part 1']);
  assert.deepEqual(summaryOf(preview), { text: 'No die will be rolled, 1 die moves.', action: 'Apply' });
  assert.equal(applied(of, rows, 'removed').text, '3d6+5+1d6 = [3, 5, 6]+5+[2] = 21');
});

test('a line that was removed keeps its text and frees its dice, and an added line with no text counts for nothing', () => {
  const of = state({ formula: '2d6+1d6' });
  const rows = change(opened(of), 0, { removed: true });
  assert.equal(rows[0].text, '2d6');
  assert.equal(partsOf(rows)[0].text, '');
  assert.equal(applied(of, [...rows, newRow()]).text, '1d6 = [6] = 6');
  assert.equal(isChanged(rows), true);
  assert.equal(isChanged(change(rows, 0, { removed: false })), false);
  assert.equal(isChanged([...opened(of), newRow()]), false);
  assert.equal(isChanged(change(opened(of), 1, { op: '-' })), true);
});

test('a part can be put before the first one and in the middle, and the dice of the others stay with them', () => {
  const of = state({ formula: '2d6-1d8' });
  const [one, two] = opened(of);
  const rows = [{ ...newRow(), text: '1d4' }, { ...one, text: '1d6' }, { ...newRow(), op: '-' as const, text: '1d6' }, { ...two, out: new Set([0]) }];
  const preview = previewed(of, rows, 'removed');
  assert.deepEqual(shown(preview), ['? will be rolled', '3 stays', '5 comes from part 2', '? will be rolled, 7 is discarded']);
  // A die that is pressed is found by the line where it is now.
  assert.deepEqual(placesOf(rows, preview), [[null], [{ row: 1, index: 0 }], [{ row: 1, index: 1 }], [null, { row: 3, index: 0 }]]);
  const outcome = applied(of, rows, 'removed');
  assert.match(outcome.text, /^1d4\+1d6-1d6-1d8 = \[\d\]\+\[3\]-\[5\]-\[\d\] = /);
  const step = stepOf(rows, 'removed', 9);
  assert.deepEqual(step.out, [[1, 0]]);
  const code = codeFor({ state: of, source: 3, steps: [step], text: outcome.text, names: new Map(), tables: new Map() });
  assert.equal(run(code), outcome.text);
});

test('a part that moves takes its dice along, and nothing is rolled', () => {
  const of = state({ formula: '3d6!-1d8+attack', names: 'attack = 1d20+5' });
  const start = opened(of);
  assert.deepEqual(moveRow(start, 0, -1), start, 'the first one does not go up');
  assert.deepEqual(moveRow(start, 2, 1), start, 'the last one does not go down');
  const rows = moveRow(moveRow(start, 2, -1), 0, 1);
  assert.deepEqual(rows.map((row) => row.text), ['attack', '3d6!', '1d8']);
  assert.equal(isChanged(rows), true);
  assert.equal(isChanged(moveRow(moveRow(rows, 0, 1), 1, 1)), false, 'back where it was');
  for (const redistribute of ['none', 'samePart', 'removed'] as const) {
    const preview = previewed(of, rows, redistribute);
    assert.ok(preview.every((part) => part.dice.every((die) => die.state === 'kept')), redistribute);
    // An empty list of numbers fails if any die is rolled.
    const outcome = applied(of, rows, redistribute, []);
    assert.equal(outcome.total, rolled(of).total);
    assert.equal(outcome.formula, 'attack+3d6!-1d8');
  }
  const step = stepOf(rows, 'none', 9);
  assert.deepEqual(step.list, [{ from: 2 }, { from: 0 }, { from: 1 }]);
  const names = parseNames(of.names, of.notation, tools).names;
  const text = applied(of, rows, 'none').text;
  assert.equal(run(codeFor({ state: of, source: 3, steps: [step], text, names, tables: new Map() })), text);
  // 'all' gives the dice in the order they were rolled, to the parts in their new order.
  const swap = state({ formula: '1d6+2d6' });
  assert.equal(applied(swap, moveRow(opened(swap), 0, 1), 'all', []).text, '2d6+1d6 = [3, 5]+[6] = 14');
});

test('a die that is pressed leaves, and it is the one of that place, even when another has the same face', () => {
  const of = state({ formula: '2g1y', notation: 'narrative' });
  const first = rolled(of);
  // Two dice of a kind with the same face: they have no number to tell them apart.
  const same = opened(of, { ...first, draws: [0.5, 0.5, 0.9] });
  const rows = change(same, 0, { out: new Set([1]) });
  const preview = previewed(of, rows);
  const places = placesOf(rows, preview)[0];
  const at = preview[0].dice.findIndex((die) => die.state === 'discarded');
  assert.deepEqual(places[at], { row: 0, index: 1 });
  assert.deepEqual(places.filter((place) => place !== null).map((place) => place.index).sort(), [0, 1, 2]);
  assert.equal(places.filter((place) => place === null).length, 1, 'the new die has no place');
  assert.equal(fateOf(preview[0].dice[at], 0, true), 'taken out');
});

test('the place of each die of a large roll is found in a moment, and is the one of that die', () => {
  const of = state({ formula: '9999d6', notation: 'rpgdiceroller' });
  const rows = opened(of);
  const out = new Set([0, 7, 9998]);
  const preview = previewed(of, change(rows, 0, { out }));
  const start = performance.now();
  const [places] = placesOf(change(rows, 0, { out }), preview);
  // It took 1.8 s or more when it looked for each die from the first one.
  assert.ok(performance.now() - start < 500, `${performance.now() - start} ms`);
  const found = places.flatMap((place) => (place === null ? [] : [place.index]));
  assert.deepEqual([...found].sort((a, b) => a - b), Array.from({ length: 9999 }, (_, i) => i));
  preview[0].dice.forEach((die, i) => {
    const place = places[i];
    if (die.from === null || place === null) return;
    assert.deepEqual(rows[0].part?.dice?.[place.index].thrownIds, die.thrownIds);
    assert.equal(out.has(place.index), die.state === 'discarded');
  });
});

test('a die that was an explosion has no place of its own, and the screen says why, and it leaves with its first die', () => {
  const of = state({ formula: '3d6!', notation: 'obsidiandiceroller' });
  const outcome = [...Array(50).keys()].map((seed) => rolled(of, seed)).find(({ dice }) => dice.length === 4);
  assert.ok(outcome);
  const rows = change(opened(of, outcome), 0, { text: '4d6' });
  const preview = previewed(of, rows, 'all');
  const [places] = placesOf(rows, preview);
  const why = preview[0].dice.map((die, i) => whyFixed(die, places[i]));
  assert.equal(why.filter((text) => text.startsWith('It is an explosion of another die')).length, 1);
  assert.equal(why.filter((text) => text === '').length, 3);
  const first = rows[0].part?.dice?.findIndex(({ explosions }) => explosions.length > 0) ?? -1;
  const without = previewed(of, change(rows, 0, { out: new Set([first]) }), 'all');
  assert.equal(without[0].dice.filter(({ state: fate }) => fate === 'new').length, 2);
});

test('what a die shows: its last face, its explosions, and symbols', () => {
  const of = state({ formula: '3d6!+5' });
  assert.equal(faceOf(previewed(of, opened(of))[0].dice[2]), '6! 2');
  const narrative = state({ formula: '2g1y', notation: 'narrative' });
  const blank = previewed(narrative, opened(narrative, rolled(narrative, [0, 0.5, 0.9])))[0].dice[0];
  assert.equal(faceOf(blank), 'blank');
  assert.equal(fateOf({ ...blank, state: 'moved', from: 0 }, 0, false), 'takes another place in this part');
});

test('a saved formula in a part that changed is only known when it is rolled, and the summary says so', () => {
  const of = state({ formula: 'attack+2', names: 'attack = 1d20+5' });
  const same = change(opened(of), 1, { text: '3' });
  assert.equal(summaryOf(previewed(of, same)).action, 'Apply');
  const more = summaryOf(previewed(of, change(same, 0, { text: 'attack+1d4' })));
  assert.deepEqual(more, { text: '1 die will be rolled, 1 die is discarded. Some dice are only known when it is rolled.', action: 'Roll what is missing' });
  assert.equal(summaryOf(previewed(of, change(same, 0, { text: 'attack*2' }))).text, '1 die is discarded. Some dice are only known when it is rolled.');
});

test('the Worker says which part is wrong, and why a roll cannot be edited', () => {
  const of = state({ formula: '3d6' });
  const rows = [...opened(of), { ...newRow(), text: '3d' }];
  for (const kind of ['preview', 'rollParts'] as const) {
    const got = answer({ kind, state: of, parts: partsOf(rows), redistribute: 'none', source: 1 });
    assert.ok(got.kind === 'mistake');
    assert.equal(got.error.code, 'part');
    assert.equal((got.error.vars as { index: number }).index, 2);
  }
  const average = state({ formula: '3d6', average: true });
  const refused = answer({ kind: 'edit', state: average, outcome: rolled(average) });
  assert.ok(refused.kind === 'error');
  assert.equal(refused.name, 'TypeError');
  assert.match(refused.message, /average/);
  assert.equal(answer({ kind: 'roll', state: state({ formula: '3d' }), source: 1 }).kind, 'failure');
});

test('a roll keeps its own limits and defaults while it is edited', () => {
  const limited = state({ formula: '1d6+1', limits: { dice: 2 } });
  const got = answer({ kind: 'rollParts', state: limited, parts: partsOf(change(opened(limited), 0, { text: '3d6' })), redistribute: 'none', source: 1 });
  assert.equal(got.kind, 'mistake');
  const defaults = state({ formula: 'd+1', notation: 'obsidiandiceroller', dicerollerDefaults: { faces: 20 } });
  assert.equal(previewed(defaults, opened(defaults))[0].dice[0].die, 'd20');
});

test('Safeguard S40: the screen edits at most 100 parts, and shows at most 100 of their dice', () => {
  assert.equal(MAX_PARTS, 100);
  const of = state({ formula: '60d6+60d6+1d6' });
  assert.deepEqual(limitDice(previewed(of, opened(of))), { shown: [60, 40, 0], hidden: 21 });
  const editor = readFileSync(new URL('../playground/src/editor.ts', import.meta.url), 'utf8');
  assert.match(editor, /if \(parts\.length > MAX_PARTS\) \{/);
  assert.match(editor, /rows\.length >= MAX_PARTS/);
  assert.match(editor, /limitDice\(shown\)/);
});

test('the link of an edited roll has its random numbers, and gives the same roll', () => {
  const of = state({ formula: '3d6!+5' });
  const edited = applied(of, change(opened(of), 0, { text: '5d6!' }));
  const hash = encodeHash(state({ formula: edited.formula }), edited.draws, page.version, DEFAULT_LIMITS);
  assert.match(hash, /&d=0\.\d+,/);
  assert.doesNotMatch(hash, /&s=/);
  const back = decodeHash(`#${hash}`, page);
  assert.deepEqual(back.warnings, []);
  assert.deepEqual(back.source, edited.draws);
  assert.equal(rolled(back.state, back.source!).text, edited.text);
  // A roll with no dice has no numbers.
  assert.deepEqual(decodeHash('#v=1&f=NQ&d=', page).source, []);
  for (const bad of ['0.5,2', '-0.1', 'x', '0.5,', '1']) {
    const read = decodeHash(`#v=1&f=NQ&d=${bad}`, page);
    assert.equal(read.source, null, bad);
    assert.match(read.warnings[0], /dice of the link could not be read/);
  }
});

/** Runs the code of the Code panel with the package of the test, and gives the text of its result. */
function run(code: string): string {
  const body = code.replace(/^import .*$/gm, '');
  return (new Function('createEngine', 'random', ...Object.keys(notations), `${body}\nreturn outcome.text;`) as (...given: unknown[]) => string)(createEngine, random, ...Object.values(notations));
}

test('the code of a roll that was edited twice gives the same result', () => {
  const first = state({ formula: '3d6!-attack+[[Loot]]', names: 'attack = 1d4+1', tables: 'Loot\n1d6+1' });
  let outcome = rolled(first);
  const steps: EditStep[] = [];
  const edit = (redistribute: Redistribute, source: number, how: (rows: Row[]) => Row[]): void => {
    const rows = how(opened(first, outcome));
    outcome = applied(first, rows, redistribute, source);
    steps.push(stepOf(rows, redistribute, source));
  };
  edit('removed', 11, (rows) => [...change(change(rows, 0, { text: '3d6', out: new Set([1]) }), 1, { op: '+' }), { ...newRow(), op: '-', text: '1d6' }, newRow()]);
  edit('all', 12, (rows) => [...change(rows, 1, { removed: true }), { ...newRow(), text: '2d8' }]);
  assert.deepEqual(steps[0].out, [[0, 1]]);
  assert.deepEqual(steps[0].list, [{ from: 0, text: '3d6' }, { from: 1, op: '+' }, { from: 2 }, { from: null, op: '-', text: '1d6' }]);
  const { names } = parseNames(first.names, first.notation, tools);
  const { tables } = parseTables(first.tables);
  const code = codeFor({ state: first, source: 3, steps, text: outcome.text, names, tables });
  assert.equal(run(code), outcome.text);
  assert.ok(code.includes('parts[0].dice[1].out = true;'));
  // A roll that came from a link begins from its numbers.
  const link = codeFor({ state: state({ formula: '1d6' }), source: [0.5], text: '1d6 = [4] = 4', names: new Map(), tables: new Map() });
  assert.ok(link.includes('random: random.sequence([0.5]),'));
  assert.equal(run(link), '1d6 = [4] = 4');
});

test('Safeguard S60: the Code panel writes the text of a part as the literal of JSON.stringify', () => {
  const text = '1d6[`"${x}\n</script>\u2028]';
  const step = stepOf([{ ...newRow(), text }], 'none', 1);
  const code = codeFor({ state: state(), source: 1, steps: [step], text: '', names: new Map(), tables: new Map() });
  assert.ok(code.includes(`{ text: ${JSON.stringify(text).replace(/\u2028/g, '\\u2028')} }`));
  assert.ok(!code.includes('\u2028'));
});

test('the parts go to the Worker and back as plain data', () => {
  const of = state({ formula: '3d6!+attack', names: 'attack = 1d20' });
  const parts = structuredClone(partsOf(change(opened(of), 0, { out: new Set([0]) }))) as RollPart[];
  assert.equal(parts[0].dice?.[0].out, true);
  assert.equal(answer({ kind: 'preview', state: of, parts, redistribute: 'none' }).kind, 'preview');
});
