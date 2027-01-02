/**
 * Editing a roll over thousands of formulas of three notations, with names, tables, functions and modifiers:
 *
 * - the parts of a result, with no change, give the same result again, and take no random number;
 * - after any change, in each of the four modes, the roll does what `preview` said, no die is used twice, a die only goes
 *   where the mode lets it, and the program is asked only for the dice that are missing;
 * - `rollAsync`, a `rollDice` that answers null and a replay of `draws` give the same roll;
 * - the result of an edited roll can be edited again;
 * - when a number of the program changed, an old die shows a face that fell on a die of its type, and keeps its number;
 * - when that number says nothing about the dice, they all stay, in a part with dice of many types too;
 * - the same rules hold for a notation that reads a whole sum as one call, where only the first parts can keep their dice.
 *
 * `FUZZ_COUNT` and `FUZZ_SEED` in the environment make a bigger run, with other formulas.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { ALL, createEngine, plain, random, withDefaults } from './all.ts';
import type { DiceConfig, DiceEngine, DieRequest, Notation, Outcome, PartDie, PreviewDie, Redistribute, Resolved, RollFunction, RollPart, TableSource } from './all.ts';
import { DiceError } from './all.ts';
import { EXTENDED, functions, generate, modifiers, numbers, resolve, table } from './formulas.ts';
import { unnamed } from './helpers.ts';
import { beside, sharesCall, together, whole } from './whole.ts';

interface Case {
  id: string;
  formula: string;
  config: DiceConfig;
  seed: number;
}

const MODES: readonly Redistribute[] = ['none', 'samePart', 'removed', 'all'];

const generated = (count: number, seed: number): Case[] =>
  generate(count, seed)
    .filter((made) => !made.average)
    .map(({ notation, formula, defaults }, i) => ({ id: `${notation} ${JSON.stringify(formula)}`, formula, config: { notation: withDefaults(notation, defaults), resolve, table }, seed: i + 1 }));

function extended(): Case[] {
  const added: DiceConfig = { functions: { add: functions }, modifiers: { add: modifiers } };
  return EXTENDED.flatMap((formula, i) => [1, 2, 3].map((n) => ({ id: `extensions ${JSON.stringify(formula)}`, formula, config: added, seed: 1000 * n + i })));
}

const CASES = [...generated(Number(process.env.FUZZ_COUNT ?? 3000), Number(process.env.FUZZ_SEED ?? 20261222)), ...extended()];

interface Rolled extends Case {
  engine: DiceEngine;
  outcome: Outcome;
  /** As a program gets them from where it kept them. */
  parts: RollPart[];
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Every case that rolls, with its parts. A case that does not roll, or that `edit` refuses, is counted. */
const refused = new Map<string, string[]>();
const ROLLED: Rolled[] = CASES.flatMap((one) => {
  const engine = createEngine({ ...one.config, random: numbers(one.seed) });
  // `tryRoll` does not throw for a formula, so an exception here is a crash of the engine, and nothing catches it.
  const got = engine.tryRoll(one.formula);
  if (!got.ok) return [];
  try {
    return { ...one, engine, outcome: got, parts: copy(engine.edit(got)) };
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    refused.set(e.message, [...(refused.get(e.message) ?? []), one.id]);
    return [];
  }
});

/** A source for a roll that must not need one. */
const NONE = (): number => {
  throw new Error('a die was rolled');
};

/** What a roll of the same parts must give again. The text of the formula may have lost some spaces. */
const essence = (outcome: Outcome): object => {
  const { value, total, draws, notes, successes, dice, symbols } = outcome as Outcome & Record<string, unknown>;
  return { value, total, draws, notes, successes, symbols, dice: (dice as Outcome['dice']).map((die) => ({ ...die, reused: null })) };
};

test('edit takes the results of the fuzz: only a few cannot be told in parts', () => {
  const count = [...refused.values()].reduce((sum, ids) => sum + ids.length, 0);
  assert.ok(ROLLED.length > 1500, `only ${ROLLED.length} results`);
  assert.ok(count < ROLLED.length / 50, `${count} refused: ${JSON.stringify([...refused].map(([why, ids]) => [why, ids.length, ids.slice(0, 3)]))}`);
});

