/**
 * The pure parts of the playground page: the state, the link (the hash), the history, the pause before `check`,
 * the readers of the Names and Tables areas and the Code panel. They need no browser and no `dist/`.
 *
 * Safeguards: S37 (a heavy link waits for Roll), S53 (a hash over 64 kB is ignored), S54 (10 rolls of history, 150 ms
 * pause) and S60 (the Code panel writes every text as a `JSON.stringify` literal).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { basic, createEngine, DEFAULT_LIMITS, isName, MAX_LIMITS, obsidiandiceroller, random, rpgdiceroller } from '../src/index.ts';
import { avrae, fvtt, isNarrative, narrative, roll20, rollem } from './external.ts';
import { codeFor, installFor, installLine } from '../playground/src/code.ts';
import { EXAMPLES } from '../playground/src/examples.ts';
import { parseNames, parseTables, tableSource, toRollOptions } from '../playground/src/config.ts';
import { NAMES, notationsFor, READ_BY_AUTO } from '../playground/src/notations.ts';
import { addToHistory, areaOf, CHECK_PAUSE_MS, DEFAULT_STATE, decodeHash, encodeHash, fromBase64Url, HISTORY_MAX, holdsRoll, isOpenable, MAX_HASH_CHARS, optionsProblem, parseSeed, pause, toBase64Url } from '../playground/src/state.ts';
import type { Clock, HistoryEntry, State } from '../playground/src/state.ts';

const page = { version: '1.0.0-beta.1+abc', defaults: DEFAULT_LIMITS };
const state = (change: Partial<State> = {}): State => ({ ...DEFAULT_STATE, dicerollerDefaults: {}, limits: {}, ...change });
const tools = { isName, isNarrative, notations: { roll20, obsidiandiceroller, rpgdiceroller, basic, fvtt, avrae, rollem, narrative }, seeded: random.seeded, sequence: random.sequence };

test('base64url keeps any text, and refuses what is not base64url', () => {
  for (const text of ['', 'a', '4d6kh3', 'ação — 🎲', '<img src=x onerror=alert(1)>', 'x'.repeat(100_000)]) assert.equal(fromBase64Url(toBase64Url(text)), text);
  assert.doesNotMatch(toBase64Url('???>>>~~~'), /[+/=]/);
  assert.throws(() => fromBase64Url('a+b'));
  assert.throws(() => fromBase64Url('a'));
  assert.throws(() => fromBase64Url('_w'), 'bytes that are not UTF-8');
});

test('the hash keeps what differs from the default, and reads back the same state', () => {
  const full = state({ formula: '2d6 ação', notation: 'obsidiandiceroller', fixedSeed: '7', names: 'a = 1', tables: 'T\nx', average: true, algorithm: 'sfc32', dicerollerDefaults: { faces: 20 }, limits: { steps: 300_000, dice: DEFAULT_LIMITS.dice } });
  const hash = encodeHash(full, 7, page.version, DEFAULT_LIMITS);
  const back = decodeHash(`#${hash}`, page);
  assert.deepEqual(back.warnings, []);
  assert.equal(back.source, 7);
  assert.deepEqual(back.state, { ...full, limits: { steps: 300_000 } });
  const plain = encodeHash(state(), 42, page.version, DEFAULT_LIMITS);
  assert.match(plain, /^v=1&ver=1\.0\.0-beta\.1%2Babc&f=[\w-]+&s=42$/);
  assert.equal(decodeHash(`#${plain}`, page).state.fixedSeed, '', 'no pin, no fixed seed');
  assert.equal(decodeHash(`#${plain}`, page).source, 42);
});

test('a link of another version, an unknown notation and an unknown format give warnings', () => {
  const other = decodeHash(`#v=1&ver=0.9.0&f=${toBase64Url('1d6')}&n=klingon&s=1`, page);
  assert.equal(other.state.notation, 'roll20');
  assert.equal(other.warnings.length, 2);
  assert.match(other.warnings[0], /Made with 0\.9\.0; this page is 1\.0\.0-beta\.1\+abc\. Results may differ\./);
  const unknown = decodeHash('#v=2&f=MWQ2&s=1', page);
  assert.equal(unknown.link, false);
  assert.equal(unknown.warnings.length, 1);
  assert.equal(decodeHash('', page).warnings.length, 0);
});

test('a link from before D65 reads the notation of Dice Roller by its old name', () => {
  const old = decodeHash(`#v=1&f=${toBase64Url('1d66%')}&n=diceroller`, page);
  assert.equal(old.state.notation, 'obsidiandiceroller');
  assert.deepEqual(old.warnings, []);
});

test('a seed with half of a character still has a link', () => {
  const seed = parseSeed(' \ud800a ');
  assert.equal(seed, '\ufffda');
  assert.equal(decodeHash(`#${encodeHash(state(), seed, '1', DEFAULT_LIMITS)}`, page).source, seed);
  assert.deepEqual([parseSeed('42'), parseSeed('99999999999999999999'), parseSeed('🎲')], [42, '99999999999999999999', '🎲']);
});

test('a hash that the page can open is one that it reads (Safeguard S53)', () => {
  for (const size of [MAX_HASH_CHARS - 1, MAX_HASH_CHARS, MAX_HASH_CHARS + 1]) {
    const hash = '#v=1&f=MWQ2&x='.padEnd(size + 1, 'a');
    assert.equal(isOpenable(hash), decodeHash(hash, page).link, String(size));
  }
});

test('an option that is wrong is said in words for a person', () => {
  const wrong = (change: Partial<State>): string => optionsProblem(state(change), MAX_LIMITS);
  assert.equal(wrong({}), '');
  assert.equal(wrong({ limits: { dice: MAX_LIMITS.dice } }), '');
  for (const dice of [0, 1.5, -1, MAX_LIMITS.dice + 1]) assert.equal(wrong({ limits: { dice } }), `The limit dice must be a whole number from 1 to ${MAX_LIMITS.dice}.`);
  assert.match(wrong({ notation: 'obsidiandiceroller', dicerollerDefaults: { count: 1.5 } }), /^Count, in the Dice Roller defaults, must be a whole number/);
  assert.match(wrong({ notation: 'obsidiandiceroller', dicerollerDefaults: { count: 2, faces: 0 } }), /^Faces/);
  assert.equal(wrong({ notation: 'obsidiandiceroller', dicerollerDefaults: { count: 2, faces: 20 } }), '');
  // The box of these two is only on the screen in that notation.
  assert.equal(wrong({ notation: 'basic', dicerollerDefaults: { count: 1.5 } }), '');
});

test('an example leaves the names and the tables of the person, or keeps them to put back', () => {
  assert.deepEqual(areaOf('mine = 1', ''), { text: 'mine = 1', lost: null });
  assert.deepEqual(areaOf('mine = 1', 'a = 2', 'b = 3'), { text: 'b = 3', lost: 'mine = 1' });
  // What the last example wrote is not of the person, until they change it.
  assert.deepEqual(areaOf('a = 2', 'a = 2'), { text: '', lost: null });
  assert.deepEqual(areaOf('a = 2', 'a = 2', 'b = 3'), { text: 'b = 3', lost: null });
  assert.deepEqual(areaOf('a = 2\nc = 4', 'a = 2'), { text: 'a = 2\nc = 4', lost: null });
  assert.deepEqual(areaOf(' \n', '', 'b = 3'), { text: 'b = 3', lost: null });
});

test('a malformed hash gives a warning and the usual state', () => {
  for (const hash of ['#v=1&f=!!!&s=1', `#v=1&f=${toBase64Url('1d6')}&lim=${toBase64Url('[1]')}`, `#v=1&dd=${toBase64Url('{')}`]) {
    const read = decodeHash(hash, page);
    assert.equal(read.link, false, hash);
    assert.equal(read.warnings.length, 1, hash);
    assert.equal(read.state.formula, DEFAULT_STATE.formula);
  }
});

test('Safeguard S53: a hash of 65 kB is ignored with a warning, and one of 63 kB is read', () => {
  const link = (size: number): string => `#v=1&f=${toBase64Url('1d6')}&s=1&names=${'A'.repeat(size - 40)}`;
  const big = decodeHash(link(65 * 1024), page);
  assert.equal(big.link, false);
  assert.match(big.warnings[0], /longer than 64 kB/);
  const fits = decodeHash(link(63 * 1024), page);
  assert.equal(fits.link, true);
  assert.equal(fits.state.formula, '1d6');
  assert.equal(MAX_HASH_CHARS, 65536);
});

test('Safeguard S37: a link with limits above the default, with names or with tables waits for Roll', () => {
  const read = (change: Partial<State>): boolean => decodeHash(`#${encodeHash(state(change), 1, page.version, DEFAULT_LIMITS)}`, page).holdRoll;
  assert.equal(read({}), false);
  assert.equal(read({ average: true, algorithm: 'sfc32', dicerollerDefaults: { count: 2 } }), false);
  assert.equal(read({ limits: { steps: DEFAULT_LIMITS.steps + 1 } }), true);
  assert.equal(read({ limits: { steps: DEFAULT_LIMITS.steps - 1 } }), false, 'lower limits do less work');
  assert.equal(read({ names: 'a = 1' }), true);
  assert.equal(read({ tables: 'T\nx' }), true);
  assert.equal(holdsRoll(state({ names: '  \n' }), DEFAULT_LIMITS), false);
});

test('Safeguard S54: the history keeps 10 rolls, and the oldest leaves', () => {
  let history: HistoryEntry[] = [];
  for (let i = 1; i <= 11; i++) history = addToHistory(history, { text: `roll ${i}`, hash: `#${i}` });
  assert.equal(history.length, HISTORY_MAX);
  assert.equal(HISTORY_MAX, 10);
  assert.equal(history[0].text, 'roll 11');
  assert.equal(history.at(-1)?.text, 'roll 2');
});

test('Safeguard S54: two keys in 100 ms give one check, 150 ms after the last', () => {
  let now = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  let next = 0;
  const clock: Clock = {
    setTimeout: (run, ms) => (timers.set(++next, { at: now + ms, run }), next),
    clearTimeout: (id) => void timers.delete(id as number),
  };
  const advance = (ms: number): void => {
    now += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
  };
  let checks = 0;
  const later = pause(() => checks++, CHECK_PAUSE_MS, clock);
  later();
  advance(100);
  later();
  advance(100);
  assert.equal(checks, 0);
  advance(60);
  assert.equal(checks, 1);
  advance(1000);
  assert.equal(checks, 1);
  assert.equal(CHECK_PAUSE_MS, 150);
});

test('the Names area: numbers, saved formulas, and mistakes with the number of the line', () => {
  const read = parseNames('attack = 1d20+5\n\nstrength = 3\nd6 = 1\nbroken\nempty =\nbonus = -2.5\ngoblin = 2g1y', 'auto', tools);
  assert.deepEqual([...read.names], [
    ['attack', { formula: '1d20+5', notation: 'roll20' }],
    ['strength', 3],
    ['bonus', -2.5],
    ['goblin', { formula: '2g1y', notation: 'narrative' }],
  ]);
  assert.deepEqual(read.errors.map((error) => error.message), ['line 4: `d6` is not a name', 'line 5: missing `=`', 'line 6: missing a number or a formula after `=`']);
  assert.deepEqual([...parseNames('a = 2d6', 'obsidiandiceroller', tools).names], [['a', { formula: '2d6', notation: 'obsidiandiceroller' }]]);
});

test('the Tables area: blocks, columns, and mistakes with the number of the line', () => {
  const read = parseTables('Loot\n10 gold | common\nA rusty sword | rare\n\nEmpty\n\nLoot\nagain');
  assert.deepEqual([...read.tables], [['Loot', [['10 gold', 'common'], ['A rusty sword', 'rare']]]]);
  assert.deepEqual(read.errors.map((error) => error.message), ['line 5: the table `Empty` has no rows', 'line 7: the table `Loot` is already defined']);
  const source = tableSource(read.tables.get('Loot')!);
  assert.deepEqual(source.pick(() => 0.9, null), { text: 'A rusty sword' });
  assert.deepEqual(source.pick(() => 0, 2), { text: 'common' });
  assert.ok('error' in source.pick(() => 0, 3));
});

test('the options of the screen become the options of a roll, and the roll repeats', async () => {
  const request = state({ formula: 'attack+[[Loot]]', names: 'attack = 3', tables: 'Loot\n5', average: false });
  const options = toRollOptions(request, 42, tools);
  const { roll } = await import('./all.ts');
  assert.equal(roll('attack+[[Loot]]', options).total, 8);
  assert.equal(roll('4d6kh3', toRollOptions(state(), 42, tools)).text, '4d6kh3 = [1, 3, 5, 1d] = 9');
  assert.equal(roll('1d6', toRollOptions(state({ average: true }), 1, tools)).total, 3.5);
});

test('every example rolls with its notation, and every notation has one', () => {
  for (const { label, formula, notation, names = '', tables = '' } of EXAMPLES) {
    const request = state({ formula, notation, names, tables });
    const engine = createEngine({ notation: notationsFor(request, tools.notations) });
    assert.doesNotThrow(() => engine.roll(formula, toRollOptions(request, 42, tools)), label);
  }
  const used = new Set(EXAMPLES.map(({ notation }) => notation));
  assert.deepEqual(NAMES.filter((name) => !used.has(name)), []);
  // The page of an example is found from `docs/notations/`.
  for (const { label, about } of EXAMPLES) if (!about.includes('/blob/')) assert.ok(existsSync(new URL(about, new URL('../docs/notations/', import.meta.url))), label);
  assert.equal(new Set(EXAMPLES.map(({ label }) => label)).size, EXAMPLES.length, 'the smoke test finds an example by its label');
});

test('the notations of the Discord bots import from their packages, and Auto reads as it did without them', () => {
  for (const [notation, formula] of [['avrae', '(2d8, 1d12 + 1)kh1'], ['rollem', '7d10>>8']] as const) {
    const code = codeFor({ state: state({ formula, notation }), source: 1, text: '', names: new Map(), tables: new Map() });
    assert.match(code, new RegExp(`import \\{ ${notation} \\} from .diceglot-${notation}.;`));
  }
  const all = notationsFor(state({ notation: 'auto' }), tools.notations);
  const before = all.filter((one) => one !== avrae && one !== rollem);
  assert.equal(before.length, all.length - 2);
  for (const formula of ['4d6kh3', '3a2d', '2g1y1p', '1dS', '{1d20, 10}kh', '1d6+2', 'x']) {
    const [now, then] = [all, before].map((notation) => createEngine({ notation }).check(formula));
    assert.equal(now.notation, then.notation, formula);
    assert.equal(now.ok, then.ok, formula);
  }
});

/** The packages that a code imports, in order. */
const importedBy = (code: string): string[] => [...code.matchAll(/^import .* from .([\w-]+).;$/gm)].map((match) => match[1]);

