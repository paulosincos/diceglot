/**
 * What happens to the dice of a term after they are drawn: one function for
 * each step of the tree, run in the order the notation put them. Every step
 * changes the `DiceState` and rolls its own targets when its turn comes.
 */
import type { Step, Target } from '../ast.ts';
import { runCustom } from './custom.ts';
import { deeper, IN_LIST } from './trace.ts';
import { matches, numberOf, rollTargets, rolledTarget, scoreOf, some, spendPass } from './values.ts';
import { firstId, headId } from './thrown.ts';
import type { Next } from './outside.ts';
import type { Cond, DiceContext, DiceState, Die } from './types.ts';

type StepOf<T extends Step['type']> = Extract<Step, { type: T }>;

/** Dice in order of value, the first one written first among equals. */
export function ranked<T extends { value: number }>(dice: readonly T[], order: 'asc' | 'desc'): T[] {
  const index = new Map(dice.map((die, i) => [die, i] as const));
  const sign = order === 'asc' ? 1 : -1;
  return [...dice].sort((x, y) => sign * (x.value - y.value) || (index.get(x) ?? 0) - (index.get(y) ?? 0));
}

/** Adds a mark to a die. What happens to it many times shows only once. */
export function markOnce(die: Die, mark: '!' | 'r' | 'u' | '*' | '-'): void {
  if (die.marks.indexOf(mark) < 0) die.marks += mark;
}

/** Draws a die again, and marks it with why. */
function drawAgain(ctx: DiceContext, die: Die, mark: 'r' | 'u'): number {
  die.value = die.natural = ctx.drawFor(die, 'reroll');
  markOnce(die, mark);
  return die.value;
}

/** Marks the dice that are still kept as discarded; one that is already out keeps its marks. */
export function discard(dice: readonly Die[]): void {
  for (const die of dice) {
    if (!die.kept) continue;
    die.kept = false;
    die.marks += 'd';
  }
}

/** The values that appear `count` times or more among `values`, and pass the condition of `m`/`mt`. */
export function repeated(values: readonly number[], count: number, cond: Cond | null): Set<number> {
  const seen = new Map<number, number>();
  for (const value of values) seen.set(value, (seen.get(value) ?? 0) + 1);
  const found = new Set<number>();
  seen.forEach((times, value) => {
    // Without a condition, the negative values of a Fate die do not count.
    if (times >= count && (cond ? matches(cond, value) : value >= 0)) found.add(value);
  });
  return found;
}

/**
 * The conditions of a step, with the targets rolled now, in the order they were written;
 * without targets, the standard one: the value `standard`. A step that checks many dice
 * calls this for each check, so a rolled target is rolled again for each one.
 */
function conditionsOf(ctx: DiceContext, targets: readonly Target[], standard: number): Cond[] {
  if (targets.length === 0) return [{ op: '=', value: standard }];
  const rolled = rollTargets(targets, ctx.scope, deeper(ctx.level, IN_LIST), ctx.side);
  return targets.map((target) => rolledTarget(rolled, target));
}

/** A target of a count or of `m`/`mt`. They are all rolled together, in the order they were written, the first time one is needed. */
function lateTarget(ctx: DiceContext, state: DiceState, target: Target): Cond {
  if (!state.late) {
    const targets: Target[] = [];
    for (const step of ctx.node.steps) {
      if (step.type === 'count' && step.rollTargets === 'once') targets.push(...step.successes, ...step.failures);
      else if (step.type === 'match' && step.target) targets.push(step.target);
    }
    state.late = rollTargets(targets, ctx.scope, deeper(ctx.level, IN_LIST), ctx.side);
  }
  return rolledTarget(state.late, target);
}

/**
 * An external modifier. Its target is rolled now, in its turn. The pieces are
 * the dice still kept, and a reroll draws from the faces of the die.
 */
