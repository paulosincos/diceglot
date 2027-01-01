/**
 * Rolls a term of dice. The order of the draws is part of the behavior: the
 * quantity, the faces, the targets of the draw and of the critical, the dice,
 * the steps, and last the critical marks. The same random numbers must give
 * the same result.
 */
import { formatNumber } from '../format.ts';
import { message } from '../messages.ts';
import { diceIn } from '../ast.ts';
import type { DiceNode, Faces, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { addDiceSnippet } from './breakdown.ts';
import { criticalOf } from './highlight.ts';
import type { ValueTest } from './highlight.ts';
import { drawOther, supplyOf, throwsOf } from './outside.ts';
import type { Next } from './outside.ts';
import { applySteps, markOnce, repeated } from './steps.ts';
import { addId, giveThrow } from './thrown.ts';
import { deeper, diceTrace, IN_LIST, newSide, NOT_IN_TREE, refsOf } from './trace.ts';
import type { Side } from './trace.ts';
import type { Cond, DiceContext, DiceState, Die, Evaluated, Run, Scope, Unit } from './types.ts';
import { matches, numberOf, numberValue, rollTargets, rolledTarget, spendSteps } from './values.ts';

/** The conditions of the draw, rolled before the dice. */
interface Drawing {
  /** Without a target, the largest face explodes. */
  explode: { merge: boolean; penetrate: boolean; times: number; conds: Cond[] } | null;
  /** Without a target, the smallest face is rolled again. */
  again: { times: number; conds: Cond[] }[];
  /** Critical successes and failures by condition. */
  cs: Cond[];
  cf: Cond[];
}

/** The dice drawn, and the text that replaces the usual breakdown (`d66%` and `dS` show their own). */
interface Drawn {
  dice: Die[];
  shownText: string | null;
}

type FaceOf = (natural: number) => number;

// Safeguard S1 (docs/safeguards.md): every die drawn counts toward the dice of a roll (10 000 by default).
const tooMany = (run: Run): DiceError => new DiceError(message('tooManyDice', { max: run.limits.dice }));

/** One more die, or one more draw of a die: it counts toward the limit of dice, and it is one step of work (Safeguard S19, docs/safeguards.md). */
function spend(run: Run): void {
  if (++run.rolled > run.limits.dice) throw tooMany(run);
  spendSteps(run);
}

// Before the dice

/** How many dice, and whether a negative quantity makes the total negative. */
function quantityOf(node: DiceNode, scope: Scope, level: number, side: Side | null): { quantity: number; negative: boolean } {
  return diceIn(node, node.count === null ? 1 : numberOf(node.count, scope, true, deeper(level, 1), side, 'count'));
}

/** The smallest and the largest face; a calculated one is rolled here. */
/** The two ends of a stunt die, which is a `d6`. */
const STUNT = [1, 6];

function rangeOf(faces: Faces, scope: Scope, level: number, side: Side | null): { min: number; max: number } {
  if (faces.type === 'range') return faces;
  if (faces.type === 'expr') return { min: 1, max: Math.round(numberOf(faces.expr, scope, false, deeper(level, 1), side, 'faces')) };
  if (faces.type === 'digits') {
    // The least that a digit gives is 1, or 0 when it is a 0.
    const least = faces.digits.map((digit) => Math.min(digit, 1));
    return { min: Number(least.join('')), max: Number(faces.digits.join('')) };
  }
  const values = faces.type === 'list' ? faces.values : STUNT;
  return { min: Math.min(...values), max: Math.max(...values) };
}

/**
 * The targets of the explosion, the rerolls and the critical, all rolled
 * together in the order they were written. An average rolls no target and
 * draws nothing, so it has none of these.
 */
function drawingOf(node: DiceNode, scope: Scope, min: number, max: number, level: number, side: Side | null): Drawing {
  if (scope.run.average) return { explode: null, again: [], cs: [], cf: [] };
  const { explode, rerolls } = node.draw;
  const targets: Target[] = [];
  if (explode) targets.push(...explode.targets);
  for (const reroll of rerolls) targets.push(...reroll.targets);
  targets.push(...node.critical.successes, ...node.critical.failures);
  const rolled = rollTargets(targets, scope, deeper(level, IN_LIST), side);
  // A target of the draw compares the position of the face (1 to 3 on a Fate die) or its value.
  const index = node.compares === 'position';
  const condsOf = (written: readonly Target[], face: number): Cond[] => (written.length > 0 ? written.map((target) => rolledTarget(rolled, target)) : [{ op: '=', value: face }]);
  return {
    explode: explode && { merge: explode.merge, penetrate: explode.penetrate, times: explode.times, conds: condsOf(explode.targets, index ? max - min + 1 : max) },
    again: rerolls.map((reroll) => ({ times: reroll.times, conds: condsOf(reroll.targets, index ? 1 : min) })),
    cs: node.critical.successes.map((target) => rolledTarget(rolled, target)),
    cf: node.critical.failures.map((target) => rolledTarget(rolled, target)),
  };
}

function contextOf(node: DiceNode, scope: Scope, quantity: number, min: number, max: number, level: number, side: Side | null): DiceContext {
  const { run } = scope;
  const { faces } = node;
  const faceOf = (r: number): number => (faces.type === 'list' ? faces.values[Math.floor(r * faces.values.length)] : min + Math.floor(r * (max - min + 1)));
  const supply = supplyOf(scope, node, quantity, min, max);
  const sides = faces.type === 'list' ? faces.values.length : max - min + 1;
  const give: DiceContext['give'] = (die, reason) => (supply ? supply.give(die, reason) : giveThrow(run, die, reason === 'reroll', sides));
  const draw: DiceContext['draw'] = (reason, die) => {
    spend(run);
    return faceOf(supply ? supply.next(die, reason) : drawOther(run));
  };
  return {
    scope,
    node,
    level,
    side,
    average: run.average,
    min,
    max,
    newDie: (from, value = 0) => {
      // Safeguard S30 (docs/safeguards.md): a die is listed for the result, and keeps its faces, only when the detail asks for the dice.
      const die: Die = { id: run.nextDie++, rolls: [], min, max, value, natural: value, kept: true, counted: false, minus: false, from, thrownIds: run.tracking || run.outside ? [] : null, marks: '', good: false, bad: false };
      if (run.tracking) run.dice.push(die);
      return die;
    },
    supply,
    faceOf,
    draw,
    give,
    drawFor: (die, reason) => {
      const face = draw(reason, die);
      if (run.tracking) die.rolls.push(face);
      give(die, reason);
      return face;
    },
  };
}

/** The errors of the quantity, before any die is drawn. */
function checkLimits(node: DiceNode, run: Run, quantity: number, max: number): void {
  const rounds = node.rounding === 'round';
  if (rounds && quantity > 0 && node.faces.type === 'expr' && max < 1) throw new DiceError(message('noFaces'));
  if (rounds ? run.rolled + quantity > run.limits.dice : quantity > run.limits.dice) throw tooMany(run);
}

// The dice

/** What a die of digits gives in an average: the average of each digit, in its place. */
function averageOfDigits(digits: readonly number[]): number {
  let total = 0;
  for (const digit of digits) total = total * 10 + (digit === 0 ? 0 : (digit + 1) / 2);
  return total;
}

/** `d66%`: one draw for each digit, read together as a number. A 0 digit is always 0 and draws nothing. */
function drawDigits(ctx: DiceContext, digits: readonly number[], quantity: number): Drawn {
  const { run } = ctx.scope;
  const throws = throwsOf(ctx.scope, ctx.node, quantity);
  const dice: Die[] = [];
  // Nothing is drawn for a 0. Safeguards S1 and S19 (docs/safeguards.md): a die with no other digit still counts.
  const undrawn = digits.every((sides) => sides === 0);
  /** Adds one die, and gives how it is shown. */
  const throwOne = (): string => {
    if (ctx.average) {
      spendSteps(run);
      const value = averageOfDigits(digits);
      dice.push(ctx.newDie(null, value));
      return formatNumber(value);
    }
    if (undrawn) spend(run);
    const thrownIds: (number | null)[] = [];
    const drawn = digits.map((sides) => {
      if (sides === 0) return 0;
      spend(run);
      const digit = Math.floor(throws.next(sides) * sides) + 1;
      thrownIds.push(throws.thrownId());
      return digit;
    });
    const die = ctx.newDie(null, Number(drawn.join('')));
    thrownIds.forEach((thrownId) => addId(die, thrownId));
    // A die of digits has one face: the digits read together.
    if (run.tracking) die.rolls.push(die.value);
    dice.push(die);
    return drawn.join(',');
  };
  const texts: string[] = [];
  while (texts.length < quantity) texts.push(throwOne());
  return { dice, shownText: `[${texts.join(' | ')}]` };
}

/** `dS`: three dice, and stunt points on doubles. */
function drawStunt(ctx: DiceContext): Drawn {
  const dice = [0, 1, 2].map(() => {
    if (ctx.average) return ctx.newDie(null, 3.5);
    const die = ctx.newDie(null, ctx.draw('throw', null));
    ctx.give(die, 'throw');
    // The face is already drawn: it is the only one of its die.
    if (ctx.scope.run.tracking) die.rolls.push(die.value);
    return die;
  });
  const v = dice.map((die) => die.value);
  const doubles = !ctx.average && new Set(v).size < 3;
  if (doubles) ctx.scope.run.notes.push(message('stuntPoints', { points: v[2] }));
  return { dice, shownText: `[${v[0]}, ${v[1]}], ${v[2]}${doubles ? 'S' : ''}` };
}

const some = (conds: readonly Cond[], value: number): boolean => conds.some((cond) => matches(cond, value));

/**
 * What a face of a die asks for: one more throw because it explodes, the die thrown again, or nothing. A number of times
 * is per die written, counting its whole chain of explosions: the test it gives is for one die. The rerolls that end
 * share their times, and one without end does not spend them.
 */
function nextTest(drawing: Drawing, face: FaceOf): (natural: number) => Next {
  const { explode, again } = drawing;
  let exploded = 0;
  let rerolled = 0;
  return (natural) => {
    const value = face(natural);
    if (explode && exploded < explode.times && some(explode.conds, value)) {
      exploded++;
      return 'explosion';
    }
    if (again.some((r) => r.times === Infinity && some(r.conds, value))) return 'reroll';
    if (!again.some((r) => rerolled < r.times && some(r.conds, value))) return null;
    rerolled++;
    return 'reroll';
  };
}

/**
 * Does every face from `low` to `high` explode or roll again, so the die never stops? The answer changes only next to the
 * value of a condition, so the faces around those values, and the two ends, are enough to know.
 */
function neverStops({ explode, again }: Drawing, low: number, high: number): boolean {
  const conds: Cond[] = [];
  for (const endless of explode ? [...again, explode] : again) if (endless.times === Infinity) conds.push(...endless.conds);
  const faces = [low, high];
  for (const { value } of conds) for (const near of [Math.floor(value) - 1, Math.floor(value), Math.ceil(value), Math.ceil(value) + 1]) if (near > low && near < high) faces.push(near);
  return faces.every((face) => conds.some((cond) => matches(cond, face)));
}

/** `!!`: one die that adds every explosion; the last face decides the explosion and the reroll. */
function drawMerged(ctx: DiceContext, next: (natural: number) => Next, penetrate: boolean): Die {
  const die = ctx.newDie(null);
  let reason: Next = null;
  let sum = 0;
  let first: number | null = null;
  let exploded = false;
  for (;;) {
    const last = ctx.drawFor(die, reason ?? 'throw');
    first ??= last;
    sum += penetrate && exploded ? last - 1 : last;
    reason = next(last);
    if (reason === 'explosion') {
      exploded = true;
    } else if (reason === 'reroll') {
      // The die starts again, with none of its explosions.
      markOnce(die, 'r');
      sum = 0;
      first = null;
      exploded = false;
    } else {
      die.value = sum;
      die.natural = first;
      if (exploded) die.marks += '!';
      return die;
    }
  }
}

/** `!` and `!p`: every explosion is a new die. `!p` takes 1 off every draw of the chain after the first, rerolls included. */
function drawChain(ctx: DiceContext, next: (natural: number) => Next, penetrate: boolean, dice: Die[]): void {
  const head = ctx.newDie(null);
  let die = head;
  let reason: Next = null;
  for (let k = 0; ; k++) {
    const natural = ctx.drawFor(die, reason ?? 'throw');
    const value = penetrate && k > 0 ? natural - 1 : natural;
    reason = next(natural);
    if (reason === 'reroll') {
      markOnce(die, 'r');
      continue;
    }
    Object.assign(die, { natural, value });
    dice.push(die);
    if (reason === null) return;
    die.marks += '!';
    die = ctx.newDie(head);
  }
}

/** The ordinary dice, with their explosions and rerolls. An average only has the middle of the faces. */
function drawPlain(ctx: DiceContext, drawing: Drawing, quantity: number): Drawn {
  const { node, min, max, supply } = ctx;
  const { faces } = node;
  const { run, rules } = ctx.scope;
  const index = node.compares === 'position';
  const face: FaceOf = (natural) => (index ? natural - min + 1 : natural);
  const { explode, again } = drawing;
  if (supply && quantity > 0 && (explode || again.length > 0)) {
    // Nobody is asked to throw a die that never stops: the roll is going to fail.
    if (neverStops(drawing, face(min), face(max))) supply.exhaust();
    const key: unknown[] = [quantity, min, max, index, explode?.merge, explode?.penetrate, explode?.times];
    // The length of each list is in the key, so the conditions of one do not read as the ones of the next.
    for (const conds of [explode?.conds ?? [], ...again.map((r) => r.conds)]) {
      key.push(conds.length);
      for (const { op, value } of conds) key.push(op, value);
    }
    for (const { times } of again) key.push(times);
    supply.follow(
      key,
      () => supply.firsts.map(({ thrownId, number }) => ({ thrownId, head: thrownId, merge: explode?.merge === true, given: number, want: null, after: nextTest(drawing, face) })),
      ctx.faceOf,
    );
  }
  const dice: Die[] = [];
  for (let i = 0; i < quantity; i++) {
    if (ctx.average) {
      if (rules.countsSavedFormulas) run.rolled++;
      // Safeguard S19 (docs/safeguards.md): nothing is drawn, and the die is made all the same.
      spendSteps(run);
      dice.push(ctx.newDie(null, faces.type === 'list' ? faces.values.reduce((a, b) => a + b, 0) / faces.values.length : (min + max) / 2));
    } else if (explode?.merge) {
      dice.push(drawMerged(ctx, nextTest(drawing, face), explode.penetrate));
    } else {
      drawChain(ctx, nextTest(drawing, face), explode?.penetrate === true, dice);
    }
  }
  return { dice, shownText: null };
}

function drawDice(ctx: DiceContext, drawing: Drawing, quantity: number): Drawn {
  const { faces } = ctx.node;
  if (faces.type === 'digits') return drawDigits(ctx, faces.digits, quantity);
  if (faces.type === 'stunt') return drawStunt(ctx);
  return drawPlain(ctx, drawing, quantity);
}

// The result

/** Critical dice, by the final value: a step may have changed it since the draw. */
function markCritical(node: DiceNode, dice: readonly Die[], drawing: Drawing): void {
  const tests = (conds: Cond[]): ValueTest[] => conds.map((cond) => (value) => matches(cond, value));
  for (const die of dice) Object.assign(die, criticalOf(die, node.critical.extremes, tests(drawing.cs), tests(drawing.cf)));
}

export function rollDice(node: DiceNode, scope: Scope, level: number, traced: boolean): Evaluated {
  const { run, rules } = scope;
  const { steps } = node;
  const counting = steps.some((s) => s.type === 'count');
  const matching = steps.some((s) => s.type === 'match' && s.gives === 'matches');
  if (run.average && rules.averageOfCount === 'error' && (counting || matching)) throw new DiceError(message('noAverage'));

  // What the term collects for the trace: the count, the faces and the targets that are not written as numbers.
  const side = run.tracing && level !== NOT_IN_TREE ? newSide(traced) : null;
  const { quantity, negative } = quantityOf(node, scope, level, side);
  const { min, max } = rangeOf(node.faces, scope, level, side);
  const drawing = drawingOf(node, scope, min, max, level, side);
  checkLimits(node, run, quantity, max);
  const ctx = contextOf(node, scope, quantity, min, max, level, side);

  const { dice, shownText } = drawDice(ctx, drawing, quantity);
  const state: DiceState = { dice, shown: null, score: null, match: null, late: null, clamp: null };
  applySteps(ctx, state);
  if (!run.average) markCritical(node, state.dice, drawing);
  if (state.score !== null || state.match?.gives === 'matches') for (const die of state.dice) die.counted = true;
  if (negative) for (const die of state.dice) die.minus = true;
  // A written count or `mt` wins over the score of an external modifier, because it comes later in the steps.
  const scored = state.score !== null && !counting;
  scope.terms.push({ dice: state.dice, plain: !counting && !scored && node.critical.extremes });

  // The total can be redone from the units that are still kept.
  const units: Unit[] = state.dice.map((die) => ({ value: die.value, kept: die.kept, dice: [die], die }));
  const total = (): number => {
    const { match, score } = state;
    const kept = units.filter((unit) => unit.kept);
    const raw = match?.gives === 'matches'
      ? repeated(
          kept.map((unit) => unit.value),
          match.count,
          match.cond,
        ).size
      : kept.reduce((sum, unit) => sum + (score ? score(unit.dice[0]) : unit.value), 0);
    return negative ? -raw : raw;
  };
  // Sorting only for show changes the order of the breakdown, and includes the discarded dice.
  addDiceSnippet(scope, node, state.shown ?? state.dice, negative, shownText);

  const sum = total();
  return {
    items: [{ value: numberValue(sum), dice: state.dice }],
    pool: {
      terms: [units],
      total: (unit) => (unit ? unit.value : total()),
      parts: counting || matching || scored ? 'value' : 'dice',
    },
    // Safeguard S30 (docs/safeguards.md): the function that makes the node is made by a function outside this one.
    trace: traced && side ? diceTrace(node.start, node.end, numberValue(sum === 0 ? 0 : sum), side, refsOf(state.dice), shownText) : null,
    nodes: 1 + (side?.nodes ?? 0),
  };
}