test('with Auto, the code imports only the notations that Auto can pick', () => {
  const picked = NAMES.filter((name, i) => i === 0 || tools.notations[name].detects !== undefined);
  assert.deepEqual(READ_BY_AUTO, picked);
  const code = codeFor({ state: state({ formula: '3a2d', notation: 'auto' }), source: 1, text: '', names: new Map(), tables: new Map() });
  assert.deepEqual(importedBy(code), ['diceglot', 'diceglot-roll20', 'diceglot-narrative']);
  assert.ok(code.includes("notation: ['auto', roll20, narrative],"));
});

test('the command of the Code panel installs every package that the code imports', () => {
  for (const notation of ['auto', ...NAMES] as const) {
    const code = codeFor({ state: state({ notation }), source: 1, text: '', names: new Map(), tables: new Map() });
    assert.equal(installFor(state({ notation }), '2.0.0'), `npm install ${importedBy(code).join(' ')}`);
  }
  assert.equal(installFor(state({ notation: 'rollem' }), '3.0.0-beta.1'), 'npm install diceglot@next diceglot-rollem');
  assert.equal(installFor(state({ notation: 'basic' }), '3.0.0-beta.1'), 'npm install diceglot@next');
  // The page of a version says only the command, and the one of the main branch says that it may not be enough.
  assert.equal(installLine(state({ notation: 'basic' }), '2.0.0', false), '// npm install diceglot');
  assert.equal(installLine(state({ notation: 'basic' }), '2.0.0', true), '// npm install diceglot (this page is newer than diceglot 2.0.0: something new here needs the next version)');
});