function customStep(ctx: DiceContext, state: DiceState, step: StepOf<'custom'>): void {
  const cond: Cond | null = step.target ? { op: step.target.op, value: numberOf(step.target.value, ctx.scope, false, deeper(ctx.level, IN_LIST), ctx.side) } : null;
  runCustom<Die>(
    ctx.scope.run,
    step,
    { number: step.number, test: cond && ((value) => matches(cond, value)) },
    {
      alive: () => state.dice.filter((die) => die.kept),
      isKept: (die) => die.kept,
      piece: (die) => ({
        get value() {
          return die.value;
        },
        min: die.min,
        max: die.max,
      }),
      discard: (die) => discard([die]),
      // An average draws nothing, so a die keeps its average.
      reroll: (die) => {
        if (ctx.average) return;
        // Each digit is a throw of its own, and the dice of stunts are shown together.
        const { type } = ctx.node.faces;
        if (type === 'digits' || type === 'stunt') throw new Error('A die of digits, or of stunts, cannot be rolled again.');
        drawAgain(ctx, die, 'r');
      },
      score: (points) => {
        state.score = (die) => points(die.value);
      },
      mark: (die, as) => {
        if (!ctx.average) markOnce(die, as === 'success' ? '*' : '-');
      },
    },
  );
}

/** What a `keep` or a `drop` picks, by value: of `alive`, or of `all` when the step says so. */
export function picked<T extends { value: number }>(all: readonly T[], alive: readonly T[], { among, ties, which, count }: StepOf<'keep' | 'drop'>): Set<T> {
  const from = among === 'all' ? all : alive;
  return new Set(ranked(ties === 'last' ? [...from].reverse() : from, which === 'high' ? 'desc' : 'asc').slice(0, count));
}

/** `alive` are the dice that were kept when the step began. */
function keepOrDrop(state: DiceState, step: StepOf<'keep' | 'drop'>, alive: readonly Die[]): void {
  if (step.skipLone && state.dice.length === 1) return;
  const chosen = picked(state.dice, alive, step);
  discard(alive.filter((die) => chosen.has(die) === (step.type === 'drop')));
}

/** Raises the dice that are too low and lowers the ones that are too high. The face of the die stays in `natural`. */
function clampStep(state: DiceState, { low, high }: StepOf<'clamp'>): void {
  for (const die of state.dice) {
    if (low !== null && die.value < low) {
      die.value = low;
      die.marks += '^';
    }
    if (high !== null && die.value > high) {
      die.value = high;
      die.marks += 'v';
    }
  }
}

/** The sum of the whole numbers from `from` to `to`; 0 when there are none. */
const sumFrom = (from: number, to: number): number => (to < from ? 0 : ((from + to) * (to - from + 1)) / 2);

/** The average of a die whose faces are never under `low` nor over `high`. */
function averageWithin({ node, min, max }: DiceContext, low: number, high: number): number {
  const within = (face: number): number => Math.min(Math.max(face, low), high);
  if (node.faces.type === 'list') return node.faces.values.reduce((sum, face) => sum + within(face), 0) / node.faces.values.length;
  // The faces that stay, and the ones that are worth one of the two ends. A limit may have a fraction.
  const first = Math.min(Math.max(Math.ceil(low), min), max + 1);
  const last = Math.max(Math.min(Math.floor(high), max), first - 1);
  return ((first - min) * low + sumFrom(first, last) + (max - last) * high) / (max - min + 1);
}

/**
 * A clamp in an average: the exact average of the die with its faces raised and lowered. Explosions and rerolls are ignored, as
 * in the rest of an average. The faces of a die of digits are not in a row, so only its average is raised or lowered.
 */
function clampAverage(ctx: DiceContext, state: DiceState, step: StepOf<'clamp'>): void {
  // The same order as in a roll: a low over the high gives the high.
  const limit = (value: number): number => Math.min(Math.max(value, step.low ?? -Infinity), step.high ?? Infinity);
  const { low, high } = state.clamp ?? { low: ctx.min, high: ctx.max };
  const clamp = { low: limit(low), high: limit(high) };
  state.clamp = clamp;
  const average = ctx.node.faces.type === 'digits' ? null : averageWithin(ctx, clamp.low, clamp.high);
  for (const die of state.dice) die.value = average ?? limit(die.value);
}

function matchStep(ctx: DiceContext, state: DiceState, step: StepOf<'match'>, alive: readonly Die[]): void {
  const match = { gives: step.gives, count: step.count, cond: step.target ? lateTarget(ctx, state, step.target) : null };
  state.match = match;
  const same = repeated(
    alive.map((die) => die.value),
    match.count,
    match.cond,
  );
  for (const die of alive) if (same.has(die.value)) die.marks += 'm';
}

/** Whether an `explode` or a `reroll` looks at this die. */
const looksAt = ({ among }: StepOf<'explode' | 'reroll'>, die: Die): boolean => among === 'all' || die.kept;

