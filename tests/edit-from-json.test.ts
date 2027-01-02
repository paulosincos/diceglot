/**
 * Results and lists of parts that come from JSON, such as from a browser: what has another shape is refused with a message
 * that says so, and the work grows with the size of what comes in, and not faster (Safeguards S19 and S66).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createEngine, DiceError, obsidiandiceroller, random, rpgdiceroller } from './all.ts';
import type { DiceEngine, Outcome, PartDie, RollPart } from './all.ts';
import { itemsOf } from './helpers.ts';
import { plain } from './plain.ts';
import { signs } from './signs.ts';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const rpg = createEngine({ notation: rpgdiceroller, random: random.seeded(3) });

/** A part whose old dice have another term now, each with explosions that no seat takes: all of them wait for a place again. */
function withExplosions(heads: number, each: number): RollPart[] {
  const [part] = copy(rpg.edit(rpg.roll('1d6+0'))).filter(({ dice }) => dice?.length);
  const [die] = part.dice as PartDie[];
  // The first term keeps its die, so the dice of the second one have no term to go to, and wait.
  const gone = Array.from({ length: heads }, (_, i): PartDie => ({ ...die, id: i + 1, term: 1, thrownIds: [], explosions: Array.from({ length: each }, (__, k) => ({ id: 1e6 + i * each + k, rolls: [2], thrownIds: [] })) }));
  return [{ ...part, text: '9999d6', dice: [{ ...die, id: 0, term: 0 }, ...gone], rolled: { ...(part.rolled as NonNullable<RollPart['rolled']>), terms: ['9999d6', '1d6'] } }];
}

test('the explosions that wait for a place again are not quadratic: four times as many go over about four times the items', () => {
  const work = (heads: number): number => itemsOf(() => rpg.preview(withExplosions(heads, 18)));
  const ratio = work(1000) / work(250);
  assert.ok(ratio < 6, `${ratio.toFixed(1)} times the items`);
});

test('the dice that wait for a place are taken in the order they fell, an explosion too', () => {
  const [part] = rpg.edit(rpg.roll('2d6+0')).filter(({ dice }) => dice?.length);
  const [die] = part.dice as PartDie[];
  const first: PartDie = { ...die, id: 0, term: 0, rolls: [5], thrownIds: [] };
  // The first die of the other term exploded after the second one fell, as when a table throws the explosions a round at a time.
  const dice: PartDie[] = [
    { ...die, id: 1, rolls: [6], thrownIds: [], explosions: [{ id: 3, rolls: [1], thrownIds: [] }, { id: 6, rolls: [4], thrownIds: [] }] },
    { ...die, id: 2, rolls: [6], thrownIds: [], explosions: [{ id: 4, rolls: [2], thrownIds: [] }, { id: 5, rolls: [3], thrownIds: [] }] },
  ].map((one) => ({ ...one, term: 1 }));
  const [shown] = rpg.preview([{ ...part, text: '7d6', dice: [first, ...dice], rolled: { ...(part.rolled as NonNullable<RollPart['rolled']>), terms: ['7d6', '2d6'] } }]);
  assert.deepEqual(shown.dice.map(({ rolls }) => rolls[0]), [5, 6, 6, 1, 2, 3, 4]);
});

test('every list of a part counts in its size (Safeguard S19)', () => {
  const many = 200_001;
  const [part] = copy(rpg.edit(rpg.roll('1d6')));
  const [die] = part.dice as PartDie[];
  const rolled = part.rolled as NonNullable<RollPart['rolled']>;
  const ids = Array.from({ length: many }, (_, i) => i);
  const wrong: Record<string, RollPart> = {
    names: { ...part, rolled: { ...rolled, names: ids.map(() => ['b', 1]) } },
    tables: { ...part, rolled: { ...rolled, tables: ids.map(() => ['b', 'c']) } },
    terms: { ...part, rolled: { ...rolled, terms: ids.map(() => '1d6') } },
    faces: { ...part, rolled: { ...rolled, faces: ids.map(() => 1) } },
    thrown: { ...part, rolled: { ...rolled, thrown: [ids] } },
    'ids of a die': { ...part, dice: [{ ...die, thrownIds: ids }] },
    'ids of an explosion': { ...part, dice: [{ ...die, explosions: [{ id: 1, rolls: [1], thrownIds: ids }] }] },
  };
  for (const [name, one] of Object.entries(wrong)) {
    const result = rpg.tryRoll([one]);
    assert.equal(result.ok ? 'ok' : result.error.code, 'tooManySteps', name);
  }
});

