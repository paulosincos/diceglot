/**
 * What makes the nodes of the tree of a formula, for every notation (decision D67): it fills in what was left out, and
 * refuses what the evaluator could not roll. A mistake of the program that wrote the notation is a `TypeError`. What a
 * formula can get wrong with a function or a modifier of the program is a `DiceError`, the same in every notation.
 *
 * Safeguard S68 (docs/safeguards.md): only this file makes nodes that the engine takes, and `check.ts` looks at the tree
 * when the reading ends.
 */
import type { FormulaArg, Operator, DiceNode, Explode, Faces, FormulaNode, FormulaNodeOf, Comparison, Reroll, Span, Step, SymbolDice, Target } from './ast.ts';
import { DiceError } from './errors.ts';
import type { RollFunction } from './functions/types.ts';
import { message } from './messages.ts';
import type { DiceModifier } from './modifiers/types.ts';

/**
 * A step of a die or of a group, as a notation gives it to `Build`: what is left out gets the most common value.
 *
 * @category Notations
 */
export type StepInput =
  /** `low` and `high` are the bounds, and null (or nothing) is no bound. */
  | { type: 'clamp'; low?: number | null; high?: number | null }
  /**
   * On the largest face, or on a target. `times` is 1 when absent, and `merge` and `penetrate` are false. `among` is `'all'`:
   * say `'kept'` when the step can come after a `keep` or a `drop`.
   */
  | ({ type: 'explode'; among?: 'kept' | 'all' } & Partial<Explode>)
  /** On the smallest face, or on a target. `times` is 1 when absent, and `among` is `'all'`, as in `explode`. */
  | ({ type: 'reroll'; among?: 'kept' | 'all' } & Partial<Reroll>)
  | { type: 'unique' }
  | { type: 'uniqueInTurn'; times?: number; targets?: readonly Target[] }
  /** `count` is 1 when absent; `ties` is `'first'`, `skipLone` is false and `among` is `'kept'`. */
  | { type: 'keep' | 'drop'; which: 'high' | 'low'; count?: number; ties?: 'first' | 'last'; skipLone?: boolean; among?: 'kept' | 'all' }
  /**
   * A modifier of the program, from `ReadContext.modifiers`, with what the formula has after its name. `build` checks it: a number or a
   * target that is required and is not there, or a modifier that is not for groups, is an error of the formula.
   */
  | { type: 'custom'; name: string; modifier: DiceModifier; number?: number | null; target?: Target | null }
  /** `onBoth` is `'both'` when absent, `rollTargets` is `'once'` and `counts` is `'dice'`. */
  | { type: 'count'; successes: readonly Target[]; failures?: readonly Target[]; onBoth?: 'both' | 'failure' | 'success'; rollTargets?: 'once' | 'perDie'; counts?: 'dice' | 'total' }
  /** `count` is 2 when absent, and `gives` is `'sum'`. */
  | { type: 'match'; gives?: 'sum' | 'matches'; count?: number; target?: Target | null }
  /** `sorts` is `'breakdown'` when absent. */
  | { type: 'sort'; order: 'asc' | 'desc'; sorts?: 'dice' | 'breakdown' };

/**
 * A term of dice, as a notation gives it to `Build`. Only the faces are needed.
 *
 * @category Notations
 */
export interface DiceInput extends Span {
  /** How many dice. Null, or nothing, is one. */
  count?: FormulaNode | null;
  /** The faces; a number is a die from 1 to it. */
  faces: Faces | number;
  /** `'round'` when absent. */
  rounding?: DiceNode['rounding'];
  /** `'none'` when absent. */
  negativeCount?: DiceNode['negativeCount'];
  /** When a die is highlighted. `extremes` is true when absent: its largest face is a success and its smallest a failure, unless there are targets. */
  critical?: Partial<DiceNode['critical']>;
  /** `'value'` when absent. */
  compares?: DiceNode['compares'];
  /** What happens while each die is drawn. Nothing when absent. What is left out of an explosion or of a reroll is as in a step. */
  draw?: { explode?: Partial<Explode> | null; rerolls?: readonly Partial<Reroll>[] };
  /** What happens to the dice already rolled, in this order. */
  steps?: readonly StepInput[];
}