/**
 * With dice from outside, asks for all the throws of an `explode` or a `reroll`, a round at a time. Not when a target is
 * rolled: it is rolled again for each check, so each die has to wait for the ones before it, and is asked for alone.
 */
function throwAhead(ctx: DiceContext, state: DiceState, step: StepOf<'explode' | 'reroll'>, standard: number, reason: NonNullable<Next>): void {
  const { supply } = ctx;
  if (!supply) return;
  const conds: Cond[] = step.targets.length === 0 ? [{ op: '=', value: standard }] : [];
  for (const { op, value } of step.targets) {
    if (value.type !== 'number') return;
    conds.push({ op, value: value.value });
  }
  const chains = state.dice.filter((die) => looksAt(step, die)).map((die) => {
    let left = step.times;
    const after = (face: number): Next => (left > 0 && some(conds, face) ? (left--, reason) : null);
    // One step only explodes, or only rerolls: the die that a reroll throws is the same to the end, so `thrownId` stays.
    return { thrownId: firstId(die), head: headId(die), merge: true, given: null, want: after(die.value), after };
  });
  // No key: the step comes after draws that every attempt makes again.
  supply.follow(null, () => chains.filter((chain) => chain.want !== null), ctx.faceOf);
}

/** Throws again, `step.times` at most, for as long as the last face meets the targets. `throwOne` gives the new face. */
function whileMet(ctx: DiceContext, { times, targets }: StepOf<'explode' | 'reroll'>, standard: number, first: number, throwOne: () => number): void {
  let face = first;
  for (let left = times; left > 0; left--) {
    if (!some(conditionsOf(ctx, targets, standard), face)) return;
    face = throwOne();
  }
}

/** An explosion that adds to the die itself. A penetrating one counts one less than its face. */
function grow(ctx: DiceContext, die: Die, less: number): number {
  const face = ctx.drawFor(die, 'explosion');
  markOnce(die, '!');
  die.value += face - less;
  return face;
}

/** An explosion that is a die of its own, at the end of `family`: the die that was rolled, and the ones that came from it. */
function addChild(ctx: DiceContext, family: Die[], less: number): number {
  const [root] = family;
  const face = ctx.draw('explosion', root);
  markOnce(family[family.length - 1], '!');
  const child = ctx.newDie(root.from ?? root, face);
  child.value -= less;
  if (ctx.scope.run.tracking) child.rolls.push(face);
  ctx.give(child, 'explosion');
  family.push(child);
  return face;
}

function explodeStep(ctx: DiceContext, state: DiceState, step: StepOf<'explode'>): void {
  throwAhead(ctx, state, step, ctx.max, 'explosion');
  const less = step.penetrate ? 1 : 0;
  const dice: Die[] = [];
  for (const die of state.dice) {
    const family = [die];
    if (looksAt(step, die)) whileMet(ctx, step, ctx.max, die.value, () => (step.merge ? grow(ctx, die, less) : addChild(ctx, family, less)));
    family.forEach((member) => dice.push(member));
  }
  state.dice = dice;
}

function rerollStep(ctx: DiceContext, state: DiceState, step: StepOf<'reroll'>): void {
  throwAhead(ctx, state, step, ctx.min, 'reroll');
  for (const die of state.dice) if (looksAt(step, die)) whileMet(ctx, step, ctx.min, die.value, () => drawAgain(ctx, die, 'r'));
}

/** Draws again each die that has the value of one before it. Was there any? */
function drawTwins(ctx: DiceContext, dice: readonly Die[]): boolean {
  const taken = new Set<number>();
  const twins = dice.filter((die) => {
    const isTwin = taken.has(die.value);
    taken.add(isTwin ? drawAgain(ctx, die, 'u') : die.value);
    return isTwin;
  });
  return twins.length > 0;
}

/** The rounds of `u`. */
const UNIQUE_ROUNDS = 100;

// Safeguard S8 (docs/safeguards.md): the modifier `u` tries at most 100 rounds, so the roll ends.
/** `u`: each die has a value of its own, when there are enough different faces for that. */
function uniqueStep(ctx: DiceContext, { dice }: DiceState): void {
  const { faces } = ctx.node;
  const different = faces.type === 'list' ? new Set(faces.values).size : ctx.max - ctx.min + 1;
  if (different < dice.length) return;
  let rounds = 1;
  while (drawTwins(ctx, dice) && rounds < UNIQUE_ROUNDS) rounds++;
}

