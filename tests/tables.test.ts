/**
 * Tables inside a formula, `1d6+[[Armas#Dano]]`: how they are read, what the
 * cell that is picked is worth, and what happens when a table is not loaded.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { DiceError } from '../src/errors.ts';
import { check, isMessage, random, tryRoll } from './all.ts';
import type { DiceMessage, Outcome, RandomSource, ResultItem, RollOptions, TableCell, TableSource } from './all.ts';
import { parse } from './read.ts';
import { BUILT_IN } from '../src/functions/registry.ts';
import { faces, fns, resolver, rollFormula, script, unnamed } from './helpers.ts';

/** A table of rows, each one a text or a cell. A row is picked by the one number `pick` draws. */
type Rows = (string | TableCell)[];

interface Calls {
  /** What each `pick` was asked: the table, the column and how many random numbers it used. */
  picks: { target: string; column: number | null; draws: number }[];
  /** The targets that were looked up, in order. */
  lookups: string[];
}

/** A `table` for a request, from the rows of each table; a table that is not there is not loaded. */
function tables(rows: Record<string, Rows>, calls: Calls = { picks: [], lookups: [] }): NonNullable<RollOptions['table']> {
  return (target) => {
    calls.lookups.push(target);
    const own = Object.prototype.hasOwnProperty.call(rows, target) ? rows[target] : undefined;
    if (own === undefined) return undefined;
    const source: TableSource = {
      pick: (random, column) => {
        let draws = 0;
        const row = own[Math.floor((draws++, random()) * own.length)];
        calls.picks.push({ target, column, draws });
        return typeof row === 'string' ? { text: row } : row;
      },
    };
    return source;
  };
}

const fields = resolver({ dex: 3, ataque: '1d20+5' });

const request = (rows: Record<string, Rows>, extra: Partial<RollOptions> = {}): Omit<RollOptions, 'notation'> => ({ table: tables(rows), resolve: fields, ...extra });

/** What a formula gives, or the message it fails with. */
function failure(formula: string, req: Omit<RollOptions, 'notation'>, notation: string = 'plain'): DiceMessage {
  try {
    rollFormula(formula, req, notation);
  } catch (e) {
    if (e instanceof DiceError) return e.detail;
    throw e;
  }
  throw new Error(`${formula} should fail`);
}

const one = (outcome: Outcome): ResultItem['value'] => {
  assert.notEqual(outcome.value.kind, 'list');
  return outcome.value.kind === 'list' ? { kind: 'text', text: '' } : outcome.value;
};
const number = (outcome: Outcome): number => {
  const value = one(outcome);
  assert.equal(value.kind, 'number');
  return value.kind === 'number' ? value.value : NaN;
};
const text = (outcome: Outcome): string => {
  const value = one(outcome);
  assert.equal(value.kind, 'text');
  return value.kind === 'text' ? value.text : '';
};
const list = (outcome: Outcome): ResultItem['value'][] => {
  assert.equal(outcome.value.kind, 'list');
  return outcome.value.kind === 'list' ? outcome.value.items.map((item) => item.value) : [];
};

/** The node of a formula that is a table alone. */
function tableNode(formula: string): unknown {
  return parse(formula, BUILT_IN).node;
}

// Reading

test('a table is read with its name and its column', () => {
  assert.deepEqual(tableNode('[[Armas#Dano]]'), { type: 'table', name: 'Armas#Dano', column: null, start: 0, end: 14 });
  assert.deepEqual(tableNode('[[Armas#Dano|2]]'), { type: 'table', name: 'Armas#Dano', column: 2, start: 0, end: 16 });
  assert.deepEqual(tableNode('[[Armas]]'), { type: 'table', name: 'Armas', column: null, start: 0, end: 9 });
  assert.deepEqual(tableNode('[[#Encontros]]'), { type: 'table', name: '#Encontros', column: null, start: 0, end: 14 });
  assert.deepEqual(tableNode('[[#^bloco]]'), { type: 'table', name: '#^bloco', column: null, start: 0, end: 11 });
  assert.deepEqual(tableNode('[[Armas#^bloco|12]]'), { type: 'table', name: 'Armas#^bloco', column: 12, start: 0, end: 19 });
  // The spaces around the name and the column do not count.
  assert.deepEqual(tableNode('[[ Armas#Dano | 2 ]]'), { type: 'table', name: 'Armas#Dano', column: 2, start: 0, end: 20 });
});

