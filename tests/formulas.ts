/**
 * Formulas made at random for the tests that look at thousands of them, with the names, the tables, the functions and the
 * modifiers they use. The same seed gives the same formulas.
 */
import { random } from './all.ts';
import type { DiceConfig, DiceModifier, DicerollerDefaults, RollFunction, TableSource } from './all.ts';

export type MadeNotation = 'plain' | 'obsidiandiceroller' | 'signs';

export interface Made {
  notation: MadeNotation;
  formula: string;
  average: boolean;
  /** The count and the faces left out, in the notation of Dice Roller. */
  defaults?: DicerollerDefaults;
}

/** A source of numbers from a seed. */
export function numbers(seed: number): () => number {
  const source = random.seeded(seed, 'mulberry32');
  return () => source.next();
}

interface Maker {
  /** A whole number from `min` to `max`. */
  int(min: number, max: number): number;
  pick<T>(list: readonly T[]): T;
  chance(share: number): boolean;
}

const makerOf = (next: () => number): Maker => ({
  int: (min, max) => min + Math.floor(next() * (max - min + 1)),
  pick: (list) => list[Math.floor(next() * list.length)],
  chance: (share) => next() < share,
});

const NAMES: Readonly<Record<string, number | { formula: string; notation: string }>> = {
  dex: 3,
  half: 0.5,
  loss: -2,
  attack: { formula: '1d20+5', notation: 'plain' },
  boom: { formula: '3d6!', notation: 'plain' },
  many: { formula: 'repeat(2, 2d6)', notation: 'plain' },
  through: { formula: 'attack+dex', notation: 'plain' },
  old: { formula: '2d6r=1+1', notation: 'obsidiandiceroller' },
  omen: { formula: '2g1y', notation: 'signs' },
};
const TABLES: Readonly<Record<string, readonly string[]>> = {
  Loot: ['5', '1d6', '2d6!', 'a sword', '[[Gems]]'],
  Gems: ['1d4', '10', 'dex+1'],
};

/** The names and the tables that the formulas use. */
export const resolve: DiceConfig['resolve'] = (name) => (Object.hasOwn(NAMES, name) ? NAMES[name] : undefined);
export const table: DiceConfig['table'] = (target): TableSource | undefined => {
  const rows = Object.hasOwn(TABLES, target) ? TABLES[target] : undefined;
  return rows && { pick: (next) => ({ text: rows[Math.floor(next() * rows.length)] }) };
};

/** Functions and modifiers of a program, of every kind that can end well. */
export const functions: Readonly<Record<string, RollFunction>> = {
  twice: { args: { min: 1, max: 1 }, map: (value) => value * 2 },
  best: {
    args: { min: 2, max: 3 },
    evaluate: (args) => {
      const all = args.map((arg) => arg.roll().items[0]);
      const worth = (i: number): number => (all[i].value.kind === 'number' ? all[i].value.value : 0);
      return { items: [all[all.map((_, i) => i).reduce((a, b) => (worth(b) > worth(a) ? b : a))]], notes: ['the best'] };
    },
  },
  handful: {
    args: { min: 1, max: 1 },
    evaluate: ([count], context) => {
      let total = 0;
      for (let left = count.integer(1, 5); left > 0; left--) total += context.average ? 3.5 : context.rollDie(6);
      return total;
    },
  },
  pieces: {
    args: { min: 1, max: 1 },
    evaluate: ([arg], context) => {
      const { parts } = arg.roll();
      return parts ? { items: parts } : context.fail('no parts');
    },
  },
};
export const modifiers: Readonly<Record<string, DiceModifier>> = {
  top: {
    takes: 'number',
    required: false,
    groups: true,
    average: true,
    apply: (dice, { number }) => {
      for (const piece of [...dice.kept].sort((a, b) => b.value - a.value).slice(number ?? 1)) dice.discard(piece);
    },
  },
};

/** Formulas that call them, and sums with everything that a part has to keep. */
export const EXTENDED: readonly string[] = [
  'repeat(3,4d6!)+1d8',
  'max(2d6!,1d10r1)-3d6',
  'each(5d6!)',
  'wild(1d8!,1d6!)',
  '{4d6!,2d8r<3}kh1+floor(1d6/2)+2d6',
  'twice(2d6!p)+[[1d4!]]d6+1d6',
  '(1d4)d6!!+4dF!+4dF',
  '5d6!>(1d4)+3d8>(1d6)f1+2d6',
  '3d6ro<3!>4+1d1+2d6',
  '2d(1d6)!+2d6[fire + cold]-1d6[ice]',
  '-2d6+(1d8-1d4)*2-(-3d6)',
  '4d6!+5-1d8',
  '6d6!!+2d6!p-1d6',
  '3d6r<3+4d10ro1kh2-2',
  'best(2d6, 1d12)+1',
  'best(1d6!, 1d8r1, 1d10)-1d4',
  'handful(3)+2d6',
  'handful(1d4)*2',
  'pieces(3d6!)',
  'pieces({1d6,2d8}kh1)+2',
  '5d6top3',
  '5d6!top+1d4',
  '{3d6,1d10}top2',
  'repeat(2, 4d6top3)',
  'twice(repeat(2, 1d6))',
  '{twice(1d6), 2d4}kl1',
];

const SIDES = [2, 4, 6, 6, 6, 8, 10, 12, 20, 100];

