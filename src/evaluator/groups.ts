/**
 * Rolls a group, `{a, b}` or `{4d6}`: the arguments are rolled first, and then
 * the modifiers keep, drop or count the pieces they gave. To the outside, the
 * group is a single piece worth its total.
 */
import { message } from '../messages.ts';
import type { FormulaArg, FormulaNode, Step, Target } from '../ast.ts';
import { DiceError } from '../errors.ts';
import type { RolledDie, RolledItem } from '../functions/types.ts';
import type { Highlight } from '../types.ts';
import type { ModifierArg } from '../modifiers/types.ts';
import { addHiddenSnippet } from './breakdown.ts';
import { runCustom } from './custom.ts';
import { joinHighlights } from './highlight.ts';
import { discard, markCount, picked } from './steps.ts';
import { branch, deeper, groupTrace, IN_LIST, newSide, NOT_IN_TREE } from './trace.ts';
import type { Side } from './trace.ts';
import { nodeValue } from './result.ts';
import type { Cond, Die, Evaluated, Pool, Run, Scope, Unit } from './types.ts';
import { matches, numberOf, numberValue, numeric, rollTargets, rolledTarget, scoreOf, some, uniqueDice } from './values.ts';

type GroupNode = Extract<FormulaNode, { type: 'group' }>;
type KeepOrDrop = Extract<Step, { type: 'keep' | 'drop' }>;
type Count = Extract<Step, { type: 'count' }>;
type Custom = Extract<Step, { type: 'custom' }>;

/** What the modifiers of the group do, with the targets of the count already rolled. */
interface GroupRules {
  keeps: KeepOrDrop[];
  drops: KeepOrDrop[];
  /** The external modifiers that act, each with its target already rolled. */
  customs: { step: Custom; arg: ModifierArg }[];
  counted: boolean;
  /** The count is of the total of the only expression, and not of its dice. */
  ofTotal: boolean;
  onBoth: Count['onBoth'];
  hits: Cond[];
  misses: Cond[];
  score: (value: number) => number;
}

/** What a group is made of once its pieces are known. */
interface Grouped {
  total: number;
  dice: Die[];
  elements?: RolledItem[];
  highlight?: Highlight;
  parts: Pool['parts'];
  /** What the modifiers kept and dropped: the units, as they are when the group is done. */
  units: Unit[];
}

/**
 * The targets of the external modifiers and then of the count are rolled
 * after the dice, in the order of the steps. Keeping and discarding draw
 * nothing, so this is the same as rolling each one in its turn.
 */
function groupRules(node: GroupNode, counted: Count | undefined, scope: Scope, level: number, side: Side | null): GroupRules {
  const keeps = node.steps.filter((s): s is KeepOrDrop => s.type === 'keep');
  const drops = node.steps.filter((s): s is KeepOrDrop => s.type === 'drop');
  const customs = node.steps
    // An average only runs the ones that ask for it.
    .filter((s): s is Custom => s.type === 'custom' && (!scope.run.average || s.modifier.average))
    .map((step) => {
      const cond = step.target ? { op: step.target.op, value: numberOf(step.target.value, scope, false, deeper(level, IN_LIST), side) } : null;
      return { step, arg: { number: step.number, test: cond && ((value: number) => matches(cond, value)) } };
    });
  const rolled = counted ? rollTargets([...counted.successes, ...counted.failures], scope, deeper(level, IN_LIST), side) : new Map<Target, Cond>();
  const hits = counted ? counted.successes.map((target) => rolledTarget(rolled, target)) : [];
  const misses = counted ? counted.failures.map((target) => rolledTarget(rolled, target)) : [];
  const onBoth = counted?.onBoth ?? 'both';
  return { keeps, drops, customs, counted: counted !== undefined, ofTotal: counted?.counts === 'total', onBoth, hits, misses, score: scoreOf(hits, misses, onBoth) };
}

/** The only kept die of a unit, the one that takes the mark of a count; null when there are none or several. */
function soleDie(unit: Unit): Die | null {
  const kept = unit.dice.filter((die) => die.kept);
  return kept.length === 1 ? kept[0] : null;
}

/**
 * The external modifiers, one after another, on the units that are still
 * kept. They can only discard: a group has no dice to draw again, and no
 * total of its own to change. Returns the units that are left.
 */
