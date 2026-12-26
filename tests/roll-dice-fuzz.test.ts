/**
 * Dice from outside over thousands of formulas of three notations, with names, tables, functions and modifiers:
 *
 * - a `rollDice` that always answers null gives the roll with no `rollDice`, in `roll` and in `rollAsync`;
 * - with faces from outside, `roll` and `rollAsync` ask for the same dice and give the same result;
 * - rolling again with `outcome.draws`, and no `rollDice`, gives the same result.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, withDefaults } from './all.ts';
import type { DiceConfig, DieRequest, Resolved, TableSource, TryRollResult } from './all.ts';
import { random } from './all.ts';
import { EXTENDED, functions, generate, modifiers, numbers, resolve, table } from './formulas.ts';
import { unnamed, unnumbered } from './helpers.ts';

interface Case {
  id: string;
  formula: string;
  config: DiceConfig;
  seed: number;
}

/** Formulas made at random, with names and tables. */
function fuzz(count: number, seed: number): Case[] {
  return generate(count, seed).map(({ notation, formula, average, defaults }, i) => ({ id: `${notation} ${JSON.stringify(formula)}`, formula, config: { notation: withDefaults(notation, defaults), average, resolve, table }, seed: i + 1 }));
}

/** Formulas that call functions and modifiers of a program, with some written here that mix them with explosions and names. */
function extended(): Case[] {
  const added: DiceConfig = { functions: { add: functions }, modifiers: { add: modifiers } };
  return EXTENDED.flatMap((formula, i) => [1, 2, 3].map((n) => ({ id: `extensions ${JSON.stringify(formula)}`, formula, config: added, seed: 1000 * n + i })));
}

const CASES = [...fuzz(4500, 20261221), ...extended()];

/** The same loaders, a turn later. */
function late(config: DiceConfig): DiceConfig {
  const { resolve, table } = config;
  const out: DiceConfig = { ...config };
  if (resolve) out.resolve = (name, context) => Promise.resolve(resolve(name, context) as Resolved | undefined);
  if (table) out.table = (target, context) => Promise.resolve(table(target, context) as TableSource | undefined);
  return out;
}

/** What a roll gave, or the exception it threw. */
type Got = TryRollResult | { threw: string };
const caught = (e: unknown): Got => ({ threw: String(e) });
function now(formula: string, config: DiceConfig): Got {
  try {
    return createEngine(config).tryRoll(formula);
  } catch (e) {
    return caught(e);
  }
}
const waiting = (formula: string, config: DiceConfig): Promise<Got> => createEngine(late(config)).tryRollAsync(formula).catch(caught);

const succeeded = (got: Got): got is Extract<TryRollResult, { ok: true }> => 'ok' in got && got.ok;

test('a rollDice that always answers null gives the roll with no rollDice, in both modes, in thousands of formulas', async () => {
  let rolled = 0;
  for (const { id, formula, config, seed } of CASES) {
    const plain = now(formula, { ...config, random: numbers(seed) });
    const rollDice = (dice: readonly DieRequest[]): null[] => dice.map(() => null);
    assert.deepStrictEqual(unnumbered(now(formula, { ...config, random: numbers(seed), rollDice })), unnumbered(plain), id);
    assert.deepStrictEqual(unnumbered(await waiting(formula, { ...config, random: numbers(seed), rollDice: (dice) => Promise.resolve(rollDice(dice)) })), unnumbered(plain), `rollAsync: ${id}`);
    if (succeeded(plain) && plain.draws.length > 0) rolled++;
  }
  assert.ok(rolled > 2000, `only ${rolled} formulas rolled a die`);
});