function plainDice(m: Maker): string {
  let text = `${m.chance(0.9) ? m.int(1, 6) : m.chance(0.5) ? `(${m.int(1, 3)}d2)` : '[[1d4]]'}d${m.chance(0.9) ? m.pick(SIDES) : m.pick(['F', '%', '(1d6+1)'])}`;
  if (m.chance(0.25)) text += m.pick(['!', '!!', '!p', '!>5', '!2']);
  if (m.chance(0.2)) text += m.pick(['r1', 'r<2', 'ro1', 'ro<3', 'r']);
  if (m.chance(0.3)) text += m.pick(['kh1', 'kh3', 'kl1', 'k2', 'dl1', 'dh1', 'd1']);
  if (m.chance(0.15)) text += m.pick(['>4', '<3', '=6', '>4f1', '>(1d6)', '>[[1d4]]']);
  else if (m.chance(0.1)) text += m.pick(['m', 'm3', 'mt', 'mt2>3']);
  if (m.chance(0.1)) text += m.pick(['s', 'sd', 'cs>5', 'cf<2']);
  return m.chance(0.1) ? `${text}[${m.pick(['fire', 'cold damage'])}]` : text;
}

function plainTerm(m: Maker, depth: number): string {
  if (depth > 2 || m.chance(0.55)) return plainDice(m);
  const inner = (): string => plainSum(m, depth + 1);
  return m.pick([
    () => String(m.int(0, 20)),
    () => m.pick(['1.5', '.5', 'dex', 'half', 'loss']),
    () => m.pick(['attack', 'boom', 'many', 'through', 'old', 'omen', 'nobody']),
    () => `(${inner()})`,
    () => `-${plainDice(m)}`,
    () => `[[${inner()}]]`,
    () => m.pick(['[[Loot]]', '[[Gems]]', '[[Gems|1]]', '[[Nowhere]]']),
    () => `{${inner()}, ${inner()}}${m.pick(['', 'kh1', 'kl1', 'd1', '>5'])}`,
    () => `{${plainDice(m)}+${plainDice(m)}}${m.pick(['kh1', 'dl1', 'kh2'])}`,
    () => `${m.pick(['floor', 'ceil', 'round', 'abs', 'each'])}(${inner()})`,
    () => `${m.pick(['max', 'min'])}(${inner()}, ${inner()})`,
    () => `repeat(${m.int(1, 4)}, ${inner()})`,
    () => 'wild(2d8!, 1d6!)',
  ])();
}

function plainSum(m: Maker, depth = 0): string {
  let text = plainTerm(m, depth);
  for (let more = m.pick([0, 0, 1, 1, 2]); more > 0; more--) text += m.pick(['+', '-', ' + ', '*', '/', '%', '+']) + plainTerm(m, depth);
  return text;
}

function diceRollerTerm(m: Maker, depth: number): string {
  if (depth < 2 && m.chance(0.12)) return `(${diceRollerSum(m, depth + 1)})`;
  if (m.chance(0.15)) return m.pick([String(m.int(0, 12)), 'dex', 'attack', 'old', 'loss', 'nobody']);
  let text = `${m.chance(0.92) ? m.int(1, 6) : ''}d${m.chance(0.85) ? m.pick(SIDES) : m.pick(['F', '%', '66%', 'S', '[3-5]', '[1,3,5]', ''])}`;
  if (m.chance(0.25)) text += m.pick(['!', '!!', '!2', '!i', '!!3', '!=5', '!>4']);
  if (m.chance(0.2)) text += m.pick(['r', 'r2', 'ri', 'r=1', 'r<3']);
  if (m.chance(0.1)) text += 'u';
  if (m.chance(0.3)) text += m.pick(['kh', 'kh2', 'kl', 'k3', 'dl', 'dl2', 'dh1']);
  if (m.chance(0.15)) text += m.pick(['>4', '<3', '=6', '>=5', '!=2', '>3-=1']);
  if (m.chance(0.1)) text += m.pick(['s', 'sa', 'sd']);
  return text;
}

function diceRollerSum(m: Maker, depth = 0): string {
  let text = diceRollerTerm(m, depth);
  for (let more = m.pick([0, 0, 1, 1, 2]); more > 0; more--) text += m.pick(['+', '-', ' + ', '*', '/', '^', '+']) + diceRollerTerm(m, depth);
  return text;
}

function signsDice(m: Maker): string {
  return Array.from({ length: m.int(1, 4) }, (_, i) => `${i === 0 || m.chance(0.4) ? m.int(1, 4) : ''}${m.pick(['g', 'y', 'r', 'o'])}`).join(m.chance(0.3) ? ' ' : '');
}

/** `count` formulas: half of the notation `plain`, and the rest of the two others. Some are broken, on purpose. */
export function generate(count: number, seed: number): Made[] {
  const next = numbers(seed);
  const m = makerOf(next);
  return Array.from({ length: count }, (_, i) => {
    const notation: MadeNotation = i % 2 === 0 ? 'plain' : i % 8 === 1 ? 'signs' : 'obsidiandiceroller';
    let formula = notation === 'plain' ? plainSum(m) : notation === 'signs' ? signsDice(m) : diceRollerSum(m);
    if (m.chance(0.04)) formula = formula.slice(0, m.int(1, formula.length)) + m.pick(['', ')', '+', '?', 'kh']);
    const made: Made = { notation, formula, average: m.chance(0.06) };
    if (notation === 'obsidiandiceroller' && m.chance(0.1)) made.defaults = { count: m.int(1, 3), faces: m.pick([6, 20]) };
    return made;
  });
}