function customize(run: Run, before: Unit[], alive: Unit[], customs: GroupRules['customs']): Unit[] {
  const live = new Set(alive);
  for (const { step, arg } of customs) {
    const refuse = (): never => {
      throw new DiceError(message('modifierGroup', { name: step.name }));
    };
    runCustom<Unit>(run, step, arg, {
      alive: () => before.filter((unit) => live.has(unit)),
      isKept: (unit) => live.has(unit),
      piece: (unit) => ({
        get value() {
          return unit.value;
        },
        min: unit.die?.min ?? null,
        max: unit.die?.max ?? null,
      }),
      discard: (unit) => {
        live.delete(unit);
      },
      // Safeguard S59 (docs/safeguards.md): after a group an external modifier may not reroll or score.
      reroll: refuse,
      score: refuse,
    });
  }
  return before.filter((unit) => live.has(unit));
}

/** Keeps and discards among the units, by value (see `picked`). Then the dice that no kept unit uses are discarded. */
function keepAndDrop(run: Run, units: Unit[], rules: GroupRules): void {
  const before = units.filter((unit) => unit.kept);
  let alive = before;
  for (const m of rules.keeps) {
    const keep = picked(units, alive, m);
    alive = alive.filter((unit) => keep.has(unit));
  }
  for (const m of rules.drops) {
    const out = picked(units, alive, m);
    alive = alive.filter((unit) => !out.has(unit));
  }
  if (rules.customs.length > 0) alive = customize(run, before, alive, rules.customs);
  const used = new Set<RolledDie>(uniqueDice(alive.map((unit) => unit.dice)));
  // Safeguard S24 (docs/safeguards.md): a Set, not `alive.includes` for each unit, which is quadratic in a big group.
  const stays = new Set(alive);
  for (const unit of before) {
    if (stays.has(unit)) continue;
    unit.kept = false;
    discard(unit.dice.filter((die) => !used.has(die)));
  }
}

function hitsOf(values: readonly number[], rules: GroupRules): number {
  return values.reduce((sum, value) => sum + rules.score(value), 0);
}

/** Counts the units still kept, each by `valueOf`. The marks of a count inside the group give way to these. */
function countUnits(units: Unit[], valueOf: (unit: Unit) => number, rules: GroupRules): number {
  for (const die of uniqueDice(units.map((unit) => unit.dice))) die.marks = die.marks.replace(/[*-]/g, '');
  const kept = units.filter((unit) => unit.kept);
  for (const unit of kept) {
    const value = valueOf(unit);
    const die = soleDie(unit);
    if (die) markCount(die, some(rules.hits, value), some(rules.misses, value), rules.onBoth);
  }
  return hitsOf(kept.map(valueOf), rules);
}

/** One expression with its own pool: the pieces of the pool are what the modifiers act on. */
function groupOfPool(run: Run, only: Evaluated, pool: Pool, rules: GroupRules): Grouped {
  const item = only.items[0];
  const units: Unit[] = [];
  for (const term of pool.terms) for (const unit of term) units.push(unit);
  let total: number;
  if (pool.terms.length === 0) {
    // No dice of its own: only a count looks at it, and keeping or discarding does nothing.
    total = rules.counted ? hitsOf([pool.total()], rules) : pool.total();
  } else {
    if (rules.counted && !rules.ofTotal && pool.terms.length > 1) throw new DiceError(message('groupShape'));
    keepAndDrop(run, units, rules);
    if (rules.ofTotal) total = hitsOf([pool.total()], rules);
    else total = rules.counted ? countUnits(units, (unit) => pool.total(unit), rules) : pool.total();
  }
  const grouped: Grouped = { total, dice: uniqueDice([item.dice]), parts: rules.counted ? 'value' : pool.parts, units };
  if (item.highlight !== undefined) grouped.highlight = item.highlight;
  return grouped;
}

