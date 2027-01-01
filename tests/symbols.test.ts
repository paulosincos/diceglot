/**
 * Dice of symbols: what the engine does with the tree a notation gives. The notation is `signs`, of the tests: a `sun` and
 * a `cloud` cancel out, a `star` is a sun too, a `storm` a cloud, and a star and a storm are the highlights.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, hasDiceOrCall, obsidiandiceroller, plain, random, readContext, signs, tryRoll } from './all.ts';
import type { Notation, Outcome } from './all.ts';

/** Rolls where each die shows the face at that place (from 0). `g` has 6 faces, `y` and `r` have 4. */
function shown(formula: string, ...places: number[]): Outcome {
  const letters = [...formula.matchAll(/(\d*)([gyr])/g)].flatMap(([, count, letter]) => Array<string>(Number(count || 1)).fill(letter));
  const outcome = tryRoll(formula, { notation: 'signs', random: random.sequence(places.map((at, i) => (at + 0.5) / (letters[i] === 'g' ? 6 : 4))) });
  assert.ok(outcome.ok, formula);
  return outcome;
}

const tally = ({ value }: Outcome): Record<string, number> => {
  assert.equal(value.kind, 'tally');
  return value.kind === 'tally' ? Object.fromEntries(value.items.map(({ symbol, count }) => [symbol, count])) : {};
};

test('two symbols that cancel leave only what is over of one of them', () => {
  assert.deepEqual(tally(shown('1g1r', 2, 1)), { sun: 1 });
  assert.deepEqual(tally(shown('1g1r', 1, 2)), { cloud: 1 });
  assert.deepEqual(tally(shown('1g1r', 1, 1)), {});
  // A symbol with no pair stays.
  assert.deepEqual(tally(shown('1g1r', 4, 1)), { moon: 1 });
});

test('a symbol that counts as another adds to it, and stays when that one is canceled', () => {
  assert.deepEqual(tally(shown('1y1r', 3, 0)), { sun: 1, star: 1 });
  assert.deepEqual(tally(shown('1y1r', 3, 2)), { cloud: 1, star: 1 });
  assert.deepEqual(tally(shown('1y1r', 3, 3)), { star: 1, storm: 1 });
});

test('the symbols come in the order of the notation, and the breakdown has the faces of each written die', () => {
  const outcome = shown('2g1y', 5, 4, 3);
  assert.deepEqual(Object.keys(tally(outcome)), ['sun', 'moon', 'star']);
  assert.equal(outcome.breakdown, '[2 Moon, Sun + Moon][Star]');
});

test('a blank face is a dash, and a roll of blank faces has no symbol', () => {
  const outcome = shown('2g', 0, 0);
  assert.equal(outcome.breakdown, '[–, –]');
  assert.deepEqual(tally(outcome), {});
  assert.equal(outcome.highlight, null);
});

test('the highlight is about what was rolled, before the symbols cancel', () => {
  assert.equal(shown('1y1r', 3, 0).highlight, 'max');
  assert.equal(shown('1y1r', 0, 3).highlight, 'min');
  assert.equal(shown('1y1r', 3, 3).highlight, 'mixed');
  assert.equal(shown('1y1r', 1, 1).highlight, null);
});

test('Safeguard S1: dice of symbols over the limit are refused before any is drawn', () => {
  let draws = 0;
  const source = (): number => (draws++, 0);
  const over = tryRoll('6g5y', { notation: 'signs', limits: { dice: 10 }, random: source });
  assert.deepEqual([!over.ok && over.error.code, draws], ['tooManyDice', 0]);
  assert.ok(tryRoll('5g5y', { notation: 'signs', limits: { dice: 10 }, random: source }).ok);
  assert.equal(draws, 10);
});

test('dice of symbols have no average', () => {
  const outcome = tryRoll('2g1y', { notation: 'signs', average: true });
  assert.equal(!outcome.ok && outcome.error.code, 'averageSymbols');
});

