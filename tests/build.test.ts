/** What a notation is written with (D67): `build` makes the nodes, and the engine looks at the tree it gets (Safeguard S68). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { countNodes } from '../src/ast.ts';
import type { FormulaNode, FormulaNodeOf, Step, Target } from '../src/ast.ts';
import { Builder } from '../src/build.ts';
import type { StepInput } from '../src/build.ts';
import { checkReading } from '../src/check.ts';
import { DEFAULT_SETTINGS } from '../src/config/resolve.ts';
import { DiceError } from '../src/errors.ts';
import { evaluateFormula } from '../src/evaluator/index.ts';
import { NO_MODIFIERS, checkReserved, extendModifiers } from '../src/modifiers/registry.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import type { RollFunction } from '../src/functions/types.ts';
import type { DiceModifier } from '../src/modifiers/types.ts';
import type { ReadContext, Reading } from '../src/notation.ts';
import { ALL } from './all.ts';
import { contextOf } from '../src/context.ts';
import { readWith, readersOf, rulesOf } from '../src/readers.ts';
import { faces, script } from './helpers.ts';

const NOTHING: ReadonlyMap<string, RollFunction> = new Map();
const build = new Builder(BUILT_IN);
const at = { start: 0, end: 1 };
const one = (): FormulaNodeOf<'number'> => build.number({ value: 1, ...at });
const target = (op: Target['op'] = '='): Target => ({ op, value: one(), ...at });
const anything = (value: unknown): never => value as never;
const modifier = (takes: DiceModifier['takes'], more: Partial<DiceModifier> = {}): DiceModifier => ({ takes, required: false, groups: false, average: false, apply: () => undefined, ...more });
const RULES = { notation: 'mine' };
const code = (expected: string) => (e: unknown): boolean => e instanceof DiceError && e.detail.code === expected;

test('build fills in what was left out', () => {
  assert.deepEqual(build.dice({ faces: 6, start: 0, end: 2 }), {
    type: 'dice',
    count: null,
    rounding: 'round',
    negativeCount: 'none',
    faces: { type: 'range', min: 1, max: 6 },
    critical: { extremes: true, successes: [], failures: [] },
    compares: 'value',
    draw: { explode: null, rerolls: [] },
    steps: [],
    start: 0,
    end: 2,
  });
  const left = build.number({ value: 1, start: 2, end: 3 });
  const right = build.number({ value: 2, start: 5, end: 6 });
  assert.deepEqual(build.binary({ op: '+', left, right }), { type: 'binary', op: '+', left, right, start: 2, end: 6 });
  assert.equal(build.sign({ sign: '+', expr: one(), ...at }).sign, '+');
  assert.equal(build.table({ name: 'T', ...at }).column, null);
  const group = build.group({ args: [{ expr: one(), ...at }], ...at });
  assert.deepEqual([group.steps, group.stepsStart], [[], null]);
  // A group with no text of steps has no place where it starts.
  assert.equal(build.group({ args: [{ expr: one(), ...at }], stepsStart: 1, ...at }).stepsStart, null);
  assert.equal(build.group({ args: [{ expr: one(), ...at }], stepsStart: 3, start: 0, end: 6 }).stepsStart, 3);
  // What is left out of `critical` and of `draw` is as when they are not there, and as in a step.
  const mark = target();
  assert.deepEqual(build.dice({ faces: 6, critical: { successes: [mark] }, ...at }).critical, { extremes: true, successes: [mark], failures: [] });
  assert.deepEqual(build.dice({ faces: 6, draw: { explode: {} }, ...at }).draw, { explode: { merge: false, penetrate: false, times: 1, targets: [] }, rerolls: [] });
  assert.deepEqual(build.dice({ faces: 6, draw: { rerolls: [{}, { times: Infinity, targets: [mark] }] }, ...at }).draw, {
    explode: null,
    rerolls: [
      { times: 1, targets: [] },
      { times: Infinity, targets: [mark] },
    ],
  });

  const steps: [StepInput, Step][] = [
    [{ type: 'clamp' }, { type: 'clamp', low: null, high: null }],
    [{ type: 'explode' }, { type: 'explode', among: 'all', merge: false, penetrate: false, times: 1, targets: [] }],
    [{ type: 'reroll' }, { type: 'reroll', among: 'all', times: 1, targets: [] }],
    [{ type: 'explode', among: 'kept' }, { type: 'explode', among: 'kept', merge: false, penetrate: false, times: 1, targets: [] }],
    [{ type: 'reroll', among: 'kept' }, { type: 'reroll', among: 'kept', times: 1, targets: [] }],
    [{ type: 'uniqueInTurn' }, { type: 'uniqueInTurn', times: 1, targets: [] }],
    [{ type: 'unique' }, { type: 'unique' }],
    [{ type: 'keep', which: 'high' }, { type: 'keep', which: 'high', count: 1, ties: 'first', skipLone: false, among: 'kept' }],
    [{ type: 'drop', which: 'low', among: 'all' }, { type: 'drop', which: 'low', count: 1, ties: 'first', skipLone: false, among: 'all' }],
    [{ type: 'count', successes: [] }, { type: 'count', successes: [], failures: [], onBoth: 'both', rollTargets: 'once', counts: 'dice' }],
    [{ type: 'match' }, { type: 'match', gives: 'sum', count: 2, target: null }],
    [{ type: 'sort', order: 'asc' }, { type: 'sort', order: 'asc', sorts: 'breakdown' }],
  ];
  for (const [given, full] of steps) assert.deepEqual(build.dice({ faces: 6, steps: [given], ...at }).steps, [full], given.type);
});

test('build refuses what the engine could not roll, with a TypeError that says what it is (Safeguard S68)', () => {
  const step = (given: unknown) => () => build.dice({ faces: 6, steps: [anything(given)], ...at });
  const bad: [string, () => unknown, RegExp][] = [
    ['a position that is not whole', () => build.number({ value: 1, start: 0.5, end: 1 }), /number: it goes from 0.5 to 1/],
    ['an end before the start', () => build.number({ value: 1, start: 3, end: 1 }), /it goes from 3 to 1/],
    ['a start before the text', () => build.number({ value: 1, start: -1, end: 1 }), /it goes from -1/],
    ['a number that is not one', () => build.number({ value: NaN, ...at }), /value must be a number/],
    ['an operator that does not exist', () => build.binary({ op: anything('^'), left: one(), right: one() }), /no operator "\^"/],
    ['a sign that is not one', () => build.sign({ sign: anything('*'), expr: one(), ...at }), /sign must be "\+" or "-"; it is "\*"/],
    ['an empty name', () => build.name({ name: '', ...at }), /name: it is empty/],
    ['a name of a table that is not a text', () => build.table({ name: anything(1), ...at }), /table: its name/],
    ['a column of a table that is not one', () => build.table({ name: 'T', column: 0, ...at }), /column/],
    ['faces that are not whole', () => build.dice({ faces: 2.5, ...at }), /faces go from 1 to 2.5/],
    ['an empty list of faces', () => build.dice({ faces: { type: 'list', values: [] }, ...at }), /no faces/],
    ['a face that is not whole', () => build.dice({ faces: { type: 'list', values: [1, 1.5] }, ...at }), /the face 1.5/],
    ['a digit that is not one', () => build.dice({ faces: { type: 'digits', digits: [6, 10] }, ...at }), /digits/],
    ['faces of another type', () => build.dice({ faces: anything({ type: 'odd' }), ...at }), /no faces of the type "odd"/],
    ['a comparison that does not exist', () => build.dice({ faces: 6, draw: { rerolls: [{ targets: [{ ...target(), op: anything('~') }] }] }, ...at }), /comparison "~"/],
    ['an explosion of a draw that never happens', () => build.dice({ faces: 6, draw: { explode: { times: 0 } }, ...at }), /times must be a whole number from 1/],
    ['a reroll of a draw of half a time', () => build.dice({ faces: 6, draw: { rerolls: [{ times: 1.5 }] }, ...at }), /times/],
    ['a negative count of nothing', () => build.dice({ faces: 6, negativeCount: anything('flip'), ...at }), /negativeCount must be/],
    ['steps that start out of the group', () => build.group({ args: [], stepsStart: 9, ...at }), /stepsStart is 9, and the group goes from 0 to 1/],
    ['a number for a modifier that takes none', step({ type: 'custom', name: 'x', modifier: modifier('nothing'), number: 1 }), /"x" takes no number; it got 1/],
    ['half a number for a modifier', step({ type: 'custom', name: 'x', modifier: modifier('number'), number: 1.5 }), /"x" takes a whole number; it got 1.5/],
    ['a target for a modifier that takes none', step({ type: 'custom', name: 'x', modifier: modifier('number'), target: target() }), /"x" takes no target/],
    ['a step that does not exist', step({ type: 'again' }), /no step of the type "again"/],
    ['a clamp that is not a number', step({ type: 'clamp', low: NaN }), /low must be a number/],
    ['an explosion that never happens', step({ type: 'explode', times: 0 }), /times must be a whole number from 1/],
    ['a reroll without an end', step({ type: 'reroll', times: Infinity }), /times/],
    ['a keep of no side', step({ type: 'keep' }), /which must be "high" or "low"; it is undefined/],
    ['a drop of less than nothing', step({ type: 'drop', which: 'low', count: -1 }), /count must be a whole number from 0/],
    ['a modifier that is not one', step({ type: 'custom', name: 'x', modifier: {} }), /it has no modifier/],
    ['a sort of no order', step({ type: 'sort' }), /order must be "asc" or "desc"/],
    ['a tie of nobody', step({ type: 'keep', which: 'high', ties: 'none' }), /ties must be/],
    ['a keep among nobody', step({ type: 'keep', which: 'high', among: true }), /among must be .* it is true/],
    ['an explosion among nobody', step({ type: 'explode', among: 'none' }), /step "explode": among must be/],
    ['a reroll among nobody', step({ type: 'reroll', among: false }), /step "reroll": among must be .* it is false/],
    ['both of nothing', step({ type: 'count', successes: [], onBoth: false }), /onBoth must be "both" or "failure" or "success"/],
    ['targets rolled never', step({ type: 'count', successes: [], rollTargets: 'never' }), /rollTargets must be/],
    ['a count of nothing', step({ type: 'count', successes: [], counts: 'all' }), /counts must be/],
    ['a match that gives nothing', step({ type: 'match', gives: 'mt' }), /gives must be/],
    ['a sort of nothing', step({ type: 'sort', order: 'asc', sorts: 'all' }), /sorts must be/],
    ['a rounding that does not exist', () => build.dice({ faces: 6, rounding: anything('up'), ...at }), /rounding must be/],
    ['a comparison with nothing', () => build.dice({ faces: 6, compares: anything('index'), ...at }), /compares must be/],
    ['a match of half a die', step({ type: 'match', count: 0.5 }), /count/],
    ['no faces', () => build.dice(anything({ ...at })), /dice: it has no faces/],
    ['a calculation with no left', () => build.binary(anything({ op: '+', right: one() })), /binary: it has no left/],
    ['a calculation with no right', () => build.binary(anything({ op: '+', left: one() })), /binary: it has no right/],
    ['parentheses around nothing', () => build.paren(anything({ ...at })), /paren: it has no expr/],
    ['a sign before nothing', () => build.sign(anything({ sign: '-', ...at })), /sign: it has no expr/],
    ['nothing in an inline roll', () => build.inline(anything({ ...at })), /inline: it has no expr/],
    ['a call with no arguments', () => build.call(anything({ name: 'max', ...at })), /call: args must be a list/],
    ['a group with no arguments', () => build.group(anything({ ...at })), /group: args must be a list/],
    ['an argument with nothing', () => build.call({ name: 'max', args: [anything(undefined)], ...at }), /argument of a call: it has no expr/],
    ['an argument with no position', () => build.call({ name: 'max', args: [anything({ expr: one() })], ...at }), /argument of a call: it goes from undefined to undefined/],
    ['a target with no position', step({ type: 'match', target: { op: '=', value: one() } }), /target of a step "match": it goes from undefined/],
    ['a target with no value', step({ type: 'match', target: { op: '=', ...at } }), /target of a step "match": it has no value/],
    ['a count with no successes', step({ type: 'count' }), /a list of targets must be a list/],
    ['symbols with no dice', () => build.symbols(anything({ ...at })), /symbols: dice must be a list/],
    ['a die of symbols with no position', () => build.symbols({ dice: [anything({ count: 1, name: 'a' })], ...at }), /die of symbols: it goes from undefined/],
    ...(['explode', 'reroll', 'unique', 'uniqueInTurn', 'clamp', 'match'] as const).map((type): [string, () => unknown, RegExp] => [`a group with ${type}`, () => build.group({ args: [], steps: [{ type }], ...at }), new RegExp(`group: a group does not take the step "${type}"`)]),
    ['a group with two counts', () => build.group({ args: [], steps: [{ type: 'count', successes: [] }, { type: 'count', successes: [] }], ...at }), /group: it has more than one count/],
    ['a group with a target for each die', () => build.group({ args: [], steps: [{ type: 'count', successes: [], rollTargets: 'perDie' }], ...at }), /targets of its count are rolled once/],
    ['a group that skips one alone', () => build.group({ args: [], steps: [{ type: 'keep', which: 'high', skipLone: true }], ...at }), /`skipLone` is only for dice/],
    ['a count of symbols that is not one', () => build.symbols({ dice: [{ count: -1, name: 'a', ...at }], ...at }), /symbols: count/],
  ];
  for (const [what, make, pattern] of bad) {
    assert.throws(make, (e: unknown) => e instanceof TypeError && /^The notation gave a wrong /.test(e.message) && pattern.test(e.message), what);
  }
});

test('the tree of a notation is checked before it is rolled: made by build, each node once, inside the text (Safeguard S68)', () => {
  const check = (reading: unknown, length = 5) => () => checkReading(reading as Reading, build, length, RULES, 100);
  const shared = one();
  const bad: [string, () => unknown, RegExp][] = [
    ['a tree made by hand', check({ tree: { type: 'number', value: 1, ...at } }), /the node "number" at 0 was not made by `build` in this reading/],
    
    ['a node in two places', check({ tree: build.binary({ op: '+', left: shared, right: shared }) }), /"number" at 0 is in two places: read the piece again to use it twice/],
    ['a node past the end of the text', check({ tree: build.number({ value: 1, start: 0, end: 9 }) }), /ends at 9, and the text has 5/],
    ['an end past the text', check({ tree: one(), end: 6 }), /the formula ends at 6/],
    ['dice of symbols of a notation that has none', check({ tree: build.symbols({ dice: [{ count: 1, name: 'coin', ...at }], ...at }) }), /there is no die "coin" in its `symbols`/],
    ['an end that is not whole', check({ tree: one(), end: 1.5 }), /the formula ends at 1.5/],
  ];
  for (const [what, run, pattern] of bad) {
    assert.throws(run, (e: unknown) => e instanceof TypeError && /^The notation "mine" gave a wrong tree: /.test(e.message) && pattern.test(e.message), what);
  }
  // Everywhere a node can be.
  const loose = (): FormulaNode => ({ type: 'number', value: 1, ...at });
  const mark = (): Target => ({ op: '=', value: loose(), ...at });
  const holders: [string, () => FormulaNode][] = [
    ['the left of a calculation', () => build.binary({ op: '+', left: loose(), right: one() })],
    ['the right of a calculation', () => build.binary({ op: '+', left: one(), right: loose() })],
    ['parentheses', () => build.paren({ expr: loose(), ...at })],
    ['a sign', () => build.sign({ sign: '-', expr: loose(), ...at })],
    ['an inline roll', () => build.inline({ expr: loose(), ...at })],
    ['a call', () => build.call({ name: 'max', args: [{ expr: loose(), ...at }], ...at })],
    ['a group', () => build.group({ args: [{ expr: loose(), ...at }], ...at })],
    ['a count', () => build.dice({ count: loose(), faces: 6, ...at })],
    ['faces', () => build.dice({ faces: { type: 'expr', expr: loose() }, ...at })],
    ['a success', () => build.dice({ faces: 6, critical: { extremes: false, successes: [mark()], failures: [] }, ...at })],
    ['a failure', () => build.dice({ faces: 6, critical: { extremes: false, successes: [], failures: [mark()] }, ...at })],
    ['an explosion', () => build.dice({ faces: 6, draw: { explode: { targets: [mark()] } }, ...at })],
    ['a reroll', () => build.dice({ faces: 6, draw: { rerolls: [{ targets: [mark()] }] }, ...at })],
    ['a hit', () => build.dice({ faces: 6, steps: [{ type: 'count', successes: [mark()] }], ...at })],
    ['a match', () => build.dice({ faces: 6, steps: [{ type: 'match', target: mark() }], ...at })],
  ];
  for (const [what, make] of holders) assert.throws(check({ tree: make() }), /was not made by `build` in this reading/, what);
  // A node of another reading is not of this one.
  assert.throws(check({ tree: new Builder(NOTHING).number({ value: 1, ...at }) }), /in this reading/);
  // A tree that doubles at each level would cost 2^30 to walk: the first node found twice stops it.
  let node: FormulaNode = one();
  for (let level = 0; level < 30; level++) node = build.binary({ op: '+', left: node, right: node });
  assert.throws(check({ tree: node }), /in two places/);
  // A list that the notation changes after the node was made is looked at again.
  const hits = [target()];
  const late = build.dice({ faces: 6, steps: [{ type: 'count', successes: hits }], ...at });
  hits.push({ ...target(), value: { type: 'number', value: 1, ...at } });
  assert.throws(check({ tree: late }), /was not made by `build`/);
  // The targets of the steps are nodes of the tree too.
  const twice = target();
  assert.throws(check({ tree: build.dice({ faces: 6, steps: [{ type: 'reroll', targets: [twice, twice] }], ...at }) }), /in two places/);
});

test('the check counts the nodes as the limit of steps does, and a long chain does not overflow', () => {
  let node: FormulaNode = build.number({ value: 1, start: 0, end: 1 });
  for (let i = 0; i < 20_000; i++) node = build.binary({ op: '+', left: node, right: build.number({ value: 1, start: 0, end: 1 }) });
  assert.equal(checkReading({ tree: node }, build, 1, RULES, 100), 40_001);
  assert.equal(countNodes(node), 40_001);
  for (const definition of ALL) {
    const formula = { signs: '2g1y', basic: '(3d6+2)*4' }[definition.name as string] ?? '3d6kh2+4';
    const read = readWith(definition, formula, DEFAULT_SETTINGS);
    assert.equal(read.size, countNodes(read.node), definition.name);
  }
});

test('a notation written with the contract alone is read and rolled like the ones of the package', () => {
  // `3 of 6` is three dice of six faces; the largest one counts.
  const seen: ReadContext[] = [];
  const mine = {
    name: 'plain' as const,
    read(text: string, context: ReadContext): Reading {
      seen.push(context);
      const [, count, sides] = /^(\d+) of (\d+)$/.exec(text) ?? [];
      const end = text.length;
      return { tree: context.build.dice({ count: context.build.number({ value: Number(count), start: 0, end: count.length }), faces: Number(sides), steps: [{ type: 'keep', which: 'high' }], start: 0, end }) };
    },
  };
  const settings = { ...DEFAULT_SETTINGS, notations: ALL, random: script(faces(6, 2), faces(6, 5), faces(6, 3)) };
  const { read, readCell } = readersOf(settings);
  const outcome = evaluateFormula(readWith(mine, '3 of 6', settings), '3 of 6', settings, read, readCell);
  assert.equal(outcome.total, 5);
  assert.equal(seen[0].functions, settings.functions);
  // With functions of its own, it gets them in place of the ones of the program.
  const own = { ...mine, functions: { double: { args: { min: 1, max: 1 }, map: (n: number) => n * 2 } satisfies RollFunction } };
  readWith(own, '3 of 6', settings);
  assert.deepEqual([...seen[1].functions.keys()], ['double']);
  // The length is checked before the notation gets the text (Safeguard S21).
  assert.throws(() => readWith(mine, '1'.repeat(1001), settings), { name: 'DiceError' });
  assert.equal(seen.length, 2);
  assert.deepEqual(Object.keys(contextOf(settings)).sort(), ['build', 'functions', 'limits', 'modifiers']);
});

test('each notation checks the length on its own too, before it reads (Safeguard S21)', () => {
  const context = contextOf(DEFAULT_SETTINGS);
  for (const definition of ALL) {
    assert.throws(
      () => definition.read('1'.repeat(1001), context),
      (e: unknown) => e instanceof DiceError && e.detail.code === 'tooLong',
      definition.name,
    );
  }
});

test('build checks what a function and a modifier of the program say they take, as an error of the formula (Safeguard S69)', () => {
  const args = (count: number) => Array.from({ length: count }, () => ({ expr: one(), ...at }));
  for (const [name, count] of [['floor', 0], ['floor', 2], ['max', 0]] as const) {
    assert.throws(() => build.call({ name, args: args(count), ...at }), code('functionArgs'), `${name} with ${count}`);
  }
  assert.doesNotThrow(() => build.call({ name: 'max', args: args(40), ...at }));
  assert.throws(() => build.call({ name: 'nope', args: [], start: 4, end: 10 }), (e: unknown) => code('unknownFunction')(e) && /"nope" at position 5/.test((e as DiceError).message));

  const step = (given: DiceModifier, more: object = {}) => ({ type: 'custom' as const, name: 'top', modifier: given, ...more });
  const onDice = (given: StepInput) => () => build.dice({ faces: 6, steps: [given], ...at });
  const onGroup = (given: StepInput) => () => build.group({ args: args(1), steps: [given], ...at });
  assert.throws(onDice(step(modifier('number', { required: true }))), code('conditionNumber'));
  assert.throws(onDice(step(modifier('target', { required: true }))), code('conditionNumber'));
  assert.throws(onGroup(step(modifier('nothing'))), code('modifierGroup'));
  assert.doesNotThrow(onDice(step(modifier('number'))));
  assert.doesNotThrow(onDice(step(modifier('number', { required: true }), { number: 0 })));
  assert.doesNotThrow(onDice(step(modifier('target', { required: true }), { target: target() })));
  assert.doesNotThrow(onDice(step(modifier('nothing', { required: true }))));
  assert.doesNotThrow(onGroup(step(modifier('nothing', { groups: true }))));
});

test('a notation that does not look at the depth has the limit all the same (Safeguard S6)', () => {
  type Wrap = (expr: FormulaNode) => FormulaNode;
  const deep = (wrap: Wrap, times: number): FormulaNode => {
    let node: FormulaNode = one();
    for (let i = 0; i < times; i++) node = wrap(node);
    return node;
  };
  const check = (tree: FormulaNode) => () => checkReading({ tree }, build, 1, RULES, 10);
  const wraps: [string, Wrap][] = [
    ['parentheses', (expr) => build.paren({ expr, ...at })],
    ['inline rolls', (expr) => build.inline({ expr, ...at })],
    ['calls', (expr) => build.call({ name: 'max', args: [{ expr, ...at }], ...at })],
    ['groups', (expr) => build.group({ args: [{ expr, ...at }], ...at })],
    ['the left of a calculation in parentheses', (expr) => build.paren({ expr: build.binary({ op: '+', left: expr, right: one() }), ...at })],
  ];
  for (const [what, wrap] of wraps) {
    assert.doesNotThrow(check(deep(wrap, 9)), what);
    assert.throws(check(deep(wrap, 10)), code('tooDeep'), what);
  }
  // A number in faces, in a count or in a target is not a level, and neither is a sign before what is not a sign.
  const odd: [string, Wrap, number][] = [
    ['signs', (expr) => build.sign({ sign: '-', expr, ...at }), 11],
    ['faces', (expr) => build.dice({ faces: { type: 'expr', expr }, ...at }), 12],
    ['counts', (expr) => build.dice({ count: expr, faces: 6, ...at }), 12],
    ['targets', (value) => build.dice({ faces: 6, steps: [{ type: 'explode', targets: [{ op: '=', value, ...at }] }], ...at }), 12],
  ];
  for (const [what, wrap, first] of odd) {
    assert.doesNotThrow(check(deep(wrap, first - 1)), what);
    assert.throws(check(deep(wrap, first)), code('tooDeep'), what);
  }
  // A long sum is one level.
  assert.doesNotThrow(check(deep((left) => build.binary({ op: '+', left, right: one() }), 500)));
  // The mistake of the notation comes first.
  assert.throws(check(deep((expr) => build.paren({ expr, start: 0, end: 5 }), 50)), TypeError);
});

test('the engine never finds a tree deeper than the notation did: at the limit, what a notation reads is taken', () => {
  const inside = ['1', '-1', '1d6', '1d6>1d6', '1d6!>1d6', '2^-2^-2', '-1d6', '(1+1)d6', '4d6kh3', '1d(1+1)', 'max(1,2)', '{1d6,2}kh1', '[[1d6]]d8', '1d6>(1+1)', '1d[[1d6]]'];
  let read = 0;
  for (const definition of ALL) {
    for (const piece of inside) {
      for (let depth = 1; depth <= 6; depth++) {
        for (let parens = 0; parens <= 6; parens++) {
          const formula = '('.repeat(parens) + piece + ')'.repeat(parens);
          const settings = { ...DEFAULT_SETTINGS, limits: { ...DEFAULT_SETTINGS.limits, depth } };
          let taken = true;
          try {
            definition.read(formula, contextOf({ ...settings, functions: rulesOf(definition).functions ?? settings.functions }));
          } catch {
            taken = false;
          }
          if (!taken) continue;
          read++;
          assert.doesNotThrow(() => readWith(definition, formula, settings), `${definition.name} ${formula} depth ${depth}`);
        }
      }
    }
  }
  assert.ok(read > 500, String(read));
});

test('a notation with no modifiers of its own keeps no name for itself', () => {
  const top: DiceModifier = { takes: 'nothing', required: false, groups: true, average: false, apply: () => undefined };
  const add: [string, DiceModifier][] = [['khd', top]];
  const added = extendModifiers(NO_MODIFIERS, add, true);
  assert.doesNotThrow(() => checkReserved(added, [{ name: 'a' }, { name: 'b', modifierNames: [] }, { name: 'c', modifierNames: ['!', '>='] }]));
  assert.throws(() => checkReserved(added, [{ name: 'a' }, { name: 'b', modifierNames: ['kh', 'd'] }]), /reads as modifiers of the notation "b"/);
});