/** Several expressions, or one that gave a list: each result is an element worth its own value. */
function groupOfElements(run: Run, args: { arg: FormulaArg; ev: Evaluated }[], rules: GroupRules): Grouped {
  const sources: { item: RolledItem; label: string | undefined }[] = [];
  for (const { arg, ev } of args) for (const item of ev.items) sources.push({ item, label: arg.label ?? item.label });
  const units: Unit[] = sources.map(({ item }) => ({ value: numeric(item), kept: true, dice: item.dice as Die[] }));
  keepAndDrop(run, units, rules);
  const total = rules.counted ? countUnits(units, (unit) => unit.value, rules) : units.filter((unit) => unit.kept).reduce((sum, unit) => sum + unit.value, 0);
  const grouped: Grouped = { total, dice: uniqueDice(sources.map(({ item }) => item.dice)), parts: 'value', units };
  const keptItems = sources.filter((_, i) => units[i].kept);
  if (!rules.counted) {
    grouped.elements = keptItems.map(({ item, label }) => {
      const element: RolledItem = { value: item.value, dice: item.dice };
      if (label !== undefined) element.label = label;
      if (item.highlight !== undefined) element.highlight = item.highlight;
      return element;
    });
  }
  // A function may have set the highlight of a result; then only the marks of functions count, and not the dice.
  // An element without a mark of a function counts as having none, like the operands of a calculation.
  if (keptItems.some(({ item }) => item.highlight !== undefined)) {
    grouped.highlight = keptItems.reduce<Highlight>((all, { item }) => joinHighlights(all, item.highlight !== undefined ? item.highlight : null), null);
  }
  return grouped;
}

/** What the group kept and dropped, as plain data: a later group may still change the units. Outside `rollGroup`, so it holds only the units (Safeguard S30, docs/safeguards.md). */
function unitsOf(units: readonly Unit[]): { value: number; kept: boolean; dice: number[] }[] {
  return units.map((unit) => ({ value: unit.value === 0 ? 0 : unit.value, kept: unit.kept, dice: unit.dice.map((die) => die.id) }));
}

/** Makes the node of the trace of a group, from what it was made of. */
function groupNode(node: GroupNode, item: RolledItem, args: readonly Evaluated[], side: Side, units: readonly Unit[]): Evaluated['trace'] {
  return groupTrace(
    node.start,
    node.end,
    nodeValue([item]),
    args.map((arg) => branch(arg)),
    side.targets,
    unitsOf(units),
  );
}

export function rollGroup(node: GroupNode, scope: Scope, level: number, traced: boolean): Evaluated {
  const { run } = scope;
  const counted = node.steps.find((s): s is Count => s.type === 'count');
  if (run.average && counted && scope.rules.averageOfCount === 'error') throw new DiceError(message('noAverage'));

  // The modifiers leave the breakdown, like those of a die.
  if (node.stepsStart !== null) addHiddenSnippet(scope, node.stepsStart, node.end);

  const args = node.args.map((arg) => ({ arg, ev: run.evaluate(arg.expr, scope, true, deeper(level, IN_LIST)) }));
  const only = args.length === 1 ? args[0].ev : null;
  const pool = only && only.items.length === 1 ? only.pool : null;
  // What the group collects for the trace: the targets of its modifiers that are not written as numbers.
  const side = run.tracing && level !== NOT_IN_TREE ? newSide(traced) : null;
  const rules = groupRules(node, counted, scope, level, side);

  const { total, dice, elements, highlight, parts, units } = only && pool ? groupOfPool(run, only, pool, rules) : groupOfElements(run, args, rules);

  if (!Number.isFinite(total)) throw new DiceError(message('notFinite'));
  if (rules.counted) for (const die of dice) die.counted = true;
  // To the outside, the group is a single piece worth its total, and 0 if an outer group discards it.
  const whole: Unit = { value: total, kept: true, dice };
  const item: RolledItem = { value: numberValue(total), dice };
  if (highlight !== undefined) item.highlight = highlight;
  const result: Evaluated = {
    items: [item],
    pool: { terms: [[whole]], total: (unit) => (unit ? unit.value : whole.kept ? whole.value : 0), parts },
    trace: null,
    nodes: 1,
  };
  if (elements) result.elements = elements;
  if (side) {
    result.nodes += side.nodes;
    for (const { ev } of args) result.nodes += ev.nodes;
    if (traced) result.trace = groupNode(node, item, args.map(({ ev }) => ev), side, units);
  }
  return result;
}
