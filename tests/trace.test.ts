/**
 * The trace of a result (`outcome.trace`): one test for each kind of node, the
 * nodes that are left out (`omitted`, `limits.traceNodes`) and `detail`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILT_IN } from '../src/functions/registry.ts';
import { DEFAULT_LIMITS, MAX_LIMITS, random, tryRoll, nodeText, traceChildren } from './all.ts';
import type { FunctionContext, Outcome, RollOptions, TraceNode } from './all.ts';
import { faces, fns, levelsOf } from './helpers.ts';

/** Rolls with a scripted source and gives the outcome. */
function rolled(formula: string, source: number[], options: RollOptions = {}, notation: string = 'plain'): Outcome {
  const result = tryRoll(formula, { notation, random: random.sequence(source), ...options });
  assert.ok(result.ok, result.ok ? '' : result.error.text);
  return result;
}

/** The trace of an outcome, which has one with the default `detail`. */
function traceOf(out: Outcome): TraceNode {
  assert.ok(out.trace, 'the result has a trace');
  return out.trace;
}

/** A node of a kind, which the type of the test has to know. */
function kind<K extends TraceNode['kind']>(node: TraceNode, wanted: K): Extract<TraceNode, { kind: K }> {
  assert.equal(node.kind, wanted);
  return node as Extract<TraceNode, { kind: K }>;
}

test('number, paren, unary and binary: the places they take in the formula and what they gave', () => {
  const formula = '(1+2)*-3';
  const out = rolled(formula, []);
  const root = kind(traceOf(out), 'binary');
  assert.deepEqual([root.op, root.start, root.end, root.value], ['*', 0, 8, { kind: 'number', value: -9 }]);
  const paren = kind(root.left, 'paren');
  assert.deepEqual([paren.start, paren.end, nodeText(paren, formula), paren.value], [0, 5, '(1+2)', { kind: 'number', value: 3 }]);
  const sum = kind(paren.expr, 'binary');
  assert.deepEqual([sum.op, nodeText(sum, formula), nodeText(sum.left, formula), nodeText(sum.right, formula)], ['+', '1+2', '1', '2']);
  assert.equal(kind(sum.left, 'number').value.kind === 'number' && sum.left.value.value, 1);
  const sign = kind(root.right, 'unary');
  assert.deepEqual([sign.sign, nodeText(sign, formula), sign.value], ['-', '-3', { kind: 'number', value: -3 }]);
  assert.deepEqual([kind(sign.expr, 'number').start, sign.expr.end], [7, 8]);
});

test('the root of the trace takes the place of the formula without the spaces around it', () => {
  const out = rolled(' 2d6 + 3 ', faces(6, 4, 2));
  const root = traceOf(out);
  assert.deepEqual([root.kind, 'start' in root && root.start, 'end' in root && root.end], ['binary', 1, 8]);
});