/** Runs a check over every result, and tells how many of them fail with the first ones. */
async function every(check: (one: Rolled) => void | Promise<void>): Promise<void> {
  const wrong: string[] = [];
  for (const one of ROLLED) {
    try {
      await check(one);
    } catch (e) {
      wrong.push(`${one.id}, seed ${one.seed}: ${(e as Error).message}`);
    }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${ROLLED.length} are wrong:\n${wrong.slice(0, 8).map((text) => text.slice(0, 900)).join('\n\n')}`);
}

for (const redistribute of MODES) {
  test(`with no change, the parts give the same result and roll nothing (${redistribute})`, async () => {
    await every(({ id, engine, outcome, parts, seed }) => {
      const again = engine.roll(parts, { random: NONE, redistribute });
      assert.deepEqual(essence(again), essence(outcome), `${id}, seed ${seed}`);
      assert.ok(again.dice.every((die) => die.reused), id);
      for (const part of engine.preview(parts, { redistribute })) assert.ok(part.dice.every((die) => die.state === 'kept') && !part.unknown, id);
    });
  });
}

// Changes

/** New texts for a part, by notation. */
const TEXTS: Record<string, readonly string[]> = {
  plain: ['1d6', '3d6', '2d6!', '4d6kh3', '2d8', '1d20', '2d6r1', '3d6!!', '4dF', '7', '(2d6+1)*2', '{2d6,1d8}kh1', 'floor(2d6/2)', '-2d6', '2d6+1d8-1', ''],
  obsidiandiceroller: ['1d6', '3d6', '2d6!', '4d6kh3', '2d8', '1d20', '2d6r=1', '3d6!!', '4dF', 'd66%', '2d10', '7', '(2d6+1)*2', 'floor(2d6/2)', '-2d6', '2d6+1d8-1', ''],
  signs: ['2g1y', '1g', '3o2r', 'ggy', '4g2o4r', '2y', 'oo', ''],
};

/** Changes a list, the way a person does: another text, another count, another sign, a part in or out, a die taken out. */
function change(parts: readonly RollPart[], next: () => number): RollPart[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const list = copy(parts) as RollPart[];
  const texts = TEXTS[parts[0].rolled?.notation ?? 'plain'];
  for (let n = 1 + Math.floor(next() * 3); n > 0; n--) {
    const at = Math.floor(next() * list.length);
    const what = next();
    const part = list[at] as RollPart | undefined;
    if (!part || what < 0.2) list.splice(at, 0, { op: pick(['+', '-', undefined]), text: pick(texts) });
    else if (what < 0.45) part.text = pick(texts);
    else if (what < 0.65) part.text = part.text.replace(/\d+(?=d)/, String(1 + Math.floor(next() * 5)));
    else if (what < 0.75) part.op = part.op === '-' ? '+' : '-';
    else if (what < 0.85) list.splice(at, 1);
    else if (part.dice?.length) (pick(part.dice) as PartDie).out = true;
  }
  if (parts[0].rolled?.notation === 'signs') for (const part of list) part.op = '+';
  return copy(list);
}

/** The faces of a die with its explosions, in an order that does not matter. */
const facesOf = ({ rolls, explosions }: Pick<PreviewDie, 'rolls' | 'explosions'>): string => JSON.stringify([rolls, ...explosions.map((one) => one.rolls)]);

const tally = { edits: 0, failed: 0, kept: 0, moved: 0, made: 0, discarded: 0, unknown: 0 };

for (const redistribute of MODES) {
  test(`after a change, the roll does what preview said (${redistribute})`, async () => {
    let edits = 0;
    let failed = 0;
    await every(async ({ id, engine, outcome, parts, seed, config }) => {
      const list = change(parts, numbers(seed ^ 0x2545f491));
      const why = `${id}, seed ${seed}, to ${JSON.stringify(list.map((part) => [part.op, part.text, part.dice?.map((die) => die.out)]))}`;
      const before = copy(list);
      const options = { redistribute };

      // The formula may be wrong: then every way of rolling says the same.
      const checked = engine.check(list, options);
      if (!checked.ok) {
        assert.throws(() => engine.preview(list, options), DiceError, why);
        assert.throws(() => engine.roll(list, options), DiceError, why);
        failed++;
        return;
      }
      const said = engine.preview(list, options);
      assert.deepEqual(engine.preview(list, options), said, why);
      assert.deepEqual(list, before, `the list does not change: ${why}`);

      // What preview says of the dice that fell.
      const fell = list.flatMap((part) => part.dice ?? []);
      const told = said.flatMap((part) => part.dice).filter((die) => die.state !== 'new');
      const faces = (dice: readonly Pick<PreviewDie, 'rolls' | 'explosions' | 'die'>[]): string[] => dice.flatMap((die) => [die.rolls, ...die.explosions.map((one) => one.rolls)].map((rolls) => `${die.die} ${rolls.join()}`)).sort();
      assert.deepEqual(faces(told), faces(fell), `each die that fell is in one place: ${why}`);
      said.forEach((part, i) => {
        for (const die of part.dice) {
          if (die.state === 'kept' || die.state === 'discarded') assert.equal(die.from, i, why);
          if (die.state === 'moved' && redistribute === 'samePart') assert.equal(die.from, i, why);
          assert.ok(die.state !== 'moved' || redistribute !== 'none', why);
        }
      });
      if (redistribute === 'removed' || redistribute === 'all') {
        const open = new Set(said.flatMap((part) => part.dice.filter((die) => die.state === 'new').map((die) => die.die)));
        const out = new Set(list.flatMap((part) => (part.dice ?? []).filter((die) => die.out || die.term === null).map(facesOf)));
        for (const die of said.flatMap((part) => part.dice)) assert.ok(die.state !== 'discarded' || !open.has(die.die) || out.has(facesOf(die)), `a die is left and its place is rolled: ${why}`);
      }

      // A `d66%` is one die of the part, and two that are thrown: one for each digit that has more than one face.
      const thrown = ({ die }: PreviewDie): number => (/^d\d+%$/.test(die) ? [...die.slice(1, -1)].filter((digit) => digit > '1').length : 1);
      const toRoll = (list: ReturnType<DiceEngine['preview']>): number => list.reduce((sum, part) => sum + part.dice.filter((die) => die.state === 'new').reduce((all, die) => all + thrown(die), 0), 0);
      assert.ok(toRoll(said) <= toRoll(engine.preview(list, { redistribute: 'none' })), `to give the dice again never leaves more to roll: ${why}`);

      // The roll, and the same roll in the other ways.
      const next = (): (() => number) => numbers(seed ^ 0x1b873593);
      let taken = 0;
      const source = next();
      const got = engine.tryRoll(list, { ...options, random: () => (taken++, source()) });
      const asked: DieRequest[] = [];
      const rollDice = (dice: readonly DieRequest[]): null[] => {
        asked.push(...dice);
        return dice.map(() => null);
      };
      const outside = engine.tryRoll(list, { ...options, random: next(), rollDice });
      const { resolve, table } = config;
      const late = await engine.tryRollAsync(list, {
        ...options,
        random: next(),
        ...(resolve && { resolve: (name, context) => Promise.resolve(resolve(name, context) as Resolved | undefined) }),
        ...(table && { table: (target, context) => Promise.resolve(table(target, context) as TableSource | undefined) }),
      });
      // A chain of explosions with hundreds of rounds costs more steps with `rollDice`: Safeguard S34 (docs/safeguards.md) stops it, as it does with a text.
      if (got.ok && !outside.ok && outside.error.code === 'tooManySteps') return;
      assert.deepEqual(unnamed(outside), unnamed(got), `with rollDice: ${why}`);
      assert.deepEqual(unnamed(late), unnamed(got), `rollAsync: ${why}`);
      if (!got.ok) {
        failed++;
        return;
      }
      edits++;

      const ids = got.dice.flatMap((die) => die.thrownIds);
      assert.equal(new Set(ids).size, ids.length, `no die is used twice: ${why}`);
      const old = new Set(outcome.dice.flatMap((die) => die.thrownIds));
      assert.ok(!list.some((part) => part.rolled) || asked.every((die) => die.reason === 'reroll' || !old.has(die.thrownId)), `a new die has a new number: ${why}`);
      for (const die of got.dice) {
        assert.equal(typeof die.reused, 'boolean', why);
        if (die.reused) assert.ok(die.thrownIds.every((n) => old.has(n)), why);
      }
      const known = !said.some((part) => part.unknown);
      const fresh = toRoll(said);
      if (known) {
        assert.equal(asked.filter((die) => die.reason === 'throw').length, fresh, `it rolls the dice preview said: ${why}`);
        // A die with one face, or a digit with one, takes a number that changes nothing, and is not asked for.
        const oneFace = got.dice.some((die) => die.thrownIds.length === 0) || said.some((part) => part.dice.some((die) => /^d\d*[01]\d*%$/.test(die.die)));
        assert.ok(oneFace ? taken >= asked.length : taken === asked.length, `the source gives only what is missing, ${taken} and ${asked.length}: ${why}`);
      }
      const replay = engine.roll(got.formula, { notation: got.notation, random: random.sequence(got.draws) });
      assert.deepEqual([replay.value, replay.text], [got.value, got.text], `replay: ${why}`);

      // The result of an edited roll can be edited too.
      const again = copy(engine.edit(got));
      assert.deepEqual(essence(engine.roll(again, { ...options, random: NONE })), essence(got), `edited again: ${why}`);
      for (const { dice, unknown } of said) {
        if (unknown) tally.unknown++;
        for (const die of dice) tally[die.state === 'new' ? 'made' : die.state]++;
      }
    });
    tally.edits += edits;
    tally.failed += failed;
    assert.ok(edits > 1200, `only ${edits} edits rolled, ${failed} failed`);
  });
}

// A number that changed

const CHOOSING: DiceConfig = {
  notation: 'plain',
  table: () => ({ pick: (next) => ({ text: ['1', '2d6', '1d4!'][Math.floor(next() * 3)] }) }),
  functions: {
    add: {
      thrown: { args: { min: 2, max: 2 }, evaluate: ([count, sides], ctx) => ({ items: [{ value: { kind: 'number', value: 1 }, dice: ctx.throwDice(Array.from({ length: count.integer(0, 9) }, () => sides.integer(1, 9))) }] }) },
      either: { args: { min: 3, max: 3 }, evaluate: ([n, a, b]) => (n.number().value > 3 ? a : b).roll() },
    },
  },
};
const PIECES = ['1d6', '2d6!', '2d4r1', '3d6!!', '(n)d6', '(n)d6!', '1d(n)', '(m)d(n)', '2d(m)!', 'thrown(n, 6)', 'thrown(2, m)', 'either(n, 2d6, 1d4)', 'either(m, [[t]], 1d6)', '[[t]]', 'six', 'odd', 'n', '4d6>(m)', '3d6!>(n)', '(1d6)d6', '3d6r<(n)', '(n)d6!!r1', 'late', '(n)d6*late', 'tens', '(n)d6*tens', 'either(n, tens, 1d3*1d6)'];

/** The thrown dice of a part, each with its number and the faces it showed. The die of a `!!` is told apart from its explosions. */
const thrownIn = ({ dice = [] }: RollPart): { id: number; type: string; rolls: number[] }[] => dice.flatMap((die) => [die, ...die.explosions].flatMap(({ rolls, thrownIds }) => thrownIds.map((id) => ({ id, type: die.die, rolls }))));

/** Checks the numbers of the dice of a part that was rolled again: an old number is on a die with a face of the old die, and an old die has a new number only when no old one is left for it. */
function checkNumbers(before: RollPart, after: RollPart, reused: ReadonlySet<number>, why: string): number {
  const old = new Map(thrownIn(before).map((die) => [die.id, die]));
  const now = thrownIn(after);
  const used = new Set(now.map((die) => die.id));
  let left = 0;
  for (const { id, type, rolls } of now) {
    const own = old.get(id);
    if (own) {
      assert.ok(own.type === type && own.rolls.includes(rolls[0]), `the die ${id} showed ${own.rolls.join()} on a ${own.type}, and not ${rolls[0]} on a ${type}: ${why}`);
    } else if (reused.has(id)) {
      left++;
      for (const one of old.values()) assert.ok(used.has(one.id) || one.type !== type || !one.rolls.includes(rolls[0]), `the old die ${one.id} lost its number to ${id}: ${why}`);
    }
  }
  return left;
}

test('when a number changed, an old die shows a face that fell on a die of its type (Safeguard S66)', async () => {
  const next = numbers(Number(process.env.FUZZ_SEED ?? 20261222));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const engine = createEngine(CHOOSING);
  const seen = { rolled: 0, kept: 0, made: 0, numbers: 0, left: 0 };
  for (let i = Number(process.env.FUZZ_COUNT ?? 3000); i > 0; i--) {
    const formula = Array.from({ length: 1 + Math.floor(next() * 4) }, () => pick(PIECES)).reduce((text, piece) => text + pick(['*', '*', '+']) + piece);
    const at = (n: number, m: number): DiceConfig => ({
      resolve: (name) => (name === 'n' ? n : name === 'm' ? m : name === 'six' ? { formula: '2d6', notation: 'plain' } : name === 'odd' ? { formula: '2d[1,3,5]', notation: 'obsidiandiceroller' } : name === 'late' ? { formula: '3d6r=1', notation: 'obsidiandiceroller' } : name === 'tens' ? { formula: '1d36%', notation: 'obsidiandiceroller' } : undefined),
    });
    const seed = Math.floor(next() * 1e9);
    const [before, after] = [at(1 + Math.floor(next() * 7), 2 + Math.floor(next() * 6)), at(1 + Math.floor(next() * 7), 2 + Math.floor(next() * 6))];
    const first = engine.tryRoll(formula, { ...before, random: numbers(seed) });
    if (!first.ok) continue;
    const parts = copy(engine.edit(first));
    const why = `${formula}, seed ${seed}`;
    let taken = 0;
    const source = numbers(seed + 1);
    const got = engine.tryRoll(parts, { ...after, random: () => (taken++, source()) });
    const asked: DieRequest[] = [];
    const outside = engine.tryRoll(parts, { ...after, random: numbers(seed + 1), rollDice: (dice) => (asked.push(...dice), dice.map(() => null)) });
    assert.deepEqual(unnamed(outside), unnamed(got), `with rollDice: ${why}`);
    const { resolve } = after;
    const late = await engine.tryRollAsync(parts, { random: numbers(seed + 1), resolve: (name, context) => Promise.resolve(resolve?.(name, context) as Resolved | undefined) });
    assert.deepEqual(unnamed(late), unnamed(got), `rollAsync: ${why}`);
    if (!got.ok) continue;
    seen.rolled++;
    const fell = first.dice.flatMap((die) => die.rolls.map((face) => `${die.min} ${die.max} ${face}`));
    const ids = got.dice.flatMap((die) => die.thrownIds);
    assert.equal(new Set(ids).size, ids.length, `no die is used twice: ${why}`);
    const reused = new Set(got.dice.filter((die) => die.reused).flatMap((die) => die.thrownIds));
    engine.edit(got).forEach((part, at) => (seen.left += checkNumbers(parts[at], part, reused, why)));
    seen.numbers += reused.size;
    let old = 0;
    for (const die of got.dice) {
      if (!die.reused || die.thrownIds.length === 0) continue;
      for (const face of die.rolls) {
        const place = fell.indexOf(`${die.min} ${die.max} ${face}`);
        assert.ok(place >= 0, `a d${die.max} that shows ${face} did not fall: ${why}`);
        fell.splice(place, 1);
        // A `d36%` is two thrown dice.
        old += die.thrownIds.length;
      }
    }
    seen.kept += old;
    seen.made += asked.length;
    const faces = got.dice.reduce((sum, die) => sum + die.thrownIds.length * die.rolls.length, 0);
    assert.ok(asked.length <= faces && old + asked.length <= faces, `it asks for a die that it has: ${why}`);
    assert.ok(taken >= asked.length, `each new die has a number of now: ${why}`);
    const replay = engine.roll(got.formula, { ...after, random: random.sequence(got.draws) });
    assert.equal(replay.text, got.text, `replay: ${why}`);
  }
  // Only the second throw of an old die may be an old die with a new number.
  assert.ok(seen.rolled > 1000 && seen.kept > 3000 && seen.made > 3000 && seen.left < seen.numbers / 20, JSON.stringify(seen));
});

// A name or a table that changed

/** What the program knows in one roll: the names, and the cells of each table, or the error of it. */
interface Known {
  readonly names: Readonly<Record<string, Resolved | undefined>>;
  readonly tables: Readonly<Record<string, readonly Cell[] | null>>;
}
type Cell = ReturnType<TableSource['pick']>;
/** Throws two dice, and the faces of the first one are its argument, or 12 when the argument gives an error. */
const own: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate: ([arg], ctx) => {
    let sides = 12;
    try {
      sides = Math.min(20, Math.max(1, Math.abs(arg.number().value)));
    } catch {
      // The argument cannot be used, so the die is another one.
    }
    const dice = ctx.throwDice([sides, 6]);
    return { items: [{ value: { kind: 'number', value: dice[0].value + dice[1].value }, dice }] };
  },
};
/** In this notation, the same text throws other dice. */
const eights: Notation = { ...plain, name: 'eights', read: (text, context) => plain.read(text.replaceAll('d6', 'd8'), context) };
const WITH_NAMES = ['1d6', '2d20', '2d6!', 'x', 'y', '[[T]]', '[[U]]', '([[T]]+[[T]])', '([[T]]+[[U]]+1d20)', 'own(x)', 'own([[T]])', 'own([[T]]+x)', 'own(x+1d20)', 'own(x+2d6+y)', 'own(own(y+1d6)+1d8)'];

test('when a name or a table changed, and functions catch the errors, an old die shows a face that fell on its type (Safeguard S66, D117)', async () => {
  const next = numbers(Number(process.env.FUZZ_SEED ?? 20261222) + 3);
  const int = (below: number): number => Math.floor(next() * below);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)];
  const formula = (): { formula: string; notation: string } => ({ formula: pick(['1d6', '2d6', '1d4', '3', '1+']), notation: pick(['plain', 'eights']) });
  const name = (): Resolved | undefined => pick<() => Resolved | undefined>([() => 1 + int(12), formula, formula, () => undefined, () => ({ error: pick(['a', 'b']) })])();
  const cell = (): Cell => pick<() => Cell>([() => ({ text: pick(['6', '4', 'G', '1d6', '1d8', '1d6+x']) }), () => ({ text: pick(['G', '6']), formula: formula() }), () => ({ text: pick(['G', '6']), formula: formula() }), () => (int(4) === 0 ? { error: 'No row.' } : { text: '5' })])();
  const table = (): Cell[] | null => (int(8) === 0 ? null : Array.from({ length: 1 + int(3) }, cell));
  const other = ({ names, tables }: Known): Known => {
    const t = tables.T;
    return pick<() => Known>([
      () => ({ names: { ...names, x: name() }, tables }),
      () => ({ names: { ...names, x: typeof names.x === 'object' && 'formula' in names.x ? { ...names.x, notation: pick(['plain', 'eights']) } : name() }, tables }),
      () => ({ names, tables: { ...tables, T: t && [...t].reverse() } }),
      () => ({ names, tables: { ...tables, T: t && t.map((one) => ('text' in one && int(2) === 0 ? { text: one.text, formula: formula() } : one)) } }),
      () => ({ names: { ...names, y: name() }, tables: { ...tables, T: table() } }),
    ])();
  };
  const inside = ({ names, tables }: Known): { resolve: (name: string) => Resolved | undefined; table: (target: string) => TableSource | { error: string } } => ({
    resolve: (key) => names[key],
    table: (key) => {
      const cells = tables[key];
      return cells ? { pick: (random) => cells[Math.floor(random() * cells.length)] } : { error: 'No table.' };
    },
  });
  const engine = createEngine({ notation: [plain, eights], functions: { add: { own } } });
  const seen = { rolled: 0, kept: 0, made: 0, same: 0 };
  for (let i = Number(process.env.FUZZ_COUNT ?? 3000); i > 0; i--) {
    const text = Array.from({ length: 1 + int(3) }, () => pick(WITH_NAMES)).join('+');
    const before: Known = { names: { x: name(), y: name() }, tables: { T: table(), U: table() } };
    const now = int(4) === 0 ? before : other(before);
    const seed = int(1e9);
    const first = engine.tryRoll(int(2) === 0 ? text : `(${text})*1`, { ...inside(before), random: numbers(seed) });
    if (!first.ok) continue;
    let parts: RollPart[];
    try {
      parts = copy(engine.edit(first));
    } catch (error) {
      // A function caught an error after a random number was taken.
      assert.match((error as Error).message, /do not account for its random numbers/);
      continue;
    }
    const why = `${first.formula}, seed ${seed}, ${JSON.stringify([before, now])}`;
    const world = inside(now);
    const got = engine.tryRoll(parts, { ...world, random: numbers(seed + 1) });
    assert.deepEqual(unnamed(engine.tryRoll(parts, { ...world, random: numbers(seed + 1), rollDice: (dice) => dice.map(() => null) })), unnamed(got), `with rollDice: ${why}`);
    assert.deepEqual(unnamed(await engine.tryRollAsync(parts, { random: numbers(seed + 1), resolve: (key) => Promise.resolve(world.resolve(key)), table: (key) => Promise.resolve(world.table(key)) })), unnamed(got), `rollAsync: ${why}`);
    if (!got.ok) continue;
    seen.rolled++;
    const ids = got.dice.flatMap((die) => die.thrownIds);
    assert.equal(new Set(ids).size, ids.length, `no die is used twice: ${why}`);
    const fell = first.dice.flatMap((die) => die.rolls.map((face) => `${die.min} ${die.max} ${face}`));
    for (const die of got.dice) {
      seen[die.reused ? 'kept' : 'made']++;
      if (!die.reused || die.thrownIds.length === 0) continue;
      for (const face of die.rolls) {
        const place = fell.indexOf(`${die.min} ${die.max} ${face}`);
        assert.ok(place >= 0, `a d${die.max} that shows ${face} did not fall: ${why}`);
        fell.splice(place, 1);
      }
    }
    // Only a formula that failed is rolled again when nothing changed: the parts do not have it (C23).
    if (now !== before || why.includes('"1+"')) continue;
    seen.same++;
    assert.deepEqual(got.dice.map(({ rolls, thrownIds }) => [rolls, thrownIds]), first.dice.map(({ rolls, thrownIds }) => [rolls, thrownIds]), `nothing changed: ${why}`);
    assert.ok(got.dice.every((die) => die.reused), `nothing changed: ${why}`);
    assert.ok(engine.preview(parts).every((part) => part.dice.every((die) => die.state === 'kept')), `preview: ${why}`);
  }
  const count = Number(process.env.FUZZ_COUNT ?? 3000);
  assert.ok(seen.rolled > count / 2 && seen.kept > count && seen.made > count / 4 && seen.same > count / 50, JSON.stringify(seen));
});

test('when a number changed that says nothing about the dice, they all stay (Safeguard S66)', (t) => {
  const seen = { rolled: 0, types: 0, again: 0 };
  generate(Number(process.env.FUZZ_COUNT ?? 3000), Number(process.env.FUZZ_SEED ?? 20261222) + 2).forEach(({ notation, formula, defaults, average }, i) => {
    if (average) return;
    const engine = createEngine({ notation: withDefaults(notation, defaults), table });
    const at = (n: number): DiceConfig => ({ resolve: (name, context) => (name === 'n' ? n : resolve?.(name, context)) });
    // The number is read first, so every die comes after it.
    const first = engine.tryRoll(`(n+(${formula}))*1`, { ...at(1), random: numbers(i + 1) });
    if (!first.ok || first.dice.length === 0) return;
    const parts = copy(engine.edit(first));
    const { dice = [], rolled } = parts[0];
    if (rolled?.tables.length) return;
    let taken = 0;
    const source = numbers(i + 2);
    const got = engine.tryRoll(parts, { ...at(2), random: () => (taken++, source()) });
    const why = `${notation} ${formula}, seed ${i + 1}`;
    const types = new Set(dice.map((die) => die.die)).size;
    seen.rolled++;
    if (types > 1) seen.types++;
    if (taken > 0) {
      // Only when the types cannot be told, which takes a die that was thrown again.
      assert.ok(types > 1 && dice.some((die) => die.rolls.length > 1 || die.explosions.length > 0), why);
      if (got.ok) assert.ok(!got.dice.some((die) => die.reused && die.thrownIds.length > 0), why);
      seen.again++;
      return;
    }
    assert.ok(got.ok, why);
    // Two dice that show the same face may change numbers, because the face says which old die each one is.
    const faces = ({ dice }: Outcome): unknown => [dice.map((die) => [die.min, die.max, die.rolls]), dice.flatMap((die) => die.thrownIds).sort((a, b) => a - b)];
    assert.deepEqual(faces(got), faces(first), why);
    assert.ok(got.dice.every((die) => die.reused), why);
  });
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.rolled > 700 && seen.types > 250 && seen.again < seen.types / 20, JSON.stringify(seen));
});

// A sum that is one call

/** What the program has for a roll: two numbers, and the cells of its table. */
interface World {
  n: number;
  m: number;
  cells: readonly string[];
}

const SAVED: Record<string, { formula: string; notation: string }> = {
  six: { formula: '2d6', notation: 'plain' },
  odd: { formula: '2d[1,3,5]', notation: 'obsidiandiceroller' },
  burst: { formula: '2d6!', notation: 'plain' },
  mixed: { formula: '1d6+1d4', notation: 'plain' },
  tens: { formula: '1d36%', notation: 'obsidiandiceroller' },
  twice: { formula: '2d6r1', notation: 'plain' },
};
const TERMS = ['1d6', '2d6', '3d6!', '1d4', '2d4!', '1d20', '2d[1,3,5]', '1d5', '2', '(n)d6', '1d(m)', '(n)d(m)!', 'n', '[[loot]]', '1d1', ...Object.keys(SAVED)];
const CELLS = [['1', '2d6', '1d4'], ['1', '2d6', '1d4'], ['2d6', '3', '1d4']];

const inWorld = ({ n, m, cells }: World): DiceConfig => ({
  resolve: (name) => (name === 'n' ? n : name === 'm' ? m : SAVED[name]),
  table: () => ({ pick: (next) => ({ text: cells[Math.floor(next() * cells.length)] }) }),
});

/** Each face of some dice of parts, with the type of its die. */
const typed = (dice: readonly Pick<PartDie, 'die' | 'rolls' | 'explosions'>[]): string[] => dice.flatMap((die) => [die, ...die.explosions].flatMap(({ rolls }) => rolls.map((face) => `${die.die} ${face}`)));

for (const notation of [whole, together, beside]) {
  test(`a list that is one call follows the same rules (${notation.name}, Safeguard S66)`, async (t) => {
    const next = numbers(Number(process.env.FUZZ_SEED ?? 20261222) + 1);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    const formula = (): string => Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(TERMS)).reduce((text, term) => text + pick(['+', '-', ' + ']) + term);
    const engine = createEngine({ notation: [notation, ...ALL] });
    const seen = { rolled: 0, kept: 0, discarded: 0, made: 0, dropped: 0 };
    // Each list is rolled in many ways, so there are fewer of them.
    for (let i = Number(process.env.FUZZ_COUNT ?? 3000) / 3; i > 0; i--) {
      const world = (): World => ({ n: 1 + Math.floor(next() * 4), m: 2 + Math.floor(next() * 5), cells: pick(CELLS) });
      const before = world();
      const after = next() < 0.5 ? before : world();

      // Parts of one or more results, some of them changed, and new ones.
      const list: RollPart[] = [];
      for (let count = 2 + Math.floor(next() * 3); count > 0; count--) {
        const what = next();
        if (what < 0.3) {
          list.push({ op: pick(['+', '-'] as const), text: formula() });
          continue;
        }
        const parts = copy(engine.edit(engine.roll(formula(), { ...inWorld(before), random: numbers(Math.floor(next() * 1e9)) })));
        const [part] = parts;
        if (what < 0.37) part.text = formula();
        else if (what < 0.44) part.text = '';
        else if (what < 0.5 && part.dice?.length) (pick(part.dice) as PartDie).out = true;
        else if (what < 0.6) part.op = part.op === '-' ? '+' : '-';
        list.push(...parts);
      }
      // When each call is of one part only, the list is like any other.
      const texts = list.map((part) => part.text).filter((text) => text !== '');
      if (notation === beside ? !sharesCall(texts) : texts.length < 2) continue;
      const why = `${JSON.stringify(list.map(({ op, text, dice }) => [op, text, dice && typed(dice)]))}, ${JSON.stringify([before, after])}`;
      const original = copy(list);

      const said = engine.preview(list);
      assert.deepEqual(list, original, why);
      assert.ok(said.every((part) => part.unknown), why);
      assert.deepEqual(typed(said.flatMap((part) => part.dice).filter((die) => die.state !== 'new')).sort(), typed(list.flatMap((part) => part.dice ?? [])).sort(), `each die that fell is in one place: ${why}`);
      // The parts that keep their dice are the first ones, and did not change.
      const keeps = said.map((part, at) => part.text === '' || (list[at].rolled?.text === part.text && part.dice.every((die) => die.state === 'kept')));
      const end = keeps.indexOf(false) < 0 ? said.length : keeps.indexOf(false);
      said.forEach((part, at) => part.dice.forEach((die) => assert.ok(die.state === (part.text !== '' && at < end ? 'kept' : 'discarded') || die.state === 'new', why)));
      const kept = said.flatMap((part) => part.dice.filter((die) => die.state === 'kept'));

      const seed = Math.floor(next() * 1e9);
      const config = inWorld(after);
      const roll = (options: DiceConfig & { redistribute?: Redistribute } = {}): ReturnType<DiceEngine['tryRoll']> => engine.tryRoll(list, { ...config, random: numbers(seed), ...options });
      const got = roll();
      const asked: DieRequest[] = [];
      assert.deepEqual(unnamed(roll({ rollDice: (dice) => (asked.push(...dice), dice.map(() => null)) })), unnamed(got), `with rollDice: ${why}`);
      const { resolve } = config;
      const late = await engine.tryRollAsync(list, { ...config, random: numbers(seed), resolve: (name, context) => Promise.resolve(resolve?.(name, context) as Resolved | undefined) });
      assert.deepEqual(unnamed(late), unnamed(got), `rollAsync: ${why}`);
      for (const redistribute of MODES) {
        assert.deepEqual(engine.preview(list, { redistribute }), said, why);
        assert.deepEqual(unnamed(roll({ redistribute })), unnamed(got), `${redistribute}: ${why}`);
      }
      assert.ok(got.ok, why);

      const ids = got.dice.flatMap((die) => die.thrownIds);
      assert.equal(new Set(ids).size, ids.length, `no die is used twice: ${why}`);
      const old = new Set(list.flatMap((part) => part.rolled?.thrown.flat() ?? []));
      assert.ok(asked.every((die) => die.reason === 'reroll' || !old.has(die.thrownId)), `a new die has a new number: ${why}`);

      // An old die shows a face that fell on a die of its type, and that `preview` did not call discarded.
      const reused = new Set(got.dice.filter((die) => die.reused).flatMap((die) => die.thrownIds));
      const again = copy(engine.edit(got));
      const faces = typed(kept);
      const used = typed(again.flatMap((part) => part.dice ?? []).filter((die) => die.thrownIds.length > 0 && die.thrownIds.every((id) => reused.has(id))).map((die) => ({ ...die, explosions: die.explosions.filter((one) => one.thrownIds.every((id) => reused.has(id))) })));
      for (const face of used) {
        const place = faces.indexOf(face);
        assert.ok(place >= 0, `${face} did not fall on a die that stays: ${why}`);
        faces.splice(place, 1);
      }
      // With nothing else changed, and with the dice thrown in the order of the text, every one that stays is there, in its order and with its number.
      if (before === after && notation !== together) {
        const first = got.dice.slice(0, got.dice.findIndex((die) => !die.reused) >>> 0);
        const stay = kept.flatMap((die) => die.thrownIds.concat(die.explosions.flatMap((one) => one.thrownIds)));
        assert.equal(reused.size, stay.length, `every die that stays is in the result: ${why}`);
        assert.equal(first.flatMap((die) => die.thrownIds).length, stay.length, `the old dice are the first ones: ${why}`);
        if (new Set(list.flatMap((part) => part.rolled?.rollId ?? [])).size === 1) assert.deepEqual([...reused].sort((a, b) => a - b), stay.sort((a, b) => a - b), `an old die keeps its number: ${why}`);
      }

      const replay = engine.roll(got.formula, { ...config, random: random.sequence(got.draws) });
      assert.deepEqual([replay.value, replay.text], [got.value, got.text], `replay: ${why}`);
      assert.deepEqual(essence(engine.roll(again, { ...config, random: NONE })), essence(got), `edited again: ${why}`);
      seen.rolled++;
      seen.kept += used.length;
      seen.discarded += said.flatMap((part) => part.dice).filter((die) => die.state === 'discarded').length;
      seen.made += ids.length - reused.size;
      seen.dropped += faces.length;
    }
    t.diagnostic(JSON.stringify(seen));
    assert.ok(seen.rolled > 600 && seen.kept > 900 && seen.discarded > 900 && seen.made > 1500 && seen.dropped > 100, JSON.stringify(seen));
  });
}

test('the changes of the fuzz cover every state', () => {
  assert.ok(tally.kept > 5000 && tally.moved > 1000 && tally.made > 3000 && tally.discarded > 1000 && tally.unknown > 100, JSON.stringify(tally));
});