test('Safeguard S60: the Code panel writes each text as the literal of JSON.stringify', () => {
  const formula = "it's `x` ${1}\n</script> \u2028 \"q\"";
  const names = new Map([['we"ird', { formula: "a'b\n</script>", notation: 'roll20' as const }]]);
  const tables = new Map([['T`${x}', [['c"1', '</script>']]]]);
  const code = codeFor({ state: state({ formula, notation: 'roll20' }), source: "se'ed", text: `${formula} = 1`, names, tables });
  const literal = (value: unknown): string => JSON.stringify(value).replace(/\u2028/g, '\\u2028');
  assert.ok(code.includes(`engine.roll(${literal(formula)})`));
  assert.ok(code.includes(literal('we"ird')) && code.includes(literal({ formula: "a'b\n</script>", notation: 'roll20' })));
  assert.ok(code.includes(literal('T`${x}')) && code.includes(literal([['c"1', '</script>']])));
  assert.ok(code.includes(`random.seeded(${literal("se'ed")}, "xoshiro128**")`));
  assert.ok(code.includes(`// ${literal(`${formula} = 1`)}`));
  // The only raw line breaks are the ones of the code: no text of the person starts a new line.
  assert.ok(!code.includes('\u2028'));
  assert.ok(!code.split('\n').some((line) => line.startsWith('</script>')));
});