test('dice: the calculated count, the calculated faces, the rolled targets and the dice with their ids and marks', () => {
  const count = rolled('(1d4)d6', [...faces(4, 2), ...faces(6, 3, 5)]);
  const a = kind(traceOf(count), 'dice');
  assert.deepEqual([nodeText(a, '(1d4)d6'), a.faces, a.targets, a.shown], ['(1d4)d6', null, [], null]);
  assert.deepEqual([kind(a.count as TraceNode, 'dice').dice, a.dice], [[{ id: 0, kept: true }], [{ id: 1, kept: true }, { id: 2, kept: true }]]);
  assert.equal(nodeText(a.count as TraceNode, '(1d4)d6'), '1d4');

  const calculated = rolled('d(2+4)', faces(6, 4));
  const b = kind(traceOf(calculated), 'dice');
  assert.equal(b.count, null);
  assert.equal(nodeText(b.faces as TraceNode, 'd(2+4)'), '2+4');
  assert.equal(kind(b.faces as TraceNode, 'binary').value.kind === 'number' && (b.faces as { value: { value: number } }).value.value, 6);

  // The target of a count is rolled after the dice: its die has the next id.
  const target = rolled('3d6>(1d4)', [...faces(6, 2, 5, 4), ...faces(4, 2)]);
  const c = kind(traceOf(target), 'dice');
  assert.equal(c.targets.length, 1);
  assert.equal(nodeText(c.targets[0], '3d6>(1d4)'), '1d4');
  assert.deepEqual(kind(c.targets[0], 'dice').dice, [{ id: 3, kept: true }]);
  // `>` counts the dice that are at least the target.
  assert.deepEqual(c.value, { kind: 'number', value: 3 });

  // The target of a reroll is rolled before the dice.
  const reroll = rolled('3d6r(1d2)', [...faces(2, 1), ...faces(6, 4, 5, 6)]);
  const d = kind(traceOf(reroll), 'dice');
  assert.deepEqual(d.targets.map((t) => nodeText(t, '3d6r(1d2)')), ['1d2']);
  assert.deepEqual(d.dice.map((die) => die.id), [1, 2, 3]);

  // A number written in the formula is no node: the term shows it as its own field.
  const plain = kind(traceOf(rolled('3d6>4', faces(6, 1, 2, 3))), 'dice');
  assert.deepEqual([plain.count, plain.faces, plain.targets], [null, null, []]);

  // The dice keep the mark that says whether they count at the end of the term.
  const kept = kind(traceOf(rolled('4d6kh3', faces(6, 1, 3, 5, 1))), 'dice');
  assert.deepEqual(kept.dice, [{ id: 0, kept: true }, { id: 1, kept: true }, { id: 2, kept: true }, { id: 3, kept: false }]);

  // The faces that show themselves: `dS` of the Dice Roller notation, and the digits of `d66%`.
  const stunt = kind(traceOf(rolled('dS', faces(6, 2, 2, 5), {}, 'obsidiandiceroller')), 'dice');
  assert.equal(stunt.shown, '[2, 2], 5S');
  assert.equal(stunt.dice.length, 3);
  const digits = kind(traceOf(rolled('d66%', [...faces(6, 3), ...faces(6, 4)], {}, 'obsidiandiceroller')), 'dice');
  assert.equal(digits.shown, '[3,4]');
  assert.deepEqual(digits.dice, [{ id: 0, kept: true }]);
});

test('group: the arguments, the targets of its modifiers and what each unit kept or dropped', () => {
  const formula = '{4d6}kh3';
  const one = kind(traceOf(rolled(formula, faces(6, 6, 3, 1, 6))), 'group');
  assert.deepEqual([one.start, one.end, one.value, one.targets], [0, 8, { kind: 'number', value: 15 }, []]);
  assert.equal(one.args.length, 1);
  assert.equal(nodeText(one.args[0], formula), '4d6');
  // The dice of the term, as they were before the group.
  assert.deepEqual(kind(one.args[0], 'dice').dice.map((die) => die.kept), [true, true, true, true]);
  assert.deepEqual(one.units, [
    { value: 6, kept: true, dice: [0] },
    { value: 3, kept: true, dice: [1] },
    { value: 1, kept: false, dice: [2] },
    { value: 6, kept: true, dice: [3] },
  ]);

  // Two arguments: each one is a unit, and the one that is dropped says which dice it had.
  const two = kind(traceOf(rolled('{2d6, 1d8}kh1', [...faces(6, 5, 4), ...faces(8, 2)])), 'group');
  assert.deepEqual(two.args.map((arg) => nodeText(arg, '{2d6, 1d8}kh1')), ['2d6', '1d8']);
  assert.deepEqual(two.units, [
    { value: 9, kept: true, dice: [0, 1] },
    { value: 2, kept: false, dice: [2] },
  ]);

  // The target of a count that is rolled.
  const counted = kind(traceOf(rolled('{3d6}>(1d4)', [...faces(6, 2, 5, 4), ...faces(4, 2)])), 'group');
  assert.deepEqual(counted.targets.map((t) => nodeText(t, '{3d6}>(1d4)')), ['1d4']);
});