test('a table is a value anywhere a value goes', () => {
  const inside = (formula: string): unknown => parse(formula, BUILT_IN).node;
  assert.deepEqual(inside('1d6+[[A]]'), {
    type: 'binary',
    op: '+',
    left: inside('1d6'),
    right: { type: 'table', name: 'A', column: null, start: 4, end: 9 },
    start: 0,
    end: 9,
  });
  for (const formula of ['2d6*[[A]]', '-[[A]]', '([[A]])', '{[[A]], 1d6}kh1', 'repeat(3, [[A]])', '([[A]])d6', '3d6>([[A]])', 'max([[A|2]], 3)', '[[#B]]+1']) {
    assert.ok(check(formula, { notation: 'plain' }).ok, formula);
  }
});

test('a column that is not a whole number from 1, or a target that is empty, is not a table', () => {
  const wrong = ['[[A|0]]', '[[A|x]]', '[[A|]]', '[[A|1.5]]', '[[A|2|3]]', '[[A|-1]]', '[[A|1e3]]', '[[A|99999999999]]', '[[#]]', '[[#^]]', '[[A#]]', '[[A#^]]', '[[ ]]', '[[|2]]', '[[ | 2 ]]'];
  for (const formula of wrong) {
    const result = check(`1+${formula}`, { notation: 'plain' });
    assert.ok('error' in result, formula);
    assert.equal(result.error.code, 'tableShape', formula);
    assert.equal(result.error.text, `"[[${formula.slice(2, -2)}]]" is not a table: write [[Note#Heading]] or [[Note#Heading|2]], with the number of the column.`, formula);
  }
});

test('the Dice Roller notation does not read tables, and suggests the plain one', () => {
  for (const formula of ['1d6+[[A]]', '[[A]]', '[[A|2]]+1', 'repeat(3, [[A]])']) {
    const result = tryRoll(formula, { notation: 'obsidiandiceroller', ...request({ A: ['5'] }) });
    assert.ok('error' in result, formula);
    assert.equal(result.otherNotation, 'plain', formula);
    const checked = check(formula, { notation: 'obsidiandiceroller' });
    assert.ok('error' in checked && checked.otherNotation === 'plain', formula);
  }
  // The plain notation reads it, and a formula with no dice, table or function has nothing to suggest.
  assert.ok(check('1d6+[[A]]', { notation: 'plain' }).ok);
});

test('a label before or after a table is a label, and so is one that is not closed as a table', () => {
  const rows = { A: ['5'] };
  // Not closed with `]]`: the label is `[fogo`, and the formula is `1d6`.
  for (const formula of ['[[fogo] 1d6', '1d6 [[fogo]', '[[fogo]1d6', '1d6[[fogo]']) {
    const outcome = rollFormula(formula, { random: script(faces(6, 2)), ...request(rows) });
    assert.equal(number(outcome), 2, formula);
  }
  // Labels around a table.
  for (const [formula, breakdown] of [
    ['[[A]][Nome]', '5[Nome]'],
    ['[Nome][[A]]', '[Nome]5'],
    ['[x] [[A]] [y]', '[x] 5 [y]'],
    ['1+[[A]][Nome]', '1+5[Nome]'],
  ]) {
    const outcome = rollFormula(formula, request(rows));
    assert.equal(outcome.breakdown, breakdown, formula);
  }
  // A label at the end of an argument names its results.
  const named = rollFormula('repeat(2, [[A]][Nome])', request(rows));
  assert.deepEqual(
    named.value.kind === 'list' ? named.value.items.map((item) => item.label) : [],
    ['Nome', 'Nome'],
  );
});

test('a table after a value, with no operator, is an unexpected character at its first bracket', () => {
  const where: [string, number][] = [
    ['1d6 [[Armas]]', 5],
    ['1d6[[Armas]]', 4],
    ['[[A]] [[B]]', 7],
    ['[[A]][[B]]', 6],
    ['1d6 [x][[A]]', 8],
    ['{1d6 [[A]]}', 6],
  ];
  for (const [formula, pos] of where) {
    const result = check(formula, { notation: 'plain' });
    assert.ok('error' in result, formula);
    assert.deepEqual(result.error.vars, { char: '[', pos }, formula);
    assert.equal(result.error.code, 'unexpected', formula);
  }
});

test('a text with many brackets is read quickly', () => {
  const texts = [
    '['.repeat(999),
    '[['.repeat(499),
    '[[a'.repeat(333),
    '[[a]'.repeat(249),
    `1d6${' [['.repeat(300)}`,
    `1d6${'[[a'.repeat(300)}`,
    `${'[a]'.repeat(333)}1d6`,
    `1d6${'[a]'.repeat(333)}`,
    `${'[[a]] '.repeat(100)}`,
    `${'[[a]][b]'.repeat(120)}`,
    `${'[[]]'.repeat(240)}`,
    `1d6 ${'[['.repeat(400)}`,
    'a'.repeat(5) + '['.repeat(900) + ']'.repeat(90),
    `[[${' '.repeat(990)}]]`,
    `${'['.repeat(200_000)}`,
    `1${'+[[a]]'.repeat(100_000)}`,
  ];
  for (const formula of texts) {
    const started = performance.now();
    const result = check(formula, { notation: 'plain' });
    const rolled = tryRoll(formula, { notation: 'plain', ...request({ a: ['5'] }) });
    const spent = performance.now() - started;
    // Far more than it takes, for a busy computer; a search from each `[` would take minutes.
    assert.ok(spent < 10_000, `${formula.slice(0, 20)}... (${formula.length} characters) took ${Math.round(spent)} ms`);
    // Whatever the answer, it is a message and not a crash.
    for (const got of [result, rolled]) assert.ok(got.ok || isMessage(got.error));
  }
});

