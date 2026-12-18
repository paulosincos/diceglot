import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import type { Highlight, RollRequest } from '../src/types.ts';
import { english, resolver, rollFormula } from './helpers.ts';


/** A roll of the Roll20 reference or of its test box: the dice that came out, the total and, sometimes, the colour. */
interface Roll {
  section?: string;
  formula: string;
  dice?: [number | 'F', ...number[]][];
  value: number;
  highlight?: Highlight;
}

const parity = JSON.parse(fs.readFileSync(new URL('./fixtures/parity-roll20.json', import.meta.url), 'utf8')) as {
  documented: Roll[];
  recorded: Roll[];
  extensions: { formula: string; roll20: 'invalid' | 'cut' }[];
  refused: { formula: string; error: string }[];
  tabletop: { formula: string; error: string; char: string; pos: number }[];
};

/**
 * Formulas saved under the names of Roll20's own notation, so an extension
 * that captures something Roll20 reads would show up as a failure.
 */
const TRAPS = new Set(['d', 'kh1', 'floor', 'Roll']);
const resolve = (name: string): number | undefined => (TRAPS.has(name) ? 99 : undefined);

const shown = (formula: string): string => (formula.length > 60 ? `${formula.slice(0, 57)}... (${formula.length} chars)` : formula);

function check(roll: Roll): void {
  const queue: number[] = [];
  for (const [faces, ...values] of roll.dice ?? []) {
    for (const v of values) queue.push(faces === 'F' ? (v + 1.5) / 3 : (v - 0.5) / faces);
  }
  let next = 0;
  const random = (): number => {
    if (next >= queue.length) throw new Error(`the formula asked for draw ${next + 1} and the roll has only ${queue.length}`);
    return queue[next++];
  };
  const where = `${roll.formula} with ${JSON.stringify(roll.dice ?? [])}`;

  let outcome;
  try {
    outcome = rollFormula(roll.formula, { random, resolve });
  } catch (e) {
    throw new Error(`${where}: ${e instanceof DiceError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e)}`, { cause: e });
  }
  assert.equal(next, queue.length, `${where}: ${queue.length - next} dice were not used`);
  assert.equal(outcome.value.kind, 'number', `${where}: the result is not a number`);
  const total = outcome.value.kind === 'number' ? outcome.value.value : NaN;
  assert.ok(Math.abs(total - roll.value) <= 1e-9, `${where}: Roll20 gave ${roll.value}, we gave ${total}`);
  if (roll.highlight !== undefined) assert.equal(outcome.highlight, roll.highlight, `${where}: wrong highlight`);
}

test('the lists of the file have all their rolls', () => {
  assert.equal(parity.documented.length, 90);
  assert.equal(parity.recorded.length, 1619);
  assert.equal(parity.extensions.length, 59);
  assert.equal(parity.refused.length, 37);
  assert.equal(parity.tabletop.length, 8);
});

for (const roll of parity.documented) {
  test(`documented (${roll.section ?? ''}): ${shown(roll.formula)} = ${roll.value}`, () => check(roll));
}

// The recorded rolls are many and often random formulas, so each one is a test of its own.
parity.recorded.forEach((roll, i) => {
  test(`recorded ${i + 1}: ${shown(roll.formula)} = ${roll.value}`, () => check(roll));
});

// The extensions are ours: Roll20 refuses them or cuts them short, and here they roll.

const fields: Record<string, number | string> = { ataque: '1d20+5', dex: 3 };
const resolveFields = resolver(fields);
/** Every table gives `5`, with one use of `random`, so the extensions with a table roll. */
const table: RollRequest['table'] = () => ({ pick: (random) => (random(), { text: '5' }) });

for (const { formula, roll20 } of parity.extensions) {
  test(`extension (Roll20 ${roll20}): ${shown(formula)}`, () => {
    // A few rolls with real chance, so a face that breaks the formula has a chance to show.
    for (let i = 0; i < 20; i++) {
      assert.doesNotThrow(() => rollFormula(formula, { random: Math.random, resolve: resolveFields, table }), formula);
    }
  });
}

// What Roll20 accepts without documenting, and is an error here.

/** Is `text` the message of `code` with some values? Every placeholder matches anything. */
function isMessageOf(code: string, text: string): boolean {
  const pattern = english(code, {})
    .replace(/[.*+?^$()|[\]\\]/g, (c) => `\\${c}`)
    .replace(/\\?\{\w+\\?\}/g, '.*');
  return new RegExp(`^${pattern}$`, 's').test(text);
}

for (const { formula, error } of parity.refused) {
  test(`refused: ${shown(formula)} fails with ${error}`, () => {
    let message: string | null = null;
    try {
      rollFormula(formula, { random: Math.random, resolve: resolveFields });
    } catch (e) {
      if (!(e instanceof DiceError)) throw e;
      message = e.message;
    }
    assert.ok(message !== null, `${formula} should fail`);
    assert.ok(isMessageOf(error, message), `${formula}: expected ${error}, got "${message}"`);
  });
}

// The virtual tabletop's own features (roll queries, attributes, abilities, macros, chat commands, tables) depend on its
// characters, windows and tables, so they are outside the engine and fail where the first character is not a formula.

for (const { formula, error, char, pos } of parity.tabletop) {
  test(`tabletop: ${shown(formula)} fails with ${error} at ${pos}`, () => {
    let caught: DiceError | null = null;
    try {
      rollFormula(formula, { random: Math.random, resolve: resolveFields });
    } catch (e) {
      if (!(e instanceof DiceError)) throw e;
      caught = e;
    }
    assert.ok(caught !== null, `${formula} should fail`);
    assert.ok(isMessageOf(error, caught.message), `${formula}: expected ${error}, got "${caught.message}"`);
    assert.deepEqual(caught.detail.vars, { char, pos }, formula);
  });
}