test('call: each argument with every time the function worked it out, the dice it rolled by itself, and what was left out', () => {
  const repeat = kind(traceOf(rolled('repeat(3, 1d6)', faces(6, 1, 3, 5))), 'call');
  assert.equal(repeat.name, 'repeat');
  assert.equal(repeat.args.length, 2);
  assert.equal(repeat.args[1].evaluations.length, 3);
  assert.deepEqual(repeat.args[1].evaluations.map((e) => kind(e, 'dice').dice[0].id), [0, 1, 2]);
  assert.equal(repeat.args[1].omitted, 0);
  assert.deepEqual(repeat.value.kind === 'list' && repeat.value.items.map((item) => item.value), [
    { kind: 'number', value: 1 },
    { kind: 'number', value: 3 },
    { kind: 'number', value: 5 },
  ]);
  assert.equal('label' in repeat.args[0], false);

  const max = kind(traceOf(rolled('max(1d8, 1d6)', [...faces(8, 3), ...faces(6, 5)])), 'call');
  assert.deepEqual(max.args.map((arg) => [arg.start, arg.end, arg.evaluations.length, arg.omitted]), [[4, 7, 1, 0], [9, 12, 1, 0]]);
  assert.deepEqual(max.value, { kind: 'number', value: 5 });

  // A label of an argument is kept.
  const labeled = kind(traceOf(rolled('repeat(2, 1d6[Damage])', faces(6, 1, 2))), 'call');
  assert.equal(labeled.args[1].label, 'Damage');

  // A function of the program that rolls the argument many times, and a die of its own: only the first `limits.results` evaluations are in the tree.
  const lots = {
    args: { min: 1, max: 1 },
    evaluate: (args: { tryRoll(): { items: { value: { kind: 'number'; value: number } }[] } }[], ctx: FunctionContext) => {
      let last = 0;
      for (let i = 0; i < ctx.limits.results + 5; i++) last = args[0].roll().items[0].value.value;
      return last + ctx.rollDie(4);
    },
  };
  const functions = fns([...BUILT_IN, ['lots', lots]] as never);
  const out = rolled('lots(1d6)', [...Array<number>(8).fill(0.5), 0.1], { functions, limits: { results: 3 } });
  const call = kind(traceOf(out), 'call');
  assert.equal(call.args[0].evaluations.length, 3);
  assert.equal(call.args[0].omitted, 5);
  assert.deepEqual(call.dice, [{ id: 8, kept: true }]);
});

test('name: a number, and a saved formula with its own tree and its text in texts', () => {
  const resolve = (name: string) => (name === 'x' ? { formula: '1d6+y', notation: 'plain' as const } : name === 'y' ? 2 : undefined);
  const out = rolled('x+1', faces(6, 4), { resolve });
  const root = kind(traceOf(out), 'binary');
  const x = kind(root.left, 'name');
  assert.deepEqual([x.name, nodeText(x, 'x+1'), x.value], ['x', 'x', { kind: 'number', value: 6 }]);
  assert.ok(x.formula);
  assert.deepEqual(out.texts, ['1d6+y']);
  assert.equal(x.formula.text, 0);
  assert.equal(x.formula.notation, 'plain');
  const inner = kind(x.formula.root, 'binary');
  assert.equal(nodeText(inner, out.texts[x.formula.text]), '1d6+y');
  const y = kind(inner.right, 'name');
  assert.deepEqual([y.name, y.formula, y.value], ['y', null, { kind: 'number', value: 2 }]);
  assert.equal(nodeText(y, out.texts[x.formula.text]), 'y');
});