test('the parts of a real roll cost what they did: 49 000 dice can still be edited with the limit of dice raised', () => {
  const engine = createEngine({ notation: rpgdiceroller, random: random.seeded(5), limits: { dice: 100_000, output: 1_000_000 } });
  const outcome = engine.roll('49000d6');
  assert.equal(engine.roll(copy(engine.edit(outcome))).total, outcome.total);
});

test('the names that a part read are looked up once, however many they are', () => {
  const engine = createEngine({ notation: obsidiandiceroller, resolve: () => 1, random: random.seeded(1) });
  const uses = 200;
  const parts = copy(engine.edit(engine.roll(`(1d6${'+aa'.repeat(uses)})*1`)));
  const work = (extra: number): number => {
    const [part, ...others] = copy(parts);
    const rolled = part.rolled as NonNullable<RollPart['rolled']>;
    const names = [...rolled.names, ...Array.from({ length: extra }, (): [string, number] => ['b', 1])];
    return itemsOf(() => assert.ok(engine.tryRoll([{ ...part, rolled: { ...rolled, names } }, ...others]).ok));
  };
  // Reading the list takes a few passes over it, and not one for each of the 200 names of the formula.
  const passes = (work(4_000) - work(0)) / 4_000;
  assert.ok(passes < 20, `${passes.toFixed(1)} passes over the list`);
});

const REFUSED = /^(edit takes the result of a roll\.|This result cannot be edited: )/;

test('edit refuses a result with another shape, and says so', () => {
  const engine = createEngine({ notation: obsidiandiceroller, random: random.seeded(3), resolve: () => ({ formula: '2d6', notation: 'obsidiandiceroller' }) });
  const good = copy(engine.roll('hit+3d6!+1'));
  assert.equal(engine.roll(engine.edit(good)).total, good.total);
  const wrong: Record<string, (outcome: Outcome) => unknown> = {
    'no texts': (o) => ({ ...o, texts: undefined }),
    'a text that is a number': (o) => ({ ...o, texts: [3] }),
    'a notation that is a number': (o) => ({ ...o, notation: 3 }),
    'no rollId': (o) => ({ ...o, rollId: undefined }),
    'a draw that is a text': (o) => ({ ...o, draws: ['a', ...o.draws.slice(1)] }),
    'a die that is null': (o) => ({ ...o, dice: [null, ...o.dice.slice(1)] }),
    'a die with no thrownIds': (o) => ({ ...o, dice: o.dice.map((die) => ({ ...die, thrownIds: undefined })) }),
    'a die with no rolls': (o) => ({ ...o, dice: o.dice.map((die) => ({ ...die, rolls: [] })) }),
    'a die in another place': (o) => ({ ...o, dice: [...o.dice].reverse() }),
    'a trace that is a text': (o) => ({ ...o, trace: 'a' }),
    'a node of no kind': (o) => ({ ...o, trace: { ...o.trace, kind: 'x' } }),
    'a node with no child': (o) => ({ ...o, trace: { ...o.trace, left: null } }),
    'a node with no place': (o) => ({ ...o, trace: { ...o.trace, right: { kind: 'number' } } }),
    'a die of the trace that is not in the list': (o) => ({ ...o, dice: o.dice.slice(0, 1) }),
  };
  for (const [name, change] of Object.entries(wrong)) {
    assert.throws(() => engine.edit(change(copy(good)) as Outcome), (e) => e instanceof TypeError && REFUSED.test(e.message), name);
  }
});

test('a saved text longer than any formula can be is refused, and not read again for each node', () => {
  const good = copy(rpg.roll('1d6'));
  const node = good.trace as NonNullable<Outcome['trace']>;
  const end = 20_000;
  const args = Array.from({ length: 2_000 }, () => ({ ...node, dice: [], start: 0, end }));
  const trace = { kind: 'name', name: 'x', start: 0, end: 3, value: { kind: 'number', value: 1 }, formula: { text: 0, notation: 'rpgdiceroller', root: { kind: 'group', start: 0, end, value: { kind: 'number', value: 1 }, args, targets: [], units: [] } } };
  const result = { ...good, texts: ['d'.repeat(end)], trace } as unknown as Outcome;
  // `replace` runs once for each text that is read again.
  const { replace } = String.prototype;
  let read = 0;
  try {
    String.prototype.replace = function (this: string, ...args: unknown[]) {
      read += this.length;
      return Reflect.apply(replace, this, args) as string;
    } as typeof replace;
    assert.throws(() => rpg.edit(result), (e) => e instanceof TypeError && REFUSED.test(e.message));
  } finally {
    String.prototype.replace = replace;
  }
  assert.ok(read < 10 * end, `${read} characters were read`);
});