// The cell

/** The draw of the pick in a table of one row: any number picks that row. */
const row = faces(1, 1);

test('a number is a number: it adds, and shows as a number', () => {
  const rows = { A: ['5'], B: ['-2'], C: ['1.5'], D: ['  7  '], E: ['+3'], F: ['.5'] };
  const sum = (formula: string): number => number(rollFormula(formula, { random: script(faces(6, 4), row), ...request(rows) }));
  assert.equal(sum('1d6+[[A]]'), 9);
  assert.equal(sum('1d6+[[B]]'), 2);
  assert.equal(sum('1d6*[[C]]'), 6);
  assert.equal(sum('1d6+[[D]]'), 11);
  assert.equal(sum('1d6+[[E]]'), 7);
  assert.equal(sum('1d6+[[F]]'), 4.5);
  const outcome = rollFormula('1d6+[[A]]', { random: script(faces(6, 4), row), ...request(rows) });
  assert.equal(outcome.breakdown, '[4]+5');
  assert.equal(number(rollFormula('[[A]]', { random: script(row), ...request(rows) })), 5);
});

test('a number above the largest number of a formula is text, and so is a number with a unit', () => {
  const rows = { A: ['1000000000000'], B: ['5 gp'], C: ['1,5'], D: ['0x10'], E: ['1e3'], F: ['5.'] };
  for (const name of Object.keys(rows)) assert.equal(one(rollFormula(`[[${name}]]`, request(rows))).kind, 'text', name);
  assert.equal(text(rollFormula('[[B]]', request(rows))), '5 gp');
});

test('a cell that is a formula rolls its dice, as a saved formula does', () => {
  const rows = { A: ['2d6+3'], B: ['2d6+dex'], C: ['(1d4)d6'], D: ['max(1d6, 1d8)'], E: ['{1d6, 1d8}kh1'] };
  const outcome = rollFormula('1d4+[[A]]', { random: script(faces(4, 2), row, faces(6, 5, 1)), ...request(rows) });
  assert.equal(number(outcome), 2 + 5 + 1 + 3);
  // The cell goes where the table was written, with its own breakdown.
  assert.equal(outcome.breakdown, '[2]+([5, 1]+3)');
  assert.equal(number(rollFormula('[[B]]', { random: script(row, faces(6, 4, 1)), ...request(rows) })), 4 + 1 + 3);
  assert.equal(number(rollFormula('[[C]]', { random: script(row, faces(4, 2), faces(6, 3, 5)), ...request(rows) })), 8);
  assert.equal(number(rollFormula('[[D]]', { random: script(row, faces(6, 2), faces(8, 7)), ...request(rows) })), 7);
  assert.equal(number(rollFormula('[[E]]', { random: script(row, faces(6, 2), faces(8, 7)), ...request(rows) })), 7);
});

test('a formula that is a calculation goes in parentheses, as a saved formula does', () => {
  const rows = { A: ['2d6+3'], B: ['1d6'] };
  const sum = rollFormula('2*[[A]]', { random: script(row, faces(6, 2, 4)), ...request(rows) });
  assert.equal(sum.breakdown, '2*([2, 4]+3)');
  assert.equal(number(sum), 18);
  assert.equal(rollFormula('2*[[B]]', { random: script(row, faces(6, 4)), ...request(rows) }).breakdown, '2*[4]');
  assert.equal(rollFormula('[[A]]', { random: script(row, faces(6, 2, 4)), ...request(rows) }).breakdown, '[2, 4]+3');
});

test('the highlight of a cell that is a formula follows its dice', () => {
  const rows = { A: ['1d6'] };
  assert.equal(rollFormula('[[A]]', { random: script(row, faces(6, 6)), ...request(rows) }).highlight, 'max');
  assert.equal(rollFormula('[[A]]', { random: script(row, faces(6, 1)), ...request(rows) }).highlight, 'min');
  assert.equal(rollFormula('[[A]]', { random: script(row, faces(6, 3)), ...request(rows) }).highlight, null);
  assert.equal(rollFormula('1+[[A]]', { random: script(row, faces(6, 6)), ...request(rows) }).highlight, 'max');
});