/** A table of real dice: some of them are left to the engine. The same seed gives the same faces for the same requests. */
function hand(seed: number, share: number): { rollDice: (dice: readonly DieRequest[]) => (number | null)[]; asked: DieRequest[][]; shown: Map<number, number | null> } {
  const next = numbers(seed ^ 0x5bd1e995);
  const asked: DieRequest[][] = [];
  /** The face each die shows last; null when the engine rolled it. */
  const shown = new Map<number, number | null>();
  return {
    asked,
    shown,
    rollDice(dice) {
      asked.push([...dice]);
      return dice.map(({ thrownId, sides, min, faces }) => {
        const face = 1 + Math.floor(next() * sides);
        const answer = next() < share ? null : face;
        shown.set(thrownId, answer === null ? null : typeof faces?.[0] === 'number' ? (faces[answer - 1] as number) : min + answer - 1);
        return answer;
      });
    },
  };
}

for (const share of [0, 0.4]) {
  test(`with faces from outside (${share * 100} % left to the engine), roll and rollAsync ask for the same dice, and draws gives the roll again`, async () => {
    let rolled = 0;
    for (const { id, formula, config, seed } of CASES) {
      const a = hand(seed, share);
      const b = hand(seed, share);
      const first = now(formula, { ...config, random: numbers(seed), rollDice: a.rollDice });
      const second = await waiting(formula, { ...config, random: numbers(seed), rollDice: (dice) => Promise.resolve(b.rollDice(dice)) });
      assert.deepStrictEqual(unnamed(second), unnamed(first), id);
      assert.deepStrictEqual(b.asked, a.asked, id);
      for (const group of a.asked) {
        assert.ok(group.length > 0, id);
        assert.equal(new Set(group.map((die) => die.thrownId)).size, group.length, `no die is twice in a call: ${id}`);
      }
      // A new die has the next number, and an explosion comes from a die of the formula. A reroll is of a die that was thrown before.
      const all = a.asked.flat();
      const thrown: DieRequest[] = [];
      for (const die of all) {
        if (die.reason === 'reroll') {
          assert.deepEqual({ ...thrown[die.thrownId], reason: 'reroll' }, die, id);
          continue;
        }
        assert.equal(die.thrownId, thrown.length, id);
        if (die.reason === 'throw') assert.equal(die.from, null, id);
        else assert.ok(die.from !== null && thrown[die.from].reason === 'throw' && thrown[die.from].sides === die.sides, id);
        thrown.push(die);
      }
      if (!succeeded(first)) continue;
      const used = first.dice.flatMap((die) => die.thrownIds);
      assert.equal(new Set(used).size, used.length, `a thrown die is in one die of the result: ${id}`);
      for (const die of thrown) {
        // Out of the result: signs dice, and the explosions of `!!` that a reroll took away.
        if (used.includes(die.thrownId)) continue;
        assert.ok(typeof die.faces?.[0] === 'object' || (die.reason === 'explosion' && formula.includes('!!')), `die ${die.thrownId}: ${id}`);
      }
      for (const { rolls, thrownIds } of first.dice) {
        const faces = thrownIds.map((thrownId) => a.shown.get(thrownId) as number | null);
        // The digits of `d66%` are read together; any other die shows its faces one by one, and the last ones count.
        const digits = thrownIds.length > rolls.length ? String(rolls[0]).split('').map(Number).filter((digit) => digit > 0) : rolls.slice(rolls.length - thrownIds.length);
        if (digits.length === faces.length) faces.forEach((face, i) => assert.ok(face === null || face === digits[i], `${rolls.join()} from ${faces.join()}: ${id}`));
      }
      if (all.length > 0) rolled++;
      // A source that ends right after the last number: none is left over, and none is missing.
      const source = random.record(random.sequence(first.draws));
      assert.deepStrictEqual(unnumbered(now(formula, { ...config, random: source })), unnumbered(first), `replay: ${id}`);
      assert.equal(source.draws.length, first.draws.length, id);
      assert.ok(first.draws.length >= all.length, id);
    }
    assert.ok(rolled > 1500, `only ${rolled} formulas asked for a die`);
  });
}