test('table: a cell that is a number, a text and a formula', () => {
  const table = (text: string) => () => ({ pick: (next: () => number) => (next(), { text }) });
  const number = rolled('[[T#a]]', [0.5], { table: table('5') });
  const n = kind(traceOf(number), 'table');
  assert.deepEqual([n.target, n.column, n.cell, n.formula, n.value], ['T#a', null, 0, null, { kind: 'number', value: 5 }]);
  assert.deepEqual(number.texts, ['5']);

  const text = rolled('[[T#a|2]]', [0.5], { table: table('Yes, but...') });
  const t = kind(traceOf(text), 'table');
  assert.deepEqual([t.column, t.formula, t.value], [2, null, { kind: 'text', text: 'Yes, but...' }]);
  assert.deepEqual(text.texts, ['Yes, but...']);

  const formula = rolled('[[T#a]]+1', [0.5, ...faces(4, 3, 2)], { table: table('2d4') });
  const root = kind(traceOf(formula), 'binary');
  const f = kind(root.left, 'table');
  assert.ok(f.formula);
  assert.equal(f.cell, 0);
  assert.equal(f.formula.text, 0);
  assert.equal(f.formula.notation, 'plain');
  assert.deepEqual(formula.texts, ['2d4']);
  assert.equal(nodeText(f.formula.root, formula.texts[f.formula.text]), '2d4');
  assert.deepEqual(f.value, { kind: 'number', value: 5 });
});

test('inline: the rolled expression, and the same die kept inside and dropped by the group around it', () => {
  const plain = rolled('[[2d6]]+1', faces(6, 3, 4));
  const root = kind(traceOf(plain), 'binary');
  const inline = kind(root.left, 'inline');
  assert.deepEqual([nodeText(inline, '[[2d6]]+1'), nodeText(inline.expr, '[[2d6]]+1')], ['[[2d6]]', '2d6']);
  assert.deepEqual(inline.value, { kind: 'number', value: 7 });

  const formula = '{[[2d6]], 1d8}kh1';
  const out = rolled(formula, [...faces(6, 1, 1), ...faces(8, 8)]);
  const group = kind(traceOf(out), 'group');
  const inside = kind(kind(group.args[0], 'inline').expr, 'dice');
  assert.deepEqual(inside.dice, [{ id: 0, kept: true }, { id: 1, kept: true }]);
  // The group dropped the inline roll as a whole: the same ids, now not kept, and the dice of the result are the ones from inside.
  assert.deepEqual(group.units[0], { value: 2, kept: false, dice: [0, 1] });
  assert.deepEqual(out.dice.map((die) => die.kept), [true, true, true]);
});

test('symbols: each die with the face it showed, and every symbol before anything cancels out', () => {
  const out = rolled('2g1r', [0.2, 0.2, 0.3], {}, 'signs');
  const node = kind(traceOf(out), 'symbols');
  assert.deepEqual(node.dice, [
    { start: 0, end: 2, faces: [['sun'], ['sun']] },
    { start: 2, end: 4, faces: [['cloud']] },
  ]);
  assert.deepEqual(node.rolled, [{ symbol: 'sun', count: 2 }, { symbol: 'cloud', count: 1 }]);
  assert.deepEqual(node.value, { kind: 'tally', items: [{ symbol: 'sun', count: 1 }] });
  assert.deepEqual(out.value, node.value);
  // The result and the trace do not share objects.
  assert.notEqual(out.value, node.value);
});

test('a result with a list: the node gives the items with their highlight', () => {
  const out = rolled('repeat(2, 1d6)', faces(6, 6, 2));
  const call = kind(traceOf(out), 'call');
  assert.deepEqual(call.value, out.value);
});

test('nodeText gives the text of a node, and an empty text for a node that was left out', () => {
  assert.equal(nodeText({ kind: 'omitted', count: 3 }, 'anything'), '');
  assert.equal(nodeText({ kind: 'number', start: 2, end: 4, value: { kind: 'number', value: 12 } }, 'a 12 b'), '12');
});