test('a cell that is a code of a roll is that formula, with each marker', () => {
  const inline = (formula: string, notation: string): TableCell => ({ text: `\`dice: ${formula}\``, formula: { formula, notation } });
  const rows = {
    plain: [inline('2d6', 'plain')],
    exploding: [inline('1d6!', 'plain')],
    old: [inline('1d6!', 'obsidiandiceroller')],
    signs: [inline('2g1y', 'signs')],
    broken: [inline('2d6+', 'plain')],
    named: [inline('ataque', 'plain')],
  };
  assert.equal(number(rollFormula('[[plain]]', { random: script(row, faces(6, 3, 4)), ...request(rows) })), 7);
  // The plain notation explodes without limit, and the Dice Roller notation once.
  assert.equal(number(rollFormula('[[exploding]]', { random: script(row, faces(6, 6, 6, 2)), ...request(rows) })), 14);
  assert.equal(number(rollFormula('[[old]]', { random: script(row, faces(6, 6, 6, 2)), ...request(rows) })), 12);
  const symbols = rollFormula('[[signs]]', { random: script(row, faces(6, 2, 2), faces(4, 2)), ...request(rows) });
  assert.equal(symbols.value.kind, 'tally');
  assert.equal(symbols.breakdown, '[Sun, Sun][2 Sun]');
  assert.equal(number(rollFormula('[[named]]', { random: script(row, faces(20, 10)), ...request(rows) })), 15);
  // The code is the formula even when it is not a die: a name that is not known is an error here.
  const unknown = failure('[[named]]', { ...request(rows), resolve: () => undefined });
  assert.equal(unknown.code, 'tableCell');
  assert.equal(unknown.text, 'Table "named": "ataque" is not a known name.');
  // A formula that does not read is an error of the cell, with the table it came from.
  const bad = failure('[[broken]]', request(rows));
  assert.equal(bad.code, 'tableCell');
  assert.equal(bad.text, 'Table "broken": Something is missing at the end of the formula.');
  assert.deepEqual(bad.code === 'tableCell' ? bad.vars.message.code : null, 'endsEarly');
});

test('an error inside the formula of a cell names the table it came from', () => {
  const rows = { A: ['1d6/0'], B: ['[[A]]+1'], C: ['2d6+'], D: ['3d6!!!'] };
  assert.equal(failure('1+[[A]]', request(rows)).text, 'Table "A": A number cannot be divided by zero.');
  // The cell that went wrong is the one named, however many tables lead to it.
  assert.equal(failure('[[B]]', request(rows)).text, 'Table "A": A number cannot be divided by zero.');
  // A cell that does not read is text, so it is not an error at all.
  assert.equal(text(rollFormula('[[C]]', request(rows))), '2d6+');
  assert.equal(text(rollFormula('[[D]]', request(rows))), '3d6!!!');
});

test('anything else is text', () => {
  const rows = {
    word: ['Espada'],
    name: ['ataque'],
    mixed: ['2d6 goblins'],
    signs: ['2g1y'],
    unknown: ['2d6+forca'],
    broken: ['2d6+'],
    sign: ['1d6!!!'],
    empty: [''],
    plusOnly: ['2+3'],
    longer: ['A goblin with 2d6 hit points and a [[link]] to somewhere'],
  };
  for (const [name, [cell]] of Object.entries(rows)) {
    const outcome = rollFormula(`[[${name}]]`, { random: script(row), ...request(rows) });
    assert.equal(text(outcome), (cell as string).trim(), name);
    assert.equal(outcome.breakdown, (cell as string).trim(), name);
  }
});

test('a name that is known makes the cell a formula, and one that is not leaves it as text', () => {
  const rows = { A: ['ataque+1d4'], B: ['2d6+forca'], C: ['{1d6, dex}kh1'], D: ['1d6>(forca)'], E: ['(forca)d6'], F: ['floor(forca/2)'] };
  assert.equal(number(rollFormula('[[A]]', { random: script(row, faces(20, 10), faces(4, 2)), ...request(rows) })), 17);
  assert.equal(number(rollFormula('[[C]]', { random: script(row, faces(6, 2)), ...request(rows) })), 3);
  for (const name of ['B', 'D', 'E', 'F']) {
    const outcome = rollFormula(`[[${name}]]`, { random: script(row), ...request(rows) });
    assert.equal(one(outcome).kind, 'text', name);
  }
  // With the name saved, the same cell is a formula.
  const known = { ...request(rows), resolve: resolver({ forca: 4 }) };
  assert.equal(number(rollFormula('[[B]]', { random: script(row, faces(6, 1, 2)), ...known })), 7);
  assert.equal(number(rollFormula('[[F]]', { random: script(row), ...known })), 2);
  // Without `resolve`, no name is known.
  assert.equal(text(rollFormula('[[A]]', { random: script(row), table: tables(rows) })), 'ataque+1d4');
});

