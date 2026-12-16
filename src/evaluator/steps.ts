/**
 * What happens to the dice of a term after they are drawn: one function for
 * each step of the tree, run in the order the notation put them. Every step
 * changes the `DiceState` and rolls its own targets when its turn comes.
 */
import type { Step, Target } from '../ast.ts';
import { runCustom } from './custom.ts';
import { matches, numberOf, rollTargets, rolledTarget, scoreOf, some } from './values.ts';
import type { Cond, DiceContext, DiceState, Die } from './types.ts';

type StepOf<T extends Step['type']> = Extract<Step, { type: T }>;

/** Dice in order of value, the first one written first among equals. */
export function ranked<T extends { value: number }>(dice: readonly T[], order: 'asc' | 'desc'): T[] {
  const index = new Map(dice.map((die, i) => [die, i] as const));
  const sign = order === 'asc' ? 1 : -1;
  return [...dice].sort((x, y) => sign * (x.value - y.value) || (index.get(x) ?? 0) - (index.get(y) ?? 0));
}

/** A die that was rerolled once or many times shows a single 'r'. */
export function markRerolled(die: Die): void {
  if (!die.marks.includes('r')) die.marks += 'r';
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
  const rolled = rollTargets(targets, ctx.scope);
  return targets.map((target) => rolledTarget(rolled, target));
}

/** A target of a count or of `m`/`mt`. They are all rolled together, in the order they were written, the first time one is needed. */
function lateTarget(ctx: DiceContext, state: DiceState, target: Target): Cond {
  if (!state.late) {
    const targets: Target[] = [];
    for (const step of ctx.node.steps) {
      if (step.type === 'count' && !step.fresh) targets.push(...step.hits, ...step.misses);
      else if (step.type === 'match' && step.target) targets.push(step.target);
    }
    state.late = rollTargets(targets, ctx.scope);
  }
  return rolledTarget(state.late, target);
}

/**
 * An external modifier. Its target is rolled now, in its turn. The pieces are
 * the dice still kept, and a reroll draws from the faces of the die.
 */
function customStep(ctx: DiceContext, state: DiceState, step: StepOf<'custom'>): void {
  const cond: Cond | null = step.target ? { op: step.target.op, value: numberOf(step.target.value, ctx.scope) } : null;
  runCustom<Die>(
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
        die.value = die.natural = ctx.draw();
        markRerolled(die);
      },
      score: (points) => {
        state.score = (die) => points(die.value);
      },
    },
  );
}

/** `alive` are the dice that were kept when the step began. */
function keepOrDrop(state: DiceState, step: StepOf<'keep' | 'drop'>, alive: readonly Die[]): void {
  if (step.skipLone && state.dice.length === 1) return;
  const order = ranked(step.which === 'high' && step.ties === 'last' ? [...alive].reverse() : alive, step.which === 'high' ? 'desc' : 'asc');
  discard(step.type === 'keep' ? order.slice(step.count) : order.slice(0, step.count));
}

function matchStep(ctx: DiceContext, state: DiceState, step: StepOf<'match'>, alive: readonly Die[]): void {
  const match = { distinct: step.distinct, count: step.count, cond: step.target ? lateTarget(ctx, state, step.target) : null };
  state.match = match;
  const same = repeated(
    alive.map((die) => die.value),
    match.count,
    match.cond,
  );
  for (const die of alive) if (same.has(die.value)) die.marks += 'm';
}

function explodeStep(ctx: DiceContext, state: DiceState, step: StepOf<'explode'>): void {
  const out: Die[] = [];
  for (const die of state.dice) {
    out.push(die);
    let last = die.value;
    let current = die;
    for (let k = 0; k < step.times && some(conditionsOf(ctx, step.targets, ctx.max), last); k++) {
      last = ctx.draw();
      if (!current.marks.includes('!')) current.marks += '!';
      if (step.merge) die.value += last;
      else out.push((current = ctx.newDie(die.from ?? die, last)));
    }
  }
  state.dice = out;
}

function rerollStep(ctx: DiceContext, state: DiceState, step: StepOf<'reroll'>): void {
  for (const die of state.dice) {
    for (let k = 0; k < step.times && some(conditionsOf(ctx, step.targets, ctx.min), die.value); k++) {
      die.value = die.natural = ctx.draw();
      markRerolled(die);
    }
  }
}

/** `u`: a die that repeats a value is drawn again, up to 100 rounds, and only while there are enough different faces. */
function uniqueStep(ctx: DiceContext, state: DiceState): void {
  const { faces } = ctx.node;
  const kinds = faces.kind === 'list' ? new Set(faces.values).size : ctx.max - ctx.min + 1;
  for (let attempt = 0; kinds >= state.dice.length && attempt < 100; attempt++) {
    const seen = new Set<number>();
    let clash = false;
    for (const die of state.dice) {
      if (seen.has(die.value)) {
        clash = true;
        die.value = die.natural = ctx.draw();
        if (!die.marks.includes('u')) die.marks += 'u';
      }
      seen.add(die.value);
    }
    if (!clash) break;
  }
}

/** Marks the die as a success or a failure of the count. */
function markCount(die: Die, hit: boolean, bad: boolean, exclusive: boolean): void {
  if (hit && !(exclusive && bad)) die.marks += '*';
  if (bad) die.marks += '-';
}

/** A count whose targets are rolled for each die kept, left to right, all of them in the order written. The same draw decides the mark and the point of the die. */
function freshCount(ctx: DiceContext, state: DiceState, step: StepOf<'count'>, alive: readonly Die[]): void {
  const points = new Map<Die, number>();
  for (const die of alive) {
    const rolled = rollTargets([...step.hits, ...step.misses], ctx.scope);
    const hits = step.hits.map((target) => rolledTarget(rolled, target));
    const misses = step.misses.map((target) => rolledTarget(rolled, target));
    points.set(die, scoreOf(hits, misses, step.exclusive)(die.value));
    markCount(die, some(hits, die.value), some(misses, die.value), step.exclusive);
  }
  // A die that is not kept is not added, and has no point.
  state.score = (die) => points.get(die) ?? 0;
}

function countStep(ctx: DiceContext, state: DiceState, step: StepOf<'count'>, alive: readonly Die[]): void {
  if (step.fresh) return freshCount(ctx, state, step, alive);
  const hits = step.hits.map((target) => lateTarget(ctx, state, target));
  const misses = step.misses.map((target) => lateTarget(ctx, state, target));
  const point = scoreOf(hits, misses, step.exclusive);
  state.score = (die) => point(die.value);
  for (const die of alive) markCount(die, some(hits, die.value), some(misses, die.value), step.exclusive);
}

/** Runs the steps of the die in order. An average draws nothing, so only `keep`, `drop`, the shown order of `s` and the external modifiers that ask for it still apply. */
export function applySteps(ctx: DiceContext, state: DiceState): void {
  for (const step of ctx.node.steps) {
    const alive = state.dice.filter((die) => die.kept);
    if (step.type === 'keep' || step.type === 'drop') {
      keepOrDrop(state, step, alive);
    } else if (step.type === 'sort' && step.shownOnly) {
      state.shown = ranked(state.dice, step.order);
    } else if (step.type === 'match') {
      if (!ctx.average) matchStep(ctx, state, step, alive);
    } else if (step.type === 'custom') {
      if (!ctx.average || step.modifier.average) customStep(ctx, state, step);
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
    } else if (step.type === 'count') {
      countStep(ctx, state, step, alive);
    }
  }
}