test('traceChildren gives the nodes right under each kind of node, in the order of the formula', () => {
  const seeded = (formula: string, options: RollOptions = {}, notation: string = 'plain'): TraceNode => {
    const out = tryRoll(formula, { notation, random: random.seeded(1), ...options });
    assert.ok(out.ok && out.trace);
    return out.trace;
  };
  const sum = kind(seeded('-(1+2)*3'), 'binary');
  assert.deepEqual(traceChildren(sum), [sum.left, sum.right]);
  const sign = kind(sum.left, 'unary');
  assert.deepEqual(traceChildren(sign), [sign.expr]);
  const paren = kind(sign.expr, 'paren');
  assert.deepEqual(traceChildren(paren), [paren.expr]);
  assert.deepEqual(traceChildren(sum.right), []);

  const dice = kind(seeded('(1d4)d(2+4)>(1d2)'), 'dice');
  assert.ok(dice.count && dice.faces && dice.targets.length === 1);
  assert.deepEqual(traceChildren(dice), [dice.count, dice.faces, dice.targets[0]]);
  assert.deepEqual(traceChildren(kind(seeded('2d6'), 'dice')), []);

  const group = kind(seeded('{4d6, 1d8}kh1'), 'group');
  assert.deepEqual(traceChildren(group), [...group.args, ...group.targets]);

  const inline = kind(kind(seeded('[[2d6]]+1'), 'binary').left, 'inline');
  assert.deepEqual(traceChildren(inline), [inline.expr]);

  const call = kind(seeded('max(1d8, 1d6)'), 'call');
  assert.deepEqual(traceChildren(call), [call.args[0].evaluations[0], call.args[1].evaluations[0]]);

  const resolve = (name: string) => (name === 'x' ? { formula: '1d6+y', notation: 'plain' as const } : name === 'y' ? 2 : undefined);
  const named = kind(seeded('x+1', { resolve }), 'binary');
  const x = kind(named.left, 'name');
  assert.ok(x.formula);
  assert.deepEqual(traceChildren(x), [x.formula.root]);
  assert.deepEqual(traceChildren(kind(kind(x.formula.root, 'binary').right, 'name')), []);

  const table = () => ({ pick: (next: () => number) => (next(), { text: '2d4' }) });
  const cell = kind(seeded('[[T#a]]', { table: () => table() }), 'table');
  assert.ok(cell.formula);
  assert.deepEqual(traceChildren(cell), [cell.formula.root]);

  assert.deepEqual(traceChildren(seeded('2g1y', {}, 'signs')), []);
  assert.deepEqual(traceChildren({ kind: 'omitted', count: 3 }), []);
});

test('traceChildren gives an omitted node after the evaluations of an argument that left some out', () => {
  const lots = {
    args: { min: 1, max: 1 },
    evaluate: (args: { roll(): { items: { value: { kind: 'number'; value: number } }[] } }[], ctx: FunctionContext) => {
      let last = 0;
      for (let i = 0; i < ctx.limits.results + 5; i++) last = args[0].roll().items[0].value.value;
      return last;
    },
  };
  const functions = fns([...BUILT_IN, ['lots', lots]] as never);
  const call = kind(traceOf(rolled('lots(1d6)', Array<number>(8).fill(0.5), { functions, limits: { results: 3 } })), 'call');
  assert.deepEqual(traceChildren(call), [...call.args[0].evaluations, { kind: 'omitted', count: 5 }]);
});

test('traceChildren walks the same nodes as the tree has, with a list and no call for each level', () => {
  for (const formula of ['4d6kh3+2', '{1d4, 2d6}kh1*(1d8-1)', 'max(1d6, 2d4) + [[1d20]]', '((((1))))+-2']) {
    const root = traceOf(rolled(formula, Array<number>(40).fill(0.5)));
    const left = [root];
    let count = 0;
    while (left.length > 0) {
      count++;
      for (const child of traceChildren(left.pop()!)) left.push(child);
    }
    assert.equal(count, levelsOf(root).length, formula);
  }
});