/**
 * Makes the nodes of a formula. Every position is an offset of the text given to `read`, from 0, and `end` is just past
 * the last character. A node has one place in the tree: read a piece again to use it twice.
 *
 * @category Notations
 */
export interface Build {
  /** A number written in the formula. */
  number(given: Span & { value: number }): FormulaNodeOf<'number'>;
  /** An expression in parentheses. */
  paren(given: Span & { expr: FormulaNode }): FormulaNodeOf<'paren'>;
  /** A sign before an expression. */
  sign(given: Span & { sign: '+' | '-'; expr: FormulaNode }): FormulaNodeOf<'sign'>;
  /** A calculation. It goes from the start of `left` to the end of `right` when it has no position of its own. */
  binary(given: Partial<Span> & { op: Operator; left: FormulaNode; right: FormulaNode }): FormulaNodeOf<'binary'>;
  /** The name of a number or of a saved formula, which `resolve` gives. */
  name(given: Span & { name: string }): FormulaNodeOf<'name'>;
  /** A call of a function. A name that is not in `ReadContext.functions`, or a wrong number of arguments, is an error of the formula. */
  call(given: Span & { name: string; args: readonly FormulaArg[] }): FormulaNodeOf<'call'>;
  /** A group of expressions, such as `{2d6, 1d8}kh1`. */
  group(given: Span & { args: readonly FormulaArg[]; steps?: readonly StepInput[]; stepsStart?: number | null }): FormulaNodeOf<'group'>;
  /** A term of dice. */
  dice(given: DiceInput): DiceNode;
  /** A table, which `table` of the configuration gives. */
  table(given: Span & { name: string; column?: number | null }): FormulaNodeOf<'table'>;
  /** An expression that is rolled on its own, and is worth a finished number. */
  inline(given: Span & { expr: FormulaNode }): FormulaNodeOf<'inline'>;
  /** Dice that show symbols, and not numbers: how many of each one of `Notation.symbols`. */
  symbols(given: Span & { dice: readonly SymbolDice[] }): FormulaNodeOf<'symbols'>;
}

type Given<K extends keyof Build> = Parameters<Build[K]>[0];

const OPS: readonly Comparison[] = ['=', '!=', '>', '>=', '<', '<=', 'never'];
const BINARY: readonly Operator[] = ['+', '-', '*', '/', '%', '**'];

function wrong(where: string, what: string): never {
  throw new TypeError(`The notation gave a wrong ${where}: ${what}.`);
}

function checkWhole(value: number, where: string, name: string, min = 0): void {
  if (!Number.isInteger(value) || value < min) wrong(where, `${name} must be a whole number from ${min}; it is ${value}`);
}

function checkChoice<T extends string>(value: T, where: string, name: string, choices: readonly T[]): void {
  if (!choices.includes(value)) wrong(where, `${name} must be ${choices.map((choice) => `"${choice}"`).join(' or ')}; it is ${JSON.stringify(value)}`);
}

function checkNumber(value: number, where: string, name: string): void {
  if (!Number.isFinite(value)) wrong(where, `${name} must be a number; it is ${value}`);
}

/** A node that a field needs. Whether `build` made it is seen when the reading ends. */
function checkNode(node: unknown, where: string, name: string): void {
  if (typeof node !== 'object' || node === null) wrong(where, `it has no ${name}`);
}

/** A list that a field needs. */
function checkList(list: unknown, where: string, name: string): void {
  if (!Array.isArray(list)) wrong(where, `${name} must be a list`);
}

/** Safeguard S68 (docs/safeguards.md): what is not a node of its own has a position too, and the breakdown is cut with it. */
function checkSpan({ start, end }: Span, where: string): void {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) wrong(where, `it goes from ${start} to ${end}`);
}

/** The arguments of a call, or the expressions of a group. */
function checkArgs(args: readonly FormulaArg[], where: string): void {
  checkList(args, where, 'args');
  for (const arg of args) {
    checkNode(arg?.expr, `argument of a ${where}`, 'expr');
    checkSpan(arg, `argument of a ${where}`);
  }
}