test('a cell with a table in it leads to that table', () => {
  const rows = { A: ['[[B]]+1'], B: ['4'], C: ['[[D|2]]'], D: ['x'] };
  assert.equal(number(rollFormula('[[A]]', request(rows))), 5);
  assert.equal(rollFormula('[[A]]', request(rows)).breakdown, '4+1');
  // The cell of the other table is text, and a text is not a number.
  assert.equal(text(rollFormula('[[C]]', request(rows))), 'x');
  assert.equal(failure('[[C]]+1', request(rows)).code, 'notNumber');
  // The column of the link goes to the table of the cell.
  const calls: Calls = { picks: [], lookups: [] };
  rollFormula('[[C]]', { table: tables(rows, calls) });
  assert.deepEqual(calls.picks.map((pick) => [pick.target, pick.column]), [['C', null], ['D', 2]]);
});

test('a cell that leads to itself stops at the limit of names inside names', () => {
  const calls: Calls = { picks: [], lookups: [] };
  const error = failure('[[A]]', { table: tables({ A: ['[[A]]+1'] }, calls) });
  assert.equal(error.code, 'tableCell');
  assert.equal(error.text, 'Table "A": "A" is used inside itself.');
  // The table of the roll and nine cells inside it are picked, and the one after them is refused.
  assert.equal(calls.picks.length, 10);
  assert.match(failure('[[B]]', { table: tables({ B: ['[[C]]+1'], C: ['[[B]]+1'] }) }).text, /is used inside itself/);
});

test('the limit of names inside names is one for saved formulas and cells together', () => {
  /** `saved` saved formulas that lead to `cells` tables, each cell leading to the next; the last one is a number. */
  const chain = (saved: number, cells: number): string => {
    const names: Record<string, string> = {};
    for (let i = 0; i < saved; i++) names[`s${i}`] = i + 1 < saved ? `s${i + 1}` : cells > 0 ? '[[T0]]' : '1';
    const rows: Record<string, Rows> = {};
    for (let j = 0; j < cells; j++) rows[`T${j}`] = [j + 1 < cells ? `[[T${j + 1}]]` : '1'];
    try {
      return String(number(rollFormula(saved > 0 ? 's0' : '[[T0]]', { random: () => 0.5, table: tables(rows), resolve: resolver(names) })));
    } catch (e) {
      if (e instanceof DiceError) return e.message;
      throw e;
    }
  };
  assert.equal(chain(5, 5), '1');
  assert.equal(chain(0, 10), '1');
  assert.equal(chain(10, 0), '1');
  assert.match(chain(6, 5), /is inside too many other names: at most 10/);
  assert.match(chain(5, 6), /is inside too many other names: at most 10/);
  assert.match(chain(0, 11), /is inside too many other names: at most 10/);
  assert.match(chain(11, 0), /is inside too many other names: at most 10/);
});

// Text

test('a text stands alone, in repeat and in a saved formula used alone', () => {
  const rows = { A: ['Espada', 'Arco', 'Adaga'] };
  const pick = (n: number): number[] => faces(3, n);
  assert.equal(text(rollFormula('[[A]]', { random: script(pick(2)), ...request(rows) })), 'Arco');
  const repeated = rollFormula('repeat(3, [[A]])', { random: script(pick(1), pick(3), pick(2)), ...request(rows) });
  assert.deepEqual(list(repeated), [
    { kind: 'text', text: 'Espada' },
    { kind: 'text', text: 'Adaga' },
    { kind: 'text', text: 'Arco' },
  ]);
  assert.equal(repeated.breakdown, 'repeat(3, Espada; Adaga; Arco)');
  const saved = { ...request(rows), resolve: resolver({ arma: '[[A]]', duas: 'repeat(2, [[A]])', soma: '[[A]]+1' }) };
  assert.equal(text(rollFormula('arma', { random: script(pick(3)), ...saved })), 'Adaga');
  assert.equal(list(rollFormula('duas', { random: script(pick(1), pick(2)), ...saved })).length, 2);
  // Used in a calculation, the saved formula is a text too.
  assert.equal(failure('soma', { random: script(pick(1)), ...saved }).code, 'notNumber');
});