test('omitted: past limits.traceNodes the nodes that do not fit are left out, and they are all counted', () => {
  const chain = Array.from({ length: 40 }, (_, i) => String(i + 1)).join('+');
  const all = levelsOf(traceOf(rolled(chain, []))).length;
  assert.equal(all, 79);
  for (const traceNodes of [1, 2, 3, 10, 25, 78, 79, 80]) {
    const out = rolled(chain, [], { limits: { traceNodes } });
    const nodes = levelsOf(traceOf(out));
    const shown = nodes.filter((level) => level.node.kind !== 'omitted');
    assert.ok(shown.length <= traceNodes, `${traceNodes}: ${shown.length} nodes`);
    assert.equal(shown.length, Math.min(traceNodes, all), `${traceNodes}: the tree fills the limit`);
    // A node that is left out stands in the place of a node that would be there: its parent is a node of the tree.
    for (const level of nodes) if (level.node.kind === 'omitted') assert.ok(level.parent && level.parent.kind !== 'omitted');
    const left = nodes.reduce((sum, level) => sum + (level.node.kind === 'omitted' ? level.node.count : 0), 0);
    assert.equal(shown.length + left, all, `${traceNodes}: what is shown and what is counted give all the nodes`);
    // The value of the top does not depend on the tree.
    assert.deepEqual(out.value, rolled(chain, []).value);
  }
});

test('omitted: a node with no room has two nodes left out, one for each side', () => {
  const out = rolled('1+2', [], { limits: { traceNodes: 1 } });
  const root = kind(traceOf(out), 'binary');
  assert.deepEqual([root.left, root.right], [{ kind: 'omitted', count: 1 }, { kind: 'omitted', count: 1 }]);
  assert.deepEqual(root.value, { kind: 'number', value: 3 });
});

test('omitted: the arguments of a call past limits.results do not count as nodes (thrice(1d6+1) with results 1 and traceNodes 2)', () => {
  const thrice = {
    args: { min: 1, max: 1 },
    evaluate: (args: { tryRoll(): { items: { value: { kind: 'number'; value: number } }[] } }[]) => {
      args[0].roll();
      args[0].roll();
      return args[0].roll().items[0].value.value;
    },
  };
  const functions = fns([...BUILT_IN, ['thrice', thrice]] as never);
  const out = rolled('thrice(1d6+1)', faces(6, 1, 2, 3), { functions, limits: { results: 1, traceNodes: 2 } });
  assert.deepEqual(traceOf(out), {
    kind: 'call',
    start: 0,
    end: 13,
    value: { kind: 'number', value: 4 },
    name: 'thrice',
    args: [
      {
        start: 7,
        end: 12,
        evaluations: [
          {
            kind: 'binary',
            start: 7,
            end: 12,
            value: { kind: 'number', value: 2 },
            op: '+',
            left: { kind: 'omitted', count: 1 },
            right: { kind: 'omitted', count: 1 },
          },
        ],
        omitted: 2,
      },
    ],
    dice: [],
  });
});

test('omitted: a chain of 1 500 terms stops at 1 000 levels of objects, and the node of the last level is left out', () => {
  const chain = Array.from({ length: 1500 }, () => '1').join('+');
  assert.equal(chain.length, 2999);
  const out = rolled(chain, [], { limits: { length: 3000 } });
  const nodes = levelsOf(traceOf(out));
  const deepest = Math.max(...nodes.map((level) => level.level));
  assert.equal(deepest, 1000);
  assert.ok(nodes.filter((level) => level.level === 1000).every((level) => level.node.kind === 'omitted'));
  assert.ok(nodes.some((level) => level.level === 1000));
  const shown = nodes.filter((level) => level.node.kind !== 'omitted').length;
  const left = nodes.reduce((sum, level) => sum + (level.node.kind === 'omitted' ? level.node.count : 0), 0);
  assert.equal(shown + left, 1500 + 1499);
  assert.deepEqual(out.value, { kind: 'number', value: 1500 });
});