/** `uniqueInTurn`: the dice before each one are done when its turn comes, so only their values matter. */
function uniqueInTurnStep(ctx: DiceContext, state: DiceState, step: StepOf<'uniqueInTurn'>): void {
  const before = new Set<number>();
  const repeats = (value: number): boolean => before.has(value) && (step.targets.length === 0 || some(conditionsOf(ctx, step.targets, 0), value));
  for (const die of state.dice) {
    for (let left = step.times; left > 0 && repeats(die.value); left--) drawAgain(ctx, die, 'u');
    before.add(die.value);
  }
}

/** Marks the die as a success or a failure of the count, or as both when none of them wins. */
export function markCount(die: Die, hit: boolean, bad: boolean, onBoth: StepOf<'count'>['onBoth']): void {
  if (hit && !(onBoth === 'failure' && bad)) die.marks += '*';
  if (bad && !(onBoth === 'success' && hit)) die.marks += '-';
}

/** A count whose targets are rolled for each die kept, left to right, all of them in the order written. The same draw decides the mark and the point of the die. */
function countPerDie(ctx: DiceContext, state: DiceState, step: StepOf<'count'>, alive: readonly Die[]): void {
  const points = new Map<Die, number>();
  const all = [...step.successes, ...step.failures];
  // Safeguard S24 (docs/safeguards.md): targets that are plain numbers do not change from die to die, so they are made once, not for each die. A target that is rolled is still rolled for each die.
  const fixed = all.every((target) => target.value.type === 'number');
  const conds = (): { hits: Cond[]; misses: Cond[] } => {
    const rolled = rollTargets(all, ctx.scope, deeper(ctx.level, IN_LIST), ctx.side);
    return { hits: step.successes.map((target) => rolledTarget(rolled, target)), misses: step.failures.map((target) => rolledTarget(rolled, target)) };
  };
  const once = fixed ? conds() : null;
  for (const die of alive) {
    const { hits, misses } = once ?? conds();
    points.set(die, scoreOf(hits, misses, step.onBoth)(die.value));
    markCount(die, some(hits, die.value), some(misses, die.value), step.onBoth);
  }
  // A die that is not kept is not added, and has no point.
  state.score = (die) => points.get(die) ?? 0;
}

function countStep(ctx: DiceContext, state: DiceState, step: StepOf<'count'>, alive: readonly Die[]): void {
  if (step.rollTargets === 'perDie') return countPerDie(ctx, state, step, alive);
  const hits = step.successes.map((target) => lateTarget(ctx, state, target));
  const misses = step.failures.map((target) => lateTarget(ctx, state, target));
  const point = scoreOf(hits, misses, step.onBoth);
  state.score = (die) => point(die.value);
  for (const die of alive) markCount(die, some(hits, die.value), some(misses, die.value), step.onBoth);
}

/** Runs the steps of the die in order. An average draws nothing, so only `keep`, `drop`, the clamp, the shown order of `s` and the external modifiers that ask for it still apply. */
export function applySteps(ctx: DiceContext, state: DiceState): void {
  for (const step of ctx.node.steps) {
    // Safeguard S19 (docs/safeguards.md): a step goes over all the dice, and that is work too.
    spendPass(ctx.scope.run, state.dice.length);
    const alive = state.dice.filter((die) => die.kept);
    if (step.type === 'keep' || step.type === 'drop') {
      keepOrDrop(state, step, alive);
    } else if (step.type === 'sort' && step.sorts === 'breakdown') {
      state.shown = ranked(state.dice, step.order);
    } else if (step.type === 'match') {
      if (!ctx.average) matchStep(ctx, state, step, alive);
    } else if (step.type === 'custom') {
      if (!ctx.average || step.modifier.average) customStep(ctx, state, step);
    } else if (step.type === 'clamp' && ctx.average) {
      clampAverage(ctx, state, step);
    } else if (ctx.average) {
      continue; // the rest does not change an average
    } else if (step.type === 'sort') {
      state.dice = ranked(state.dice, step.order);
    } else if (step.type === 'explode') {
      explodeStep(ctx, state, step);
    } else if (step.type === 'reroll') {
      rerollStep(ctx, state, step);
    } else if (step.type === 'unique') {
      uniqueStep(ctx, state);
    } else if (step.type === 'uniqueInTurn') {
      uniqueInTurnStep(ctx, state, step);
    } else if (step.type === 'clamp') {
      clampStep(state, step);
    } else if (step.type === 'count') {
      countStep(ctx, state, step, alive);
    }
  }
}
