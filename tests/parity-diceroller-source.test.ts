/**
 * The Dice Roller notation against what Dice Roller 11.4.2 does, recorded in
 * fixtures/parity-diceroller-source.json: the examples of its documentation, the
 * rolls its code gives where the documentation says nothing, and the places where
 * this notation chooses the documentation over the code.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { tryRoll as roll } from './all.ts';

/** The faces of a recorded die: a number, `"F"`, or the smallest and the largest. */
type Faces = number | 'F' | [number, number];

interface Row {
  section?: string;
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

/** The number that makes a die of `faces` show `value`. */
function drawn(faces: Faces, value: number): number {
  if (faces === 'F') return (value + 1.5) / 3;
  if (Array.isArray(faces)) return (value - faces[0] + 0.5) / (faces[1] - faces[0] + 1);
  return (value - 0.5) / faces;
}

/** How many rows of each list ran, checked at the end. */
const ran = { documented: 0, observed: 0, differences: 0 };

function check(row: Row): void {
  const queue = row.dice.flatMap(([faces, ...values]) => values.map((v) => drawn(faces, v)));
  let next = 0;
  const random = (): number => {
    if (next >= queue.length) throw new Error(`the formula asked for draw ${next + 1} and the roll has only ${queue.length}`);
    return queue[next++];
  };
  const resolve = (name: string) => {
    const found = source.names[name];
    return typeof found === 'string' ? { formula: found, notation: 'obsidiandiceroller' as const } : found;
  };
  const rolled = roll(row.formula, { notation: 'obsidiandiceroller', random, resolve });
  assert.ok(rolled.ok, `${row.formula}: ${rolled.ok ? '' : rolled.error.text}`);
  assert.equal(next, queue.length, `${queue.length - next} dice were not used`);
  assert.equal(rolled.value.kind, 'number');
  assert.equal((rolled.value.kind === 'number' ? rolled.value.value : NaN) + 0, row.value);
  assert.equal(rolled.breakdown, row.breakdown);
  if (row.notes) assert.deepEqual(rolled.notes.map((note) => note.text), row.notes);
}

test('the file has the rows it should', () => {
  assert.equal(source.documented.length, 57);
  assert.equal(source.observed.length, 47);
  assert.equal(source.differences.length, 17);
});

for (const row of source.documented) {
  test(`documented (${row.section ?? ''}): ${row.formula} = ${row.value}`, () => {
    ran.documented++;
    check(row);
  });
}

for (const row of source.observed) {
  test(`observed: ${row.formula} = ${row.value}`, () => {
    ran.observed++;
    check(row);
  });
}

// Where this notation does what the documentation says and not what the code does.
for (const row of source.differences) {
  test(`differs from the code: ${row.formula} = ${row.value} (${row.reason})`, () => {
    ran.differences++;
    check(row);
  });
}

test('every row of every list ran', () => {
  assert.deepEqual(ran, { documented: source.documented.length, observed: source.observed.length, differences: source.differences.length });
});