function checkTarget(target: Target, where: string): void {
  if (!OPS.includes(target.op)) wrong(where, `a target has the comparison ${JSON.stringify(target.op)}`);
  if (target.op !== 'never') checkNode(target.value, `target of a ${where}`, 'value');
  checkSpan(target, `target of a ${where}`);
}

function checkTargets(targets: readonly Target[], where: string): void {
  checkList(targets, where, 'a list of targets');
  for (const target of targets) checkTarget(target, where);
}

/** `Infinity` is a number of times only while a die is drawn, where the limits of the roll stop it at each throw. */
function checkTimes(times: number, where: string, endless: boolean): void {
  if (!endless || times !== Infinity) checkWhole(times, where, 'times', 1);
}

function explodeOf({ merge = false, penetrate = false, times = 1, targets = [] }: Partial<Explode>, where: string, endless = false): Explode {
  checkTimes(times, where, endless);
  checkTargets(targets, where);
  return { merge, penetrate, times, targets };
}

function rerollOf({ times = 1, targets = [] }: Partial<Reroll>, where: string, endless = false): Reroll {
  checkTimes(times, where, endless);
  checkTargets(targets, where);
  return { times, targets };
}

function amongOf(among: 'kept' | 'all', where: string): 'kept' | 'all' {
  checkChoice(among, where, 'among', ['kept', 'all']);
  return among;
}

/** Safeguard S69 (docs/safeguards.md): what a modifier of the program says it takes holds in every notation. */
function customOf({ name, modifier, number = null, target = null }: Extract<StepInput, { type: 'custom' }>, where: string, ofGroup: boolean): Step {
  if (typeof modifier?.apply !== 'function') wrong(where, 'it has no modifier');
  const { takes, required, groups } = modifier;
  if (number !== null && (takes !== 'number' || !Number.isInteger(number))) wrong(where, `"${name}" takes ${takes === 'number' ? 'a whole number' : 'no number'}; it got ${number}`);
  if (target && takes !== 'target') wrong(where, `"${name}" takes no target`);
  if (target) checkTarget(target, where);
  if (ofGroup && !groups) throw new DiceError(message('modifierGroup', { name }));
  if (required && takes !== 'nothing' && number === null && target === null) throw new DiceError(message('conditionNumber', { condition: name }));
  return { type: 'custom', name, modifier, number, target };
}

/** The step with nothing left out. */
function stepOf(given: StepInput, ofGroup: boolean): Step {
  const where = `step "${given.type}"`;
  switch (given.type) {
    case 'clamp': {
      const { low = null, high = null } = given;
      if (low !== null) checkNumber(low, where, 'low');
      if (high !== null) checkNumber(high, where, 'high');
      return { type: 'clamp', low, high };
    }
    // Safeguard S10 (docs/safeguards.md): `among` is `'all'` when it is left out, because `'kept'` would move the draws of a notation that says nothing.
    case 'explode':
      return { type: 'explode', among: amongOf(given.among ?? 'all', where), ...explodeOf(given, where) };
    case 'reroll':
      return { type: 'reroll', among: amongOf(given.among ?? 'all', where), ...rerollOf(given, where) };
    case 'uniqueInTurn':
      return { type: 'uniqueInTurn', ...rerollOf(given, where) };
    case 'unique':
      return { type: 'unique' };
    case 'keep':
    case 'drop': {
      const { type, which, count = 1, ties = 'first', skipLone = false, among = 'kept' } = given;
      checkChoice(which, where, 'which', ['high', 'low']);
      checkChoice(ties, where, 'ties', ['first', 'last']);
      checkWhole(count, where, 'count');
      return { type, which, count, ties, skipLone, among: amongOf(among, where) };
    }
    case 'custom':
      return customOf(given, where, ofGroup);
    case 'count': {
      const { successes, failures = [], onBoth = 'both', rollTargets = 'once', counts = 'dice' } = given;
      checkTargets(successes, where);
      checkTargets(failures, where);
      checkChoice(onBoth, where, 'onBoth', ['both', 'failure', 'success']);
      checkChoice(rollTargets, where, 'rollTargets', ['once', 'perDie']);
      checkChoice(counts, where, 'counts', ['dice', 'total']);
      return { type: 'count', successes, failures, onBoth, rollTargets, counts };
    }
    case 'match': {
      const { gives = 'sum', count = 2, target = null } = given;
      checkChoice(gives, where, 'gives', ['sum', 'matches']);
      checkWhole(count, where, 'count');
      if (target) checkTarget(target, where);
      return { type: 'match', gives, count, target };
    }
    case 'sort': {
      const { order, sorts = 'breakdown' } = given;
      checkChoice(order, where, 'order', ['asc', 'desc']);
      checkChoice(sorts, where, 'sorts', ['dice', 'breakdown']);
      return { type: 'sort', order, sorts };
    }
    default:
      return wrong('step', `there is no step of the type ${JSON.stringify((given as { type: unknown }).type)}`);
  }
}