test('detail: only "full" gives the tree and the texts', () => {
  const resolve = (name: string) => (name === 'x' ? { formula: '1d6', notation: 'plain' as const } : undefined);
  for (const detail of ['dice', 'none'] as const) {
    const out = rolled('x+1d4', faces(6, 3).concat(faces(4, 2)), { detail, resolve });
    assert.equal(out.trace, null, detail);
    assert.deepEqual(out.texts, [], detail);
    assert.equal(out.draws.length, 2, detail);
    assert.equal(out.dice.length, detail === 'dice' ? 2 : 0, detail);
  }
  const full = rolled('x+1d4', faces(6, 3).concat(faces(4, 2)), { resolve });
  assert.ok(full.trace);
  assert.deepEqual(full.texts, ['1d6']);
});

test('the tree does not change the roll: the same value, breakdown, text and draws with every detail and with the tree cut short', () => {
  const resolve = (name: string) => (name === 'x' ? { formula: '1d6+y', notation: 'plain' as const } : name === 'y' ? 2 : undefined);
  const table = (text: string) => () => ({ pick: (next: () => number) => (next(), { text }) });
  const cases: [string, RollOptions, Notation?][] = [
    ['4d6kh3+2', {}],
    ['(1+2)*-3+(1d6)', {}],
    ['+(1d6)-1d4*2', {}],
    ['-repeat(2, 1d6)', {}],
    ['{2d6, 1d8}kh1+{3d6}>(1d4)', {}],
    ['repeat(3, 1d6!)+max(1d8, 2)', {}],
    ['[[2d6]]+1d4+floor(1d6/2)', {}],
    ['x+x', { resolve }],
    ['[[T#a]]+[[T#a]]', { table: table('2d4+1') }],
    ['[[T#a]]', { table: table('Yes, but...') }],
    ['[[T#a]]*2', { table: table('5') }],
    ['2g1y1r', {}, 'signs'],
    ['3d6!!r<2', {}, 'obsidiandiceroller'],
    ['d66%+2d6kh1', {}, 'obsidiandiceroller'],
  ];
  const variants: RollOptions[] = [{}, { detail: 'dice' }, { detail: 'none' }, { limits: { traceNodes: 1 } }, { limits: { traceNodes: 4 } }];
  for (const [formula, options, notation] of cases) {
    const first = tryRoll(formula, { notation, random: random.seeded(21), ...options });
    assert.ok(first.ok, formula);
    for (const variant of variants) {
      const other = tryRoll(formula, { notation, random: random.seeded(21), ...options, ...variant });
      assert.ok(other.ok, formula);
      assert.deepEqual([other.value, other.breakdown, other.text, other.draws, other.highlight], [first.value, first.breakdown, first.text, first.draws, first.highlight], `${formula} ${JSON.stringify(variant)}`);
    }
  }
});

test('limits.traceNodes: 10 000 by default, and at most 100 000', () => {
  assert.equal(DEFAULT_LIMITS.traceNodes, 10_000);
  assert.equal(MAX_LIMITS.traceNodes, 100_000);
  assert.throws(() => tryRoll('1+2', { limits: { traceNodes: 100_001 } }), RangeError);
  assert.throws(() => tryRoll('1+2', { limits: { traceNodes: 0 } }), RangeError);
  // The longest chain a formula may be has 9 999 nodes, which fit in the default limit; it is the depth of the tree that leaves nodes out.
  const big = tryRoll(Array.from({ length: 5000 }, () => '1').join('+'), { limits: { length: 10_000 } });
  assert.ok(big.ok);
  const nodes = levelsOf(traceOf(big));
  assert.ok(nodes.some((level) => level.node.kind === 'omitted'));
  assert.deepEqual(big.value, { kind: 'number', value: 5000 });
});
