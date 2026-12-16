/**
 * The Dice Roller notation against what Dice Roller 11.4.2 does, recorded in
 * fixtures/parity-diceroller-source.json: the examples of its documentation, the
 * rolls its code gives where the documentation says nothing, and the places where
 * this notation chooses the documentation over the code. An `observed` row that
 * carries a `task` is not implemented yet and runs as `todo`; the task that
 * implements it takes out the `task` field and the entry of `PASSING` if it has one.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { roll } from '../src/index.ts';

/** The faces of a recorded die: a number, `"F"`, or the smallest and the largest. */
type Faces = number | 'F' | [number, number];

interface Row {
  section?: string;
  task?: string;
  formula: string;
  /** The dice that came out, in order: `[faces, value, value, ...]`. */
  dice: [Faces, ...number[]][];
  value: number;
  breakdown: string;
  notes?: string[];
  note?: string;
  reason?: string;
  diceRoller?: number | string;
}

const source = JSON.parse(readFileSync(new URL('./fixtures/parity-diceroller-source.json', import.meta.url), 'utf8')) as {
  names: Record<string, number | string>;
  documented: Row[];
  observed: Row[];
  differences: Row[];
};

/** Rows with a `task` that already pass, and stay as a guard against regressions. */
const PASSING = new Set(['3d6>1d4kh1', '1d6!>1d4', '2d6sasd', '2d20kl1', '2d20dh1']);

/** The number that makes a die of `faces` show `value`. */
function drawn(faces: Faces, value: number): number {
  if (faces === 'F') return (value + 1.5) / 3;
  if (Array.isArray(faces)) return (value - faces[0] + 0.5) / (faces[1] - faces[0] + 1);
  return (value - 0.5) / faces;
}

function check(row: Row): void {
  const queue = row.dice.flatMap(([faces, ...values]) => values.map((v) => drawn(faces, v)));
  let next = 0;
  const random = (): number => {
    if (next >= queue.length) throw new Error(`the formula asked for draw ${next + 1} and the roll has only ${queue.length}`);
    return queue[next++];
  };
  const resolve = (name: string) => {
    const found = source.names[name];
    return typeof found === 'string' ? { formula: found, notation: 'diceroller' as const } : found;
  };
  const rolled = roll(row.formula, { notation: 'diceroller', random, resolve });
  assert.ok('outcome' in rolled, `${row.formula}: ${'error' in rolled ? rolled.error.text : ''}`);
  const { outcome } = rolled;
  assert.equal(next, queue.length, `${queue.length - next} dice were not used`);
  assert.equal(outcome.value.kind, 'number');
  assert.equal((outcome.value.kind === 'number' ? outcome.value.value : NaN) + 0, row.value);
  assert.equal(outcome.breakdown, row.breakdown);
  if (row.notes) assert.deepEqual(outcome.notes.map((note) => note.text), row.notes);
}

test('the file has the rows it should', () => {
  assert.equal(source.documented.length, 57);
  assert.equal(source.observed.length, 45);
  assert.equal(source.differences.length, 17);
});

for (const row of source.documented) {
  test(`documented (${row.section ?? ''}): ${row.formula} = ${row.value}`, () => check(row));
}

for (const row of source.observed) {
  const pending = row.task !== undefined && !PASSING.has(row.formula);
  test(`observed${row.task ? ` (${row.task})` : ''}: ${row.formula} = ${row.value}`, { todo: pending }, () => check(row));
}

// Where this notation does what the documentation says and not what the code does.
for (const row of source.differences) {
  test(`differs from the code: ${row.formula} = ${row.value} (${row.reason})`, () => check(row));
}