/** The steps of a group: the others act on dice, and a group has pieces. */
const OF_GROUP: readonly string[] = ['keep', 'drop', 'custom', 'count', 'sort'];

/** Safeguard S68 (docs/safeguards.md): a step that a group does not do is refused, and not left out in silence. */
function checkGroupSteps(steps: readonly StepInput[]): void {
  for (const step of steps) {
    if (!OF_GROUP.includes(step.type)) wrong('group', `a group does not take the step "${step.type}"`);
    if (step.type === 'count' && step.rollTargets === 'perDie') wrong('group', 'the targets of its count are rolled once');
    if ((step.type === 'keep' || step.type === 'drop') && step.skipLone) wrong('group', '`skipLone` is only for dice');
  }
  if (steps.filter(({ type }) => type === 'count').length > 1) wrong('group', 'it has more than one count');
}

/** The steps that throw a die again, or one more. */
const THROWS_AGAIN: readonly string[] = ['explode', 'reroll', 'unique', 'uniqueInTurn'];

function checkFaces(faces: Faces): void {
  checkNode(faces, 'dice', 'faces');
  switch (faces.type) {
    case 'range':
      if (!Number.isInteger(faces.min) || !Number.isInteger(faces.max)) wrong('dice', `its faces go from ${faces.min} to ${faces.max}`);
      return;
    case 'expr':
    case 'stunt':
      return;
    case 'list':
      if (faces.values.length === 0) wrong('dice', 'it has no faces');
      for (const value of faces.values) if (!Number.isInteger(value)) wrong('dice', `it has the face ${value}`);
      return;
    case 'digits':
      if (faces.digits.length === 0 || faces.digits.some((digit) => !Number.isInteger(digit) || digit < 0 || digit > 9)) wrong('dice', 'its digits are not digits');
      return;
    default:
      wrong('dice', `there are no faces of the type ${JSON.stringify((faces as { type: unknown }).type)}`);
  }
}

/** The `Build` of one reading. It lives as long as the reading, and `checkReading` (`check.ts`) asks it for the nodes it made. */
export class Builder implements Build {
  /** The nodes made and not yet found in the tree. A `Set` of one reading costs much less than a `WeakSet` of them all. */
  readonly made = new Set<FormulaNode>();
  private readonly functions: ReadonlyMap<string, RollFunction>;

  constructor(functions: ReadonlyMap<string, RollFunction>) {
    this.functions = functions;
  }

  private done<T extends FormulaNode>(node: T): T {
    const { type } = node;
    checkSpan(node, type);
    this.made.add(node);
    return node;
  }

  number({ value, start, end }: Given<'number'>) {
    checkNumber(value, 'number', 'value');
    return this.done({ type: 'number', value, start, end });
  }

  paren({ expr, start, end }: Given<'paren'>) {
    checkNode(expr, 'paren', 'expr');
    return this.done({ type: 'paren', expr, start, end });
  }

  sign({ sign, expr, start, end }: Given<'sign'>) {
    checkChoice(sign, 'sign', 'sign', ['+', '-']);
    checkNode(expr, 'sign', 'expr');
    return this.done({ type: 'sign', sign, expr, start, end });
  }