test('a result with changes made at random is edited, or refused with a message of diceglot', () => {
  const source = random.seeded(41);
  const below = (n: number): number => Math.floor(source.next() * n);
  const values: readonly (() => unknown)[] = [() => 0, () => -1, () => 1.5, () => 1e9, () => null, () => undefined, () => '', () => 'x', () => [], () => ({}), () => true, () => '__proto__'];
  const change = (root: object): void => {
    let at = root as Record<string, unknown>;
    for (;;) {
      const keys = Object.keys(at);
      if (keys.length === 0) return;
      const key = keys[below(keys.length)];
      const inside = at[key];
      if (typeof inside === 'object' && inside !== null && source.next() < 0.85) {
        at = inside as Record<string, unknown>;
        continue;
      }
      if (source.next() < 0.2) delete at[key];
      else at[key] = values[below(values.length)]();
      return;
    }
  };
  const world = { resolve: (name: string) => (name === 'hit' ? { formula: '2d6+1', notation: 'obsidiandiceroller' } : undefined) };
  const engines: readonly (readonly [DiceEngine, readonly string[]])[] = [
    [createEngine({ notation: obsidiandiceroller, random: random.seeded(1), ...world }), ['3d6!+d66%', '2d[1,3,5]+1dS', 'hit+2d6', '(1d4)d6+1d8', '2d6u+1d1']],
    [createEngine({ notation: rpgdiceroller, random: random.seeded(2) }), ['3d6!!+1d20', 'max(2d6,1d8)+1d4', '{2d6,1d8}kh1', '4dF+1d6u']],
    [createEngine({ notation: plain, random: random.seeded(3), table: () => ({ pick: (next) => ({ text: String(Math.floor(next() * 9)) }) }) }), ['repeat(3, 2d6)', '2d6+[[T]]', '-1d6+2']],
    [createEngine({ notation: signs, random: random.seeded(4) }), ['2g1y', '3r']],
  ];
  const seen = { edited: 0, refused: 0 };
  for (const [engine, formulas] of engines) {
    for (const formula of formulas) {
      const first = engine.roll(formula);
      for (let i = 0; i < 400; i++) {
        const bad = copy<object>(first);
        for (let times = 1 + below(3); times > 0; times--) change(bad);
        const json = JSON.stringify(bad);
        try {
          engine.edit(JSON.parse(json) as Outcome);
          seen.edited++;
        } catch (e) {
          seen.refused++;
          assert.ok(e instanceof DiceError || (e instanceof TypeError && REFUSED.test(e.message)) || (e instanceof Error && /notation/.test(e.message)), `${formula}: ${String(e)}\n${json}`);
        }
      }
    }
  }
  assert.ok(seen.edited > 500 && seen.refused > 500, JSON.stringify(seen));
});

test('the numbers and the symbols of the dice of a part are checked', () => {
  const [part] = copy(rpg.edit(rpg.roll('2d6')));
  const [first, second] = part.dice as PartDie[];
  const rolled = part.rolled as NonNullable<RollPart['rolled']>;
  const wrong: [string, RollPart][] = [
    // A number this big has no next one, so new dice would all get the same.
    ...[2 ** 52 + 1, Number.MAX_SAFE_INTEGER, 1e300].map((free): [string, RollPart] => [`free ${free}`, { ...part, rolled: { ...rolled, free } }]),
    ['a number of a die', { ...part, dice: [{ ...first, thrownIds: [1e300] }, second] }],
    ['a number in thrown', { ...part, rolled: { ...rolled, thrown: [[0], [1e300]] } }],
    ['a number twice', { ...part, rolled: { ...rolled, thrown: [[0], [0]] } }],
    ['symbols that are a number', { ...part, dice: [{ ...first, symbols: 3 as never }, second] }],
    ['symbols that are not texts', { ...part, dice: [{ ...first, symbols: [3] as never }, second] }],
  ];
  for (const [what, one] of wrong) {
    for (const call of [() => rpg.preview([one]), () => rpg.tryRoll([one]), () => rpg.check([one])]) assert.throws(call, (e: unknown) => e instanceof TypeError && /^The part at 0 has /.test(e.message), what);
  }
  assert.ok(rpg.tryRoll([{ ...part, rolled: { ...rolled, free: 2 ** 52 - 10 } }]).ok);
});