test('a text is not a number: not in a calculation, a group, max or min', () => {
  const rows = { A: ['Espada'], B: ['5'] };
  const withDice = (formula: string): DiceMessage => failure(formula, { random: () => 0.5, ...request(rows) });
  for (const formula of ['1d6+[[A]]', '[[A]]*2', '-[[A]]', '{[[A]], 1d6}kh1', '{1d6, [[A]]}', 'max(1d6, [[A]])', 'min([[A]], 1d6)', 'floor([[A]])', '([[A]])d6', '3d6>([[A]])', 'each([[A]])', '{[[A]]}>3']) {
    const error = withDice(formula);
    assert.ok(['notNumber', 'notParts'].includes(error.code), `${formula}: ${error.code}`);
  }
  // With a number in the same place, they all work.
  assert.equal(number(rollFormula('{[[B]], 1d6}kh1', { random: () => 0.5, ...request(rows) })), 5);
  assert.equal(number(rollFormula('max(1d6, [[B]])', { random: () => 0.5, ...request(rows) })), 5);
  assert.equal(number(rollFormula('([[B]])d1', request(rows))), 5);
  assert.equal(number(rollFormula('3d1>([[B]])', request(rows))), 0);
  assert.equal(number(rollFormula('3d1>([[B]])-4', request(rows))), -4);
});

test('a number in a table can be opened by each, and a formula with several results gives a list', () => {
  const rows = { A: ['4'], B: ['repeat(2, 1d6)'] };
  assert.deepEqual(list(rollFormula('each({[[A]], 1d6})', { random: script(row, faces(6, 2)), ...request(rows) })), [
    { kind: 'number', value: 4 },
    { kind: 'number', value: 2 },
  ]);
  assert.deepEqual(list(rollFormula('[[B]]', { random: script(row, faces(6, 3, 5)), ...request(rows) })), [
    { kind: 'number', value: 3 },
    { kind: 'number', value: 5 },
  ]);
  assert.deepEqual(list(rollFormula('[[B]]+1', { random: script(row, faces(6, 3, 5)), ...request(rows) })), [
    { kind: 'number', value: 4 },
    { kind: 'number', value: 6 },
  ]);
});

// What the table is asked

test('the table is asked for by its target, and the pick gets the column and one draw', () => {
  const calls: Calls = { picks: [], lookups: [] };
  const rows = { 'Armas#Dano': ['5'], '#Encontros': ['3'] };
  const req = { table: tables(rows, calls), random: script(row, row, row) };
  rollFormula('[[Armas#Dano]]+[[Armas#Dano|2]]+[[#Encontros|12]]', req);
  assert.deepEqual(calls.lookups, ['Armas#Dano', 'Armas#Dano', '#Encontros']);
  assert.deepEqual(calls.picks, [
    { target: 'Armas#Dano', column: null, draws: 1 },
    { target: 'Armas#Dano', column: 2, draws: 1 },
    { target: '#Encontros', column: 12, draws: 1 },
  ]);
});

test('the pick draws from the random numbers of the roll, in the order of the formula, and counts as a die', () => {
  const rows = { A: ['10', '20', '30', '40'] };
  // The die first, then the pick: the second number of the roll is the one the pick sees.
  const outcome = rollFormula('1d6+[[A]]+1d6+[[A]]', { random: script(faces(6, 2), faces(4, 3), faces(6, 5), faces(4, 1)), ...request(rows) });
  assert.equal(number(outcome), 2 + 30 + 5 + 10);
  // Each pick is one die of the 10000 a roll may have.
  const big: Omit<RollOptions, 'notation'> = { random: () => 0.5, ...request(rows) };
  assert.equal(number(rollFormula('9999d1+[[A]]', big)), 9999 + 30);
  assert.equal(failure('10000d1+[[A]]', big).code, 'tooManyDice');
  assert.equal(number(rollFormula('9996d1+[[A]]+[[A]]+[[A]]+[[A]]', big)), 9996 + 4 * 30);
  assert.equal(failure('9996d1+[[A]]+[[A]]+[[A]]+[[A]]+[[A]]', big).code, 'tooManyDice');
  // A cell that is a formula counts its own dice too.
  const inside = failure('9999d1+[[B]]', { ...big, ...request({ B: ['1d6'] }) });
  assert.equal(inside.code, 'tableCell');
  assert.equal(inside.text, 'Table "B": A roll has at most 10000 dice.');
});

test('a table that has an error shows it, and so does a pick that has one', () => {
  const missing: Omit<RollOptions, 'notation'> = { table: () => ({ error: 'There is no note named "X"' }) };
  const bad: Omit<RollOptions, 'notation'> = { table: () => ({ pick: () => ({ error: 'Column 3 is not in the table' }) }) };
  assert.deepEqual(failure('1d6+[[X]]', { ...missing, random: () => 0.5 }), { code: 'text', vars: { text: 'There is no note named "X"' }, text: 'There is no note named "X"' });
  assert.equal(failure('[[X|3]]', bad).text, 'Column 3 is not in the table');
  // An error of a table is not the error of a cell.
  assert.equal(failure('[[X]]', bad).code, 'text');
});