  binary({ op, left, right, start = left?.start, end = right?.end }: Given<'binary'>) {
    checkNode(left, 'binary', 'left');
    checkNode(right, 'binary', 'right');
    if (!BINARY.includes(op)) wrong('binary', `there is no operator ${JSON.stringify(op)}`);
    return this.done({ type: 'binary', op, left, right, start, end });
  }

  name({ name, start, end }: Given<'name'>) {
    if (typeof name !== 'string' || name === '') wrong('name', 'it is empty');
    return this.done({ type: 'name', name, start, end });
  }

  call({ name, args, start, end }: Given<'call'>) {
    // Safeguard S69 (docs/safeguards.md): the number of arguments that a function says it takes holds in every notation.
    const fn = this.functions.get(name);
    if (!fn) throw new DiceError(message('unknownFunction', { name, pos: start + 1 }));
    checkArgs(args, 'call');
    const { min, max } = fn.args;
    if (args.length < min || (max !== null && args.length > max)) throw new DiceError(message('functionArgs', { name }));
    return this.done({ type: 'call', name, args, start, end });
  }

  group({ args, steps = [], stepsStart = null, start, end }: Given<'group'>) {
    if (stepsStart !== null && (!Number.isInteger(stepsStart) || stepsStart < start || stepsStart > end)) wrong('group', `stepsStart is ${stepsStart}, and the group goes from ${start} to ${end}`);
    checkArgs(args, 'group');
    checkGroupSteps(steps);
    return this.done({ type: 'group', args, steps: steps.map((step) => stepOf(step, true)), stepsStart: stepsStart === end ? null : stepsStart, start, end });
  }

  dice(given: DiceInput) {
    const { count = null, rounding = 'round', negativeCount = 'none', critical = {}, compares = 'value', draw = {}, steps = [], start, end } = given;
    const { extremes = true, successes = [], failures = [] } = critical;
    const { explode = null, rerolls = [] } = draw;
    const faces: Faces = typeof given.faces === 'number' ? { type: 'range', min: 1, max: given.faces } : given.faces;
    checkChoice(rounding, 'dice', 'rounding', ['round', 'truncate']);
    checkChoice(negativeCount, 'dice', 'negativeCount', ['none', 'subtract']);
    checkChoice(compares, 'dice', 'compares', ['value', 'position']);
    checkFaces(faces);
    checkTargets(successes, 'dice');
    checkTargets(failures, 'dice');
    if (faces.type === 'digits' || faces.type === 'stunt') {
      // A new throw of one is not one number: each digit is a throw, and the three dice of a stunt go together.
      const again = explode ? 'explode' : rerolls.length > 0 ? 'reroll' : steps.find(({ type }) => THROWS_AGAIN.includes(type))?.type;
      if (again) wrong('dice', `dice of the type "${faces.type}" do not take "${again}"`);
    }
    return this.done({
      type: 'dice',
      count,
      rounding,
      negativeCount,
      faces,
      critical: { extremes, successes, failures },
      compares,
      draw: { explode: explode && explodeOf(explode, 'dice', true), rerolls: rerolls.map((reroll) => rerollOf(reroll, 'dice', true)) },
      steps: steps.map((step) => stepOf(step, false)),
      start,
      end,
    });
  }

  table({ name, column = null, start, end }: Given<'table'>) {
    if (typeof name !== 'string') wrong('table', 'its name is not a text');
    if (column !== null) checkWhole(column, 'table', 'column', 1);
    return this.done({ type: 'table', name, column, start, end });
  }

  inline({ expr, start, end }: Given<'inline'>) {
    checkNode(expr, 'inline', 'expr');
    return this.done({ type: 'inline', expr, start, end });
  }

  symbols({ dice, start, end }: Given<'symbols'>) {
    checkList(dice, 'symbols', 'dice');
    for (const die of dice) {
      checkWhole(die.count, 'symbols', 'count');
      checkSpan(die, 'die of symbols');
    }
    return this.done({ type: 'symbols', dice, start, end });
  }
}
