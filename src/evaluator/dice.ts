/**
 * Rolls a term of dice. The order of the draws is part of the behavior: the
 * quantity, the faces, the targets of the draw and of the critical, the dice,
 * the steps, and last the critical marks. The same random numbers must give
 * the same result.
 */
import { formatNumber } from '../format.ts';
import { message } from '../messages.ts';
import type { DiceNode, Faces, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { addDiceSnippet } from './breakdown.ts';
import { criticalOf } from './highlight.ts';
import type { ValueTest } from './highlight.ts';
import { applySteps, markRerolled, repeated } from './steps.ts';
import { MAX_DICE } from './types.ts';
import type { Cond, DiceContext, DiceState, Die, Evaluated, Run, Scope, Unit } from './types.ts';
import { matches, numberOf, numberValue, rollTargets, rolledTarget } from './values.ts';

/** The conditions of the draw, rolled before the dice. */
interface Drawing {
  /** Without a target, the largest face explodes. */
  explode: { mode: 'add' | 'merge' | 'penetrate'; cond: Cond } | null;
  /** Without a target, the smallest face is rolled again. */
  again: { once: boolean; cond: Cond }[];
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

const tooMany = (): DiceError => new DiceError(message('tooManyDice', { max: MAX_DICE }));

/** One more draw: it counts toward the limit of dice. */
function spend(run: Run): void {
  if (++run.rolled > MAX_DICE) throw tooMany();
}

// Before the dice

/** How many dice, and whether a negative quantity makes the total negative. */
function quantityOf(node: DiceNode, scope: Scope): { quantity: number; negative: boolean } {
  const rounds = node.quantity === 'round';
  const asked = node.count === null ? 1 : numberOf(node.count, scope, true);
  return {
    quantity: rounds ? Math.round(asked) : Math.abs(Math.trunc(asked)),
    negative: !rounds && Math.trunc(asked) < 0,
  };
}

/** The smallest and the largest face; a calculated one is rolled here. */
function rangeOf(faces: Faces, scope: Scope): { min: number; max: number } {
  switch (faces.kind) {
    case 'range':
      return { min: faces.min, max: faces.max };
    case 'expr':
      return { min: 1, max: Math.round(numberOf(faces.expr, scope)) };
    case 'list':
      return { min: Math.min(...faces.values), max: Math.max(...faces.values) };
    case 'digits':
      return { min: Number(faces.digits.map((d) => (d === 0 ? 0 : 1)).join('')), max: Number(faces.digits.join('')) };
    default:
      return { min: 1, max: 6 };
  }
}

/**
 * The targets of the explosion, the rerolls and the critical, all rolled
 * together in the order they were written. An average rolls no target and
 * draws nothing, so it has none of these.
 */
function drawingOf(node: DiceNode, scope: Scope, min: number, max: number): Drawing {
  if (scope.run.average) return { explode: null, again: [], cs: [], cf: [] };
  const { explode, rerolls } = node.draw;
  const targets: Target[] = [];
  if (explode?.target) targets.push(explode.target);
  for (const reroll of rerolls) if (reroll.target) targets.push(reroll.target);
  targets.push(...node.critical.success, ...node.critical.failure);
  const rolled = rollTargets(targets, scope);
  // A target of the draw compares the position of the face (1 to 3 on a Fate die) or its value.
  const index = node.targets === 'index';
  return {
    explode: explode
      ? { mode: explode.mode, cond: explode.target ? rolledTarget(rolled, explode.target) : { op: '=', value: index ? max - min + 1 : max } }
      : null,
    again: rerolls.map((reroll) => ({ once: reroll.once, cond: reroll.target ? rolledTarget(rolled, reroll.target) : { op: '=', value: index ? 1 : min } })),
    cs: node.critical.success.map((target) => rolledTarget(rolled, target)),
    cf: node.critical.failure.map((target) => rolledTarget(rolled, target)),
  };
}

function contextOf(node: DiceNode, scope: Scope, min: number, max: number): DiceContext {
  const { run } = scope;
  const { faces } = node;
  return {
    scope,
    node,
    average: run.average,
    min,
    max,
    newDie: (from, value = 0) => ({ min, max, value, natural: value, kept: true, from, marks: '', good: false, bad: false }),
    draw: () => {
      spend(run);
      const r = run.random();
      return faces.kind === 'list' ? faces.values[Math.floor(r * faces.values.length)] : min + Math.floor(r * (max - min + 1));
    },
  };
}

/** The errors of the quantity, before any die is drawn. */
function checkLimits(node: DiceNode, run: Run, quantity: number, max: number): void {
  const rounds = node.quantity === 'round';
  if (rounds && quantity > 0 && node.faces.kind === 'expr' && max < 1) throw new DiceError(message('noFaces'));
  if (rounds ? run.rolled + quantity > MAX_DICE : quantity > MAX_DICE) throw tooMany();
}

// The dice

/** `d66%`: one draw for each digit, read together as a number. A 0 digit is always 0 and draws nothing. */
function drawDigits(ctx: DiceContext, digits: readonly number[], quantity: number): Drawn {
  const { run } = ctx.scope;
  const dice: Die[] = [];
  const parts: string[] = [];
  for (let k = 0; k < quantity; k++) {
    if (ctx.average) {
      const v = digits.map((d) => (d === 0 ? 0 : (d + 1) / 2)).reduce((a, b) => a * 10 + b, 0);
      dice.push(ctx.newDie(null, v));
      parts.push(formatNumber(v));
      continue;
    }
    const drawn = digits.map((d) => {
      if (d === 0) return 0;
      spend(run);
      return 1 + Math.floor(run.random() * d);
    });
    dice.push(ctx.newDie(null, Number(drawn.join(''))));
    parts.push(drawn.join(','));
  }
  return { dice, shownText: `[${parts.join(' | ')}]` };
}

/** `dS`: three dice, and stunt points on doubles. */
function drawStunt(ctx: DiceContext): Drawn {
  const v = ctx.average ? [3.5, 3.5, 3.5] : [ctx.draw(), ctx.draw(), ctx.draw()];
  const doubles = !ctx.average && new Set(v).size < 3;
  if (doubles) ctx.scope.run.notes.push(message('stuntPoints', { points: v[2] }));
  return { dice: v.map((x) => ctx.newDie(null, x)), shownText: `[${v[0]}, ${v[1]}], ${v[2]}${doubles ? 'S' : ''}` };
}

/** `ro` rerolls once per die written, counting its whole chain of explosions: the test it gives is for one die. */
function rerollTest(again: Drawing['again']): (value: number) => boolean {
  let onceUsed = false;
  return (value) => {
    if (again.some((r) => !r.once && matches(r.cond, value))) return true;
    if (onceUsed || !again.some((r) => r.once && matches(r.cond, value))) return false;
    onceUsed = true;
    return true;
  };
}

/** `!!`: one die that adds every explosion; the last face decides the explosion and the reroll. */
function drawMerged(ctx: DiceContext, again: Drawing['again'], explode: NonNullable<Drawing['explode']>, face: FaceOf): Die {
  const rerolls = rerollTest(again);
  const die = ctx.newDie(null);
  for (;;) {
    let sum = 0;
    let first: number | null = null;
    let last: number;
    let exploded = false;
    for (;;) {
      last = ctx.draw();
      if (first === null) first = last;
      sum += last;
      if (!matches(explode.cond, face(last))) break;
      exploded = true;
    }
    if (rerolls(face(last))) {
      markRerolled(die);
      continue;
    }
    die.value = sum;
    die.natural = first;
    if (exploded) die.marks += '!';
    return die;
  }
}

/** `!` and `!p`: every explosion is a new die. `!p` takes 1 off every draw of the chain after the first, rerolls included. */
function drawChain(ctx: DiceContext, again: Drawing['again'], explode: Drawing['explode'], face: FaceOf, dice: Die[]): void {
  const rerolls = rerollTest(again);
  const head = ctx.newDie(null);
  let die = head;
  for (let k = 0; ; k++) {
    const natural = ctx.draw();
    const value = explode?.mode === 'penetrate' && k > 0 ? natural - 1 : natural;
    if (explode && matches(explode.cond, face(natural))) {
      Object.assign(die, { natural, value });
      die.marks += '!';
      dice.push(die);
      die = ctx.newDie(head);
    } else if (rerolls(face(natural))) {
      markRerolled(die);
    } else {
      Object.assign(die, { natural, value });
      dice.push(die);
      return;
    }
  }
}

/** The ordinary dice, with their explosions and rerolls. An average only has the middle of the faces. */
function drawPlain(ctx: DiceContext, drawing: Drawing, quantity: number): Drawn {
  const { node, min, max } = ctx;
  const { faces } = node;
  const { run, rules } = ctx.scope;
  const index = node.targets === 'index';
  const face: FaceOf = (natural) => (index ? natural - min + 1 : natural);
  const dice: Die[] = [];
  for (let i = 0; i < quantity; i++) {
    if (ctx.average) {
      if (rules.countsNames) run.rolled++;
      dice.push(ctx.newDie(null, faces.kind === 'list' ? faces.values.reduce((a, b) => a + b, 0) / faces.values.length : (min + max) / 2));
    } else if (drawing.explode?.mode === 'merge') {
      dice.push(drawMerged(ctx, drawing.again, drawing.explode, face));
    } else {
      drawChain(ctx, drawing.again, drawing.explode, face, dice);
    }
  }
  return { dice, shownText: null };
}

function drawDice(ctx: DiceContext, drawing: Drawing, quantity: number): Drawn {
  const { faces } = ctx.node;
  if (faces.kind === 'digits') return drawDigits(ctx, faces.digits, quantity);
  if (faces.kind === 'stunt') return drawStunt(ctx);
  return drawPlain(ctx, drawing, quantity);
}

// The result

/** Critical dice, by the final value: a step may have changed it since the draw. */
function markCritical(node: DiceNode, dice: readonly Die[], drawing: Drawing): void {
  const tests = (conds: Cond[]): ValueTest[] => conds.map((cond) => (value) => matches(cond, value));
  for (const die of dice) Object.assign(die, criticalOf(die, node.critical.faces, tests(drawing.cs), tests(drawing.cf)));
}

export function rollDice(node: DiceNode, scope: Scope): Evaluated {
  const { run, rules } = scope;
  const { steps } = node;
  const counting = steps.some((s) => s.type === 'count');
  const distinct = steps.some((s) => s.type === 'match' && s.distinct);
  if (run.average && !rules.averageCounts && (counting || distinct)) throw new DiceError(message('noAverage'));

  const { quantity, negative } = quantityOf(node, scope);
  const { min, max } = rangeOf(node.faces, scope);
  const drawing = drawingOf(node, scope, min, max);
  const ctx = contextOf(node, scope, min, max);
  checkLimits(node, run, quantity, max);

  const { dice, shownText } = drawDice(ctx, drawing, quantity);
  const state: DiceState = { dice, shown: null, score: null, match: null, late: null };
  applySteps(ctx, state);
  if (!run.average) markCritical(node, state.dice, drawing);
  // A written count or `mt` wins over the score of an external modifier, because it comes later in the steps.
  const scored = state.score !== null && !counting;
  scope.terms.push({ dice: state.dice, plain: !counting && !scored && node.critical.faces });

  // The total can be redone from the units that are still kept.
  const units: Unit[] = state.dice.map((die) => ({ value: die.value, kept: die.kept, dice: [die], die }));
  const total = (): number => {
    const { match, score } = state;
    const kept = units.filter((unit) => unit.kept);
    const raw = match?.distinct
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

  return {
    items: [{ value: numberValue(total()), dice: state.dice }],
    pool: {
      terms: [units],
      total: (unit) => (unit ? unit.value : total()),
      parts: counting || distinct || scored ? 'value' : 'dice',
    },
  };
}