test('with no tables in the request, a formula that uses one fails, and with the average it fails too', () => {
  assert.equal(failure('1d6+[[A]]', { random: () => 0.5 }).code, 'noTables');
  assert.equal(failure('1d6+[[A]]', { random: () => 0.5 }).text, 'Tables cannot be used here.');
  const rows = { A: ['5'] };
  for (const formula of ['[[A]]', '1d6+[[A]]', '[[A]]+1d6', 'repeat(2, [[A]])', '{[[A]], 1d6}kh1']) {
    const error = failure(formula, { average: true, ...request(rows) });
    assert.equal(error.code, 'averageTable', formula);
    assert.equal(error.text, 'The average is not available with a table.');
  }
  // Without a table in the formula, the average works with a table in the request.
  assert.equal(number(rollFormula('2d6', { average: true, ...request(rows) })), 7);
});

test('a formula with a table checks without the tables', () => {
  assert.ok(check('1d6+[[A]]', { notation: 'plain' }).ok);
  assert.deepEqual(check('[[A]] Ataque', { notation: 'plain' }), { ok: true, end: 5, notation: 'plain' });
});

// A table that is not loaded

/** The code and the target of the failure of a roll whose tables are not loaded. */
const notLoaded = (formula: string, req: Omit<RollOptions, 'notation'>): DiceMessage => {
  const error = failure(formula, { table: () => undefined, ...req });
  assert.equal(error.code, 'tableNotLoaded', `${formula}: ${error.text}`);
  return error;
};

test('a table that is not loaded stops the roll with its target', () => {
  const error = notLoaded('1d6+[[Armas#Dano]]', { random: () => 0.5 });
  assert.deepEqual(error, { code: 'tableNotLoaded', vars: { target: 'Armas#Dano' }, text: 'The table "Armas#Dano" is not loaded.' });
  const calls: Calls = { picks: [], lookups: [] };
  notLoaded('[[A]]+[[B]]', { table: tables({ B: ['1'] }, calls) });
  // The first table that is missing is the one that stops it, and nothing else is looked up or picked.
  assert.deepEqual(calls.lookups, ['A']);
  assert.deepEqual(calls.picks, []);
  // It is a failure of the roll, and the facade says so as a message, with no other notation to suggest.
  const result = tryRoll('[[A]]', { notation: 'plain', table: () => undefined });
  assert.ok('error' in result && result.error.code === 'tableNotLoaded' && result.otherNotation === undefined);
});

test('a table that is not loaded is never wrapped, and never becomes text', () => {
  const rows: Record<string, Rows> = {
    inCell: ['[[Z]]+1'],
    inCellOnly: ['[[Z]]'],
    inCode: [{ text: '`dice: [[Z]]*2`', formula: { formula: '[[Z]]*2', notation: 'plain' } }],
    deeper: ['[[inCell]]'],
    withName: ['ataque+[[Z]]'],
    afterOthers: ['1d6+[[Z]]+[[Z]]'],
  };
  for (const target of Object.keys(rows)) {
    const error = notLoaded(`[[${target}]]`, { table: tables(rows), resolve: fields });
    assert.deepEqual(error.vars, { target: 'Z' }, target);
  }
  // A cell that leads to itself is refused before it leads anywhere else, and that one is the error of a cell.
  assert.equal(failure('[[cycle]]', { table: tables({ cycle: ['[[cycle]]+[[Z]]'] }) }).code, 'tableCell');
});

test('a table that is not loaded inside a saved formula or a function stops the roll as it is', () => {
  const saved = resolver({ arma: '[[Z]]+1', lista: 'repeat(2, [[Z]])', fundo: 'arma*2', quebrada: '[[Z]]+' });
  for (const formula of ['arma', 'lista', 'fundo', '1d6+arma', 'max(1, arma)', 'repeat(2, [[Z]])', 'each({[[Z]], 1d6})', 'max([[Z]], 3)', 'floor([[Z]])', '{[[Z]]}kh1', '([[Z]])d6', '3d6>([[Z]])']) {
    notLoaded(formula, { resolve: saved, random: () => 0.5 });
  }
  // A saved formula that cannot be read is an error of that formula, and the table is not asked for.
  assert.equal(failure('quebrada', { resolve: saved, table: () => undefined }).code, 'savedFormula');
});