test('a saved formula of dice of symbols gives its symbols, and is no number for a sum', () => {
  const engine = createEngine({ notation: [plain, signs], resolve: () => ({ formula: '2g1y', notation: 'signs' }) });
  const alone = engine.roll('pool', { random: random.seeded(3) });
  assert.equal(alone.value.kind, 'tally');
  const sum = engine.tryRoll('pool+1');
  assert.equal(!sum.ok && sum.error.code, 'notNumber');
  // A list of them has the symbols of each one.
  const list = engine.roll('repeat(2, pool)', { random: random.seeded(3) });
  assert.deepEqual(list.value.kind === 'list' && list.value.items.map((item) => item.value.kind), ['tally', 'tally']);
});

test('only the faces are needed, and no symbol is lost: the ones that the order forgets come after it', () => {
  const coin = (more: Partial<NonNullable<Notation['symbols']>>): Notation => ({
    name: 'coin',
    read: (text, { build }) => ({ tree: build.symbols({ dice: [{ count: 3, name: 'coin', start: 0, end: 1 }], start: 0, end: text.length }) }),
    symbols: { dice: { coin: [['head'], ['tail'], ['edge']] }, ...more },
  });
  const rolled = (more: Partial<NonNullable<Notation['symbols']>>): Outcome => createEngine({ notation: coin(more) }).roll('c', { random: random.sequence([0, 0.4, 0.9]) });
  assert.equal(rolled({}).text, 'c = [head, tail, edge] = 1 head, 1 tail, 1 edge');
  assert.equal(rolled({}).highlight, null);
  assert.deepEqual(Object.keys(tally(rolled({ order: ['edge'] }))), ['edge', 'head', 'tail']);
  assert.equal(rolled({ highlight: { max: 'edge' } }).highlight, 'max');
  assert.equal(rolled({ highlight: { min: 'edge' } }).highlight, 'min');
  // A symbol that only comes from another one has its place too.
  assert.deepEqual(tally(rolled({ countsAs: [['edge', 'luck']] })), { head: 1, tail: 1, edge: 1, luck: 1 });
  // The faces are said once, so a roll can be edited with nothing more.
  const engine = createEngine({ notation: coin({}) });
  const first = engine.roll('c', { random: random.sequence([0, 0.4, 0.9]) });
  assert.equal(engine.roll(engine.edit(first)).text, first.text);
});

test('dice of symbols are dice for a table: a cell with them is rolled', () => {
  assert.ok(hasDiceOrCall(signs.read('2g1y', readContext()).tree));
});

test('the symbols of a notation are checked when the engine gets it', () => {
  const give = (symbols: unknown) => () => createEngine({ notation: { name: 'odd', read: signs.read, symbols } as never });
  assert.throws(give({ faces: {} }), /unknown key "faces"/);
  assert.throws(give({}), /\(dice\) must be an object/);
  assert.throws(give({ dice: { a: [] } }), /a list of faces for "a"/);
  assert.throws(give({ dice: { a: ['sun'] } }), /each face is a list of symbols/);
  assert.doesNotThrow(give({ dice: { a: [[]] } }));
});

test('the engine knows no game: any faces, names and pairs of a notation work', () => {
  const runes: Notation = {
    name: 'runes',
    read: (text, { build }) => ({ tree: build.symbols({ dice: [{ count: text.length, name: 'rune', start: 0, end: text.length }], start: 0, end: text.length }) }),
    symbols: { dice: { rune: [['toString'], ['fire', 'fire']], frost: [['ice']] }, highlight: { max: 'fire', min: 'ice' }, names: { fire: 'Fire' } },
  };
  const outcome = createEngine({ notation: [obsidiandiceroller, runes] }).roll('xxx', { notation: 'runes', random: random.sequence([0, 0.5, 0.5]) });
  // A symbol with no name of its own shows its id, even one that is the name of a method of every object.
  assert.equal(outcome.text, 'xxx = [toString, 2 Fire, 2 Fire] = 1 toString, 4 Fire');
  assert.equal(outcome.highlight, 'max');
});
