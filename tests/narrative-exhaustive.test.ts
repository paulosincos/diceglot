/**
 * No formula that the Roll20 or the Dice Roller notation reads may become
 * narrative dice. A narrative formula is made of the letters of the dice, so
 * every text of a few characters from that alphabet is tried against `isNarrative`
 * and against the two parsers.
 *
 * By default the test tries every text of up to 3 characters of the whole
 * alphabet, and of 4 characters of a smaller one: a few seconds. Set
 * `NARRATIVE_FULL=1` to try every text of up to 4 characters of the whole
 * alphabet (about 2.9 million, a minute or so).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { functionsOf } from '../src/evaluator/index.ts';
import { isNarrative, readFormula } from '../src/index.ts';
import { modifiersOf } from '../src/modifiers/registry.ts';
import { parseNarrative } from '../src/narrative/parser.ts';
import type { Notation } from '../src/index.ts';

/** The letters and words of the dice, in both cases, and the other characters the notations treat as dice: `d`, `S`, `F`, digits and a space. */
const ALPHABET = [...'GgAaYyPpRrCcBbSsKkWwFfoOiIlLdD0123456789 '];
/** A smaller alphabet, for the 4-character texts of the quick run: the dice that matter most, a digit and the space. */
const SMALL = [...'gaypdbskwfSF1 0oil'];

const FULL = process.env.NARRATIVE_FULL === '1';

/** The plan's expression, as it is written there (`sb` also reads as an `s` and a `b`). */
const PLAN = /^(?:\d*(?:pro|diff|boo|blk|sb|[GgAaYyPpRrCcBbSsKkWwFf])(?: ?\d*(?:pro|diff|boo|blk|sb|[GgAaYyPpRrCcBbSsKkWwFf]|[Dd]))+|\d+(?:pro|diff|boo|blk|sb|[GgAaYyPpRrCcBbSsKkWwFf]))$/;

const functions = functionsOf({});
const modifiers = modifiersOf({});

/** Does a parser read the text as something else than a name? A name is for the program to tell apart. */
function readsAsFormula(text: string, notation: Notation): boolean {
  try {
    return readFormula(text, notation, functions, modifiers).node.type !== 'name';
  } catch {
    return false;
  }
}

interface Found {
  texts: number;
  narrative: number;
  /** Narrative dice by `isNarrative`, and read as a formula by one of the two parsers. */
  readByNotations: string[];
  /** The text where `isNarrative` and the narrative parser disagree. */
  readerDiffers: string[];
  /** The text where `isNarrative` and the expression of `docs/syntax.md` disagree. */
  planDiffers: string[];
}

function search(alphabet: readonly string[], length: number, found: Found): void {
  const visit = (text: string): void => {
    found.texts++;
    const narrative = isNarrative(text);
    if (narrative !== PLAN.test(text)) found.planDiffers.push(text);
    let reads = true;
    try {
      parseNarrative(text);
    } catch {
      reads = false;
    }
    if (narrative !== reads) found.readerDiffers.push(text);
    if (!narrative) return;
    found.narrative++;
    for (const notation of ['roll20', 'diceroller'] as const) {
      if (readsAsFormula(text, notation)) found.readByNotations.push(`${notation}: ${text}`);
    }
  };
  const walk = (prefix: string, left: number): void => {
    if (prefix !== '') visit(prefix);
    if (left === 0) return;
    for (const c of alphabet) walk(prefix + c, left - 1);
  };
  walk('', length);
}

const empty = (): Found => ({ texts: 0, narrative: 0, readByNotations: [], readerDiffers: [], planDiffers: [] });

/** Every text of the whole alphabet that the run covers, searched once for all the tests. */
const all = empty();
search(ALPHABET, FULL ? 4 : 3, all);

test('no narrative text of the whole alphabet is a formula for the Roll20 or the Dice Roller notation', () => {
  assert.ok(all.texts > 70_000, `only ${all.texts} texts were tried`);
  assert.ok(all.narrative > 10_000, `only ${all.narrative} were narrative`);
  assert.deepEqual(all.readByNotations, []);
});

test('the same holds for the 4-character texts of the small alphabet', { skip: FULL }, () => {
  const found = empty();
  search(SMALL, 4, found);
  assert.ok(found.texts >= SMALL.length ** 4, `${found.texts} texts`);
  assert.ok(found.narrative > 1_000);
  assert.deepEqual(found.readByNotations, []);
});

test('isNarrative and the narrative reader agree on every one of those texts', () => {
  assert.deepEqual(all.readerDiffers, []);
});

test('isNarrative is the expression of `docs/syntax.md`, but for a lone sb, which is one die and so needs its number', () => {
  assert.deepEqual(all.planDiffers, ['sb']);
});

test('a long text that cannot be narrative is refused quickly, whatever its shape', () => {
  // Every `sb` can be read as one die or as two, and a match that tried both would take forever.
  const started = Date.now();
  for (const text of ['sb'.repeat(5000) + '!', 'sb'.repeat(5000) + 'x1', 's'.repeat(5000) + 'b!', '1'.repeat(20000) + '!', 'g1'.repeat(10000) + '+', 'g '.repeat(10000) + '!']) {
    assert.equal(isNarrative(text), false);
  }
  assert.equal(isNarrative('sb'.repeat(5000)), true);
  assert.equal(isNarrative('g '.repeat(5000).trim()), true);
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});

test('random texts made of dice, words, spaces and digits: the expression, the plan and the reader agree', () => {
  // A small generator with a fixed seed: the same texts every run.
  let seed = 12345;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pieces = ['g', 'y', 'p', 'd', 'pro', 'diff', 'boo', 'blk', 'sb', 's', 'b', 'k', 'l', 'o', 'S', 'B', 'w', '1', '23', ' ', ' ', '0', 'D'];
  for (let n = 0; n < 20000; n++) {
    let text = '';
    const parts = 1 + Math.floor(next() * 8);
    for (let k = 0; k < parts; k++) text += pieces[Math.floor(next() * pieces.length)];
    const narrative = isNarrative(text);
    let reads = true;
    try {
      parseNarrative(text);
    } catch {
      reads = false;
    }
    assert.equal(narrative, reads, JSON.stringify(text));
    // The expression of `docs/syntax.md` only differs where `sb` stands alone.
    if (text !== 'sb') assert.equal(narrative, PLAN.test(text), JSON.stringify(text));
  }
});