test('a function that catches the error of an argument cannot go on after a table that is not loaded', () => {
  const swallowed: string[] = [];
  const functions = fns([
    ...BUILT_IN,
    [
      'safe',
      {
        args: { min: 1, max: 1 },
        evaluate: (args) => {
          try {
            args[0].roll();
          } catch (e) {
            swallowed.push(e instanceof DiceError ? e.detail.code : String(e));
            return 1;
          }
          return 2;
        },
      },
    ],
    [
      'fails',
      {
        args: { min: 1, max: 1 },
        evaluate: (args, ctx) => {
          try {
            args[0].roll();
          } catch {
            ctx.fail('It did not work.');
          }
          return 0;
        },
      },
    ],
    [
      'crashes',
      {
        args: { min: 1, max: 1 },
        evaluate: (args) => {
          try {
            args[0].roll();
          } catch {
            throw new TypeError('x is not a thing');
          }
          return 0;
        },
      },
    ],
    [
      'again',
      {
        args: { min: 1, max: 1 },
        evaluate: (args) => {
          for (let i = 0; i < 3; i++) {
            try {
              return args[0].roll().items.length;
            } catch {
              /* try again */
            }
          }
          return 9;
        },
      },
    ],
  ]);
  for (const formula of ['safe([[Z]])', '1+safe(1d6+[[Z]])', 'fails([[Z]])', 'crashes([[Z]])', 'again([[Z]])', 'safe(safe([[Z]]))', 'repeat(2, safe([[Z]]))']) {
    const error = notLoaded(formula, { functions, random: () => 0.5 });
    assert.deepEqual(error.vars, { target: 'Z' }, formula);
  }
  assert.ok(swallowed.length > 0 && swallowed.every((code) => code === 'tableNotLoaded'), swallowed.join());
  // With the table loaded, the same functions work.
  assert.equal(number(rollFormula('safe([[A]])', { functions, ...request({ A: ['3'] }) })), 2);
});

test('the same roll can be done again with the same draws once the table is loaded', () => {
  // What a program does: keep the draws, load the table that was missing, and roll again from the start.
  const library: Record<string, Rows> = {
    Armas: ['1d6+2', '[[Dano]]', 'Adaga', '3'],
    Dano: ['2d4', '5', 'Soco'],
  };
  const loaded: Record<string, Rows> = {};
  const formula = 'repeat(3, [[Armas]])';
  const feed = [0.3, 0.1, 0.15, 0.6, 0.8, 0.9, 0.2, 0.55, 0.7, 0.05, 0.95, 0.4];
  const drawn: number[] = [];
  const attempt = (): ReturnType<typeof tryRoll> => {
    let at = 0;
    const random = (): number => {
      if (at === drawn.length) drawn.push(feed[drawn.length % feed.length]);
      return drawn[at++];
    };
    return tryRoll(formula, { notation: 'plain', random, table: tables(loaded) });
  };
  let result = attempt();
  const missing: string[] = [];
  while ('error' in result && result.error.code === 'tableNotLoaded') {
    const target = result.error.vars.target;
    missing.push(target);
    loaded[target] = library[target];
    result = attempt();
  }
  // Armas first, and then the Dano that its second row needs: the first pick (0.3) is the same in every attempt.
  assert.deepEqual(missing, ['Armas', 'Dano']);
  assert.equal(drawn[0], 0.3);
  assert.ok(result.ok, 'error' in result ? result.error.text : '');
  // The same draws, with every table loaded from the start, give the same result.
  let at = 0;
  const again = tryRoll(formula, { notation: 'plain', random: () => drawn[at++], table: tables(library) });
  assert.ok(again.ok);
  assert.deepEqual(unnamed(again), unnamed(result));
  assert.equal(at, drawn.length);
});

test('the README example: roll again with the numbers drawn before, using random.record and random.sequence', () => {
  const cells = ['2', 'Sword', '2d6+3'];
  const reads: string[] = [];
  const readTable = (target: string): TableSource => {
    reads.push(target);
    return { pick: (draw) => ({ text: cells[Math.floor(draw() * cells.length)] }) };
  };
  // The function of the README, with a seeded source in place of Math.random so that the test can compare.
  function rollWithTables(formula: string, tail: RandomSource): ReturnType<typeof tryRoll> {
    const loaded = new Map<string, TableSource>();
    let drawn: number[] = [];
    for (;;) {
      const source = random.record(random.sequence(drawn, { then: tail }));
      const result = tryRoll(formula, { notation: 'plain', random: source, table: (target) => loaded.get(target) });
      if ('error' in result && result.error.code === 'tableNotLoaded') {
        drawn = source.draws.slice();
        const target = (result.error.vars as { target: string }).target;
        loaded.set(target, readTable(target));
      } else return result;
    }
  }
  const result = rollWithTables('1d6+[[Arms#Damage]]', random.seeded(7));
  // The same numbers, rolled at once with the table already loaded, give the same result.
  const direct = tryRoll('1d6+[[Arms#Damage]]', { notation: 'plain', random: random.seeded(7), table: () => readTable('Arms#Damage') });
  assert.deepEqual(result, direct);
  assert.deepEqual(reads, ['Arms#Damage', 'Arms#Damage']);
});
