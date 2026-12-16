/**
 * The modifiers of the Roll20 notation, as entries of the registry. Each one
 * says what it reads after its name and fills in the parts of a die or a
 * group; the parser does the reading, so it never asks for a name.
 */
import type { Op, Target } from '../ast.ts';
import type { BuiltInArg, BuiltInModifier, Comparison } from './types.ts';

/** The comparisons, longest first. */
export const COMPARISONS: Comparison[] = ['>=', '<=', '>', '<', '='];

/** In Roll20, `>` and `<` include the target. */
export const OPS: Record<Comparison, Op> = { '>=': '>=', '<=': '<=', '>': '>=', '<': '<=', '=': '=' };

/** The target of a modifier that is not read without one. */
function required(arg: BuiltInArg): Target {
  if (!arg.target) throw new Error('A required target is missing.');
  return arg.target;
}

const explode = (mode: 'add' | 'merge' | 'penetrate'): BuiltInModifier => ({
  takes: 'target',
  required: false,
  bare: true,
  groups: false,
  once: 'explode',
  build: (parts, arg) => {
    parts.draw.explode = { mode, target: arg.target };
  },
});

const reroll = (once: boolean): BuiltInModifier => ({
  takes: 'target',
  required: false,
  bare: true,
  groups: false,
  build: (parts, arg) => {
    parts.draw.rerolls.push({ once, target: arg.target });
  },
});

const critical = (kind: 'success' | 'failure'): BuiltInModifier => ({
  takes: 'target',
  required: true,
  bare: true,
  groups: false,
  build: (parts, arg) => {
    parts.critical[kind].push(required(arg));
  },
});

const sort = (order: 'asc' | 'desc'): BuiltInModifier => ({
  takes: 'nothing',
  required: false,
  bare: false,
  groups: false,
  once: 'sort',
  build: (parts) => {
    parts.sort = { type: 'sort', order, shownOnly: true };
  },
});

const match = (distinct: boolean): BuiltInModifier => ({
  takes: 'numberAndTarget',
  required: false,
  bare: false,
  groups: false,
  once: 'match',
  build: (parts, arg) => {
    parts.match = { type: 'match', distinct, count: arg.number ?? 2, target: arg.target };
  },
});

const keep = (which: 'high' | 'low'): BuiltInModifier => ({
  takes: 'number',
  required: false,
  bare: false,
  groups: true,
  build: (parts, arg) => {
    parts.keep.push({ type: 'keep', which, count: arg.number ?? 1, ties: 'first', skipLone: false });
  },
});

const drop = (which: 'high' | 'low'): BuiltInModifier => ({
  takes: 'number',
  required: false,
  bare: false,
  groups: true,
  build: (parts, arg) => {
    parts.drop.push({ type: 'drop', which, count: arg.number ?? 1, ties: 'first', skipLone: false });
  },
});

/** A success, such as `>4`: the name is the comparison, and the target is what comes after it. */
const success = (comparison: Comparison): BuiltInModifier => ({
  takes: 'target',
  required: true,
  bare: true,
  groups: true,
  comparison,
  once: 'success',
  build: (parts, arg) => {
    parts.hits.push(required(arg));
  },
});

/** A failure, such as `f1`, after a success. */
const failure: BuiltInModifier = {
  takes: 'target',
  required: true,
  bare: true,
  groups: true,
  after: 'success',
  build: (parts, arg) => {
    parts.misses.push(required(arg));
  },
};

export const ROLL20_MODIFIERS: [string, BuiltInModifier][] = [
  ['!!', explode('merge')],
  ['!p', explode('penetrate')],
  ['!', explode('add')],
  ['ro', reroll(true)],
  ['r', reroll(false)],
  ['cs', critical('success')],
  ['cf', critical('failure')],
  ['sa', sort('asc')],
  ['sd', sort('desc')],
  ['s', sort('asc')],
  ['mt', match(true)],
  ['m', match(false)],
  ['kh', keep('high')],
  ['kl', keep('low')],
  ['k', keep('high')],
  ['dh', drop('high')],
  ['dl', drop('low')],
  ['d', drop('low')],
  ['f', failure],
  ...COMPARISONS.map((comparison): [string, BuiltInModifier] => [comparison, success(comparison)]),
];
