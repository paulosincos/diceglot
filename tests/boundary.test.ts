/**
 * What may import what inside the package, and that nothing leaves its
 * folder. The door (`src/index.ts`) is the only way in from outside, and the
 * evaluator never reads a notation: the door hands it a function that does.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');

/** Every module specifier a source imports or re-exports, static or dynamic. */
function specifiers(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, // import x from '...', export * from '...'
    /\bimport\s*['"]([^'"]+)['"]/g, // import '...'
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // import('...')
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // require('...')
  ];
  for (const pattern of patterns) {
    for (let m = pattern.exec(source); m; m = pattern.exec(source)) found.push(m[1]);
  }
  return found;
}

/** Every `.ts` under `dir`. */
function filesIn(dir: string): string[] {
  const files: string[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.ts')) files.push(path);
    }
  };
  walk(dir);
  return files;
}

type Group = 'door' | 'notation' | 'contract' | 'evaluator' | 'functions' | 'modifiers' | 'random' | 'config' | 'shared';

/** The group a file of `src/` belongs to, by its path with `/` between the folders. */
function groupOf(path: string): Group {
  if (path === 'index.ts' || path === 'engine.ts' || path === 'readers.ts' || path === 'async.ts' || path === 'attempts.ts' || path.startsWith('parts/')) return 'door';
  if (path === 'build.ts' || path === 'check.ts' || path === 'context.ts' || path === 'kit.ts' || path === 'notation.ts') return 'contract';
  if (path.startsWith('evaluator/')) return 'evaluator';
  if (path.startsWith('functions/')) return 'functions';
  if (path.startsWith('modifiers/')) return 'modifiers';
  if (path.startsWith('random/')) return 'random';
  if (path.startsWith('config/')) return 'config';
  // Any other folder is of a notation.
  if (path.includes('/')) return 'notation';
  return 'shared';
}

/**
 * The files each group may import. `shared` is the common vocabulary: the tree
 * (`ast.ts`), its arithmetic (`arith.ts`), the messages and errors, the result
 * types, the reader, the number format and the name check. `contract` is what a notation is written with (D67): a
 * notation imports `kit.ts` and its own folder, and nothing else. The evaluator may also use the contracts and the
 * registries of `functions/` and `modifiers/`.
 */
const SHARED: Record<Group, readonly string[]> = {
  // The door may import everything.
  door: [],
  notation: ['kit.ts'],
  contract: ['arith.ts', 'ast.ts', 'build.ts', 'context.ts', 'errors.ts', 'limits.ts', 'messages.ts', 'notation.ts', 'reader.ts', 'types.ts'],
  evaluator: ['arith.ts', 'ast.ts', 'errors.ts', 'format.ts', 'limits.ts', 'messages.ts', 'notations.ts', 'types.ts'],
  functions: ['errors.ts', 'limits.ts', 'messages.ts', 'types.ts'],
  modifiers: ['ast.ts', 'messages.ts', 'types.ts'],
  random: ['errors.ts', 'messages.ts', 'types.ts'],
  config: ['errors.ts', 'limits.ts', 'messages.ts', 'names.ts', 'notation.ts', 'notations.ts', 'types.ts'],
  shared: ['ast.ts', 'errors.ts', 'format.ts', 'limits.ts', 'messages.ts', 'names.ts', 'notation.ts', 'reader.ts', 'types.ts'],
};
const FOLDERS: Record<Group, readonly Group[]> = {
  door: [],
  notation: [],
  contract: ['config', 'functions', 'modifiers'],
  evaluator: ['evaluator', 'functions', 'modifiers'],
  functions: ['functions'],
  modifiers: ['modifiers'],
  random: ['random'],
  config: ['config', 'functions', 'modifiers'],
  shared: ['functions', 'modifiers'],
};

/** The imports of `file` (a path relative to `src/`, with `/`) that its group may not make. */
function offences(file: string, source: string): string[] {
  const from = groupOf(file);
  return specifiers(source).filter((spec) => {
    if (!spec.startsWith('.')) return true;
    const target = relative(src, resolve(src, dirname(file), spec)).split(sep).join('/');
    if (target.startsWith('..')) return true;
    if (from === 'door') return false;
    if (SHARED[from].includes(target)) return false;
    const to = groupOf(target);
    if (to === 'notation') return from !== 'notation' || dirname(target) !== dirname(file);
    return !FOLDERS[from].includes(to);
  });
}

test('every file of the package imports only what its group may import', () => {
  const files = filesIn(src);
  assert.ok(files.length > 20, 'the source files were not found');
  const found: string[] = [];
  for (const file of files) {
    const path = relative(src, file).split(sep).join('/');
    for (const spec of offences(path, readFileSync(file, 'utf8'))) found.push(`${path} imports ${spec}`);
  }
  assert.deepEqual(found, []);
});

test('the notations of the package are the same group, with the same limits (D67)', () => {
  const folders = new Set(
    filesIn(src)
      .map((file) => relative(src, file).split(sep).join('/'))
      .filter((path) => groupOf(path) === 'notation')
      .map((path) => dirname(path)),
  );
  assert.deepEqual([...folders].sort(), ['basic', 'diceroller', 'rpgdiceroller']);
  // The evaluator knows no game and reads no notation: it only gets the tree of the dice of symbols.
  assert.equal(groupOf('evaluator/symbols.ts'), 'evaluator');
});

const NOTATIONS = ['basic', 'obsidiandiceroller', 'rpgdiceroller'];

/** The names of notations that a source writes as a text, outside its comments. */
function notationsIn(source: string): string[] {
  const code = source.replace(/\/\*[^]*?\*\/|(^|\s)\/\/.*/g, '');
  return NOTATIONS.filter((name) => new RegExp(`['"\`]${name}['"\`]`).test(code));
}

test('no file but the parsers decides anything by the name of a notation (D66)', () => {
  const found: string[] = [];
  for (const file of filesIn(src)) {
    const path = relative(src, file).split(sep).join('/');
    const names = notationsIn(readFileSync(file, 'utf8'));
    // A notation may name only itself.
    if (path.endsWith('/parser.ts')) assert.equal(names.length, 1, `${path} names ${names.join(', ')}`);
    else if (names.length > 0) found.push(`${path} names ${names.join(', ')}`);
  }
  assert.deepEqual(found, []);
  // The search sees a name in the code, and not one in a comment.
  assert.deepEqual(notationsIn("if (notation === 'obsidiandiceroller') return; // not 'rpgdiceroller'\n/* 'rpgdiceroller' */"), ['obsidiandiceroller']);
});

test('the table catches an import its group may not make', () => {
  const bad: [string, string][] = [
    ['rpgdiceroller/parser.ts', "import { parse } from '../diceroller/parser.ts';"],
    ['rpgdiceroller/parser.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['rpgdiceroller/parser.ts', "import { roll } from '../index.ts';"],
    ['diceroller/parser.ts', "import { rpgdiceroller } from '../rpgdiceroller/parser.ts';"],
    ['rpgdiceroller/parser.ts', "import { arith } from '../evaluator/values.ts';"],
    ['evaluator/symbols.ts', "import { rpgdiceroller } from '../rpgdiceroller/parser.ts';"],
    ['evaluator/symbols.ts', "import { Reader } from '../reader.ts';"],
    ['rpgdiceroller/parser.ts', "import { formatNumber } from '../format.ts';"],
    ['rpgdiceroller/parser.ts', "import { Reader } from '../reader.ts';"],
    ['rpgdiceroller/parser.ts', "import type { Node } from '../ast.ts';"],
    ['rpgdiceroller/parser.ts', "import { Builder } from '../build.ts';"],
    ['rpgdiceroller/parser.ts', "import { NO_MODIFIERS } from '../modifiers/registry.ts';"],
    ['diceroller/parser.ts', "import { RPG_DICE_ROLLER_FUNCTIONS } from '../rpgdiceroller/functions.ts';"],
    ['rpgdiceroller/functions.ts', "import { mapping } from '../functions/math.ts';"],
    ['kit.ts', "import { rpgdiceroller } from './rpgdiceroller/parser.ts';"],
    ['evaluator/dice.ts', "import { Builder } from '../build.ts';"],
    ['modifiers/registry.ts', "import { FUNCTIONS } from '../rpgdiceroller/functions.ts';"],
    ['evaluator/index.ts', "import { parse } from '../rpgdiceroller/parser.ts';"],
    ['evaluator/dice.ts', "import { Reader } from '../reader.ts';"],
    ['functions/math.ts', "import type { Node } from '../ast.ts';"],
    ['functions/math.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['modifiers/registry.ts', "import { BUILT_IN } from '../functions/registry.ts';"],
    ['reader.ts', "import { parse } from './rpgdiceroller/parser.ts';"],
    ['notation.ts', "import { rpgdiceroller } from './rpgdiceroller/parser.ts';"],
    ['evaluator/tables.ts', "import type { Notation } from '../notation.ts';"],
    ['rpgdiceroller/parser.ts', "import { readContext } from '../context.ts';"],
    ['ast.ts', "import { evaluateFormula } from './evaluator/index.ts';"],
    ['types.ts', "import { roll } from './index.ts';"],
    ['evaluator/dice.ts', "import { seeded } from '../random/index.ts';"],
    ['random/seeded.ts', "import { parse } from '../rpgdiceroller/parser.ts';"],
    ['random/seeded.ts', "import { Run } from '../evaluator/types.ts';"],
    ['evaluator/dice.ts', "import { merge } from '../config/merge.ts';"],
    ['config/merge.ts', "import { parse } from '../rpgdiceroller/parser.ts';"],
    ['config/validate.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['evaluator/dice.ts', "import { x } from '../../outside.ts';"],
    ['evaluator/dice.ts', "import { x } from 'node:fs';"],
    ['evaluator/dice.ts', "const m = await import('../rpgdiceroller/parser.ts');"],
    ['evaluator/dice.ts', "import {\n  a,\n  b,\n} from '../rpgdiceroller/parser.ts';"],
  ];
  for (const [file, source] of bad) assert.equal(offences(file, source).length, 1, `${file}: ${source}`);
});

test('the table allows what the design lets each group import', () => {
  const good: [string, string][] = [
    ['index.ts', "import { parse } from './rpgdiceroller/parser.ts';"],
    ['readers.ts', "import { evaluateFormula } from './evaluator/index.ts';\nimport { parse } from './rpgdiceroller/parser.ts';"],
    ['diceroller/parser.ts', "import { DiceError, Reader, message } from '../kit.ts';"],
    ['evaluator/symbols.ts', "import type { Node, SymbolId } from '../ast.ts';\nimport { highlightFor } from './highlight.ts';\nimport { Run } from './types.ts';"],
    ['rpgdiceroller/parser.ts', "import { Reader } from '../kit.ts';\nimport { FUNCTIONS } from './functions.ts';"],
    ['kit.ts', "export { Reader } from './reader.ts';\nexport type { RollFunction } from './functions/types.ts';"],
    ['check.ts', "import type { Builder } from './build.ts';\nimport type { Reading } from './notation.ts';"],
    ['evaluator/dice.ts', "import { formatNumber } from '../format.ts';\nimport { tooMany } from './values.ts';"],
    ['evaluator/calls.ts', "import { BUILT_IN } from '../functions/registry.ts';"],
    ['functions/math.ts', "import { message } from '../messages.ts';\nimport type { RollFunction } from './types.ts';"],
    ['ast.ts', "import type { DiceModifier } from './modifiers/types.ts';"],
    ['index.ts', "import * as random from './random/index.ts';"],
    ['config/resolve.ts', "import { BUILT_IN } from '../functions/registry.ts';\nimport { DEFAULT_LIMITS } from '../limits.ts';\nimport type { Settings } from '../types.ts';"],
    ['random/index.ts', "import type { RandomInput } from '../types.ts';\nimport { seeded } from './seeded.ts';"],
  ];
  for (const [file, source] of good) assert.deepEqual(offences(file, source), [], `${file}: ${source}`);
});

test('nothing in the package, tests included, imports a file outside its folder or any package', () => {
  // This file is left out: it holds import lines as samples, in strings.
  const files = [...filesIn(src), ...filesIn(join(root, 'tests'))].filter((file) => !file.endsWith(`${sep}boundary.test.ts`));
  const found: string[] = [];
  for (const file of files) {
    const inTests = file.startsWith(join(root, 'tests') + sep);
    for (const spec of specifiers(readFileSync(file, 'utf8'))) {
      // The tests may read Node's own modules; the sources may not.
      if (inTests && spec.startsWith('node:')) continue;
      // The playground offers notations of other packages, which come as source: its tests build them.
      if (spec === 'esbuild' && file === join(root, 'tests', 'external.ts')) continue;
      const inside = spec.startsWith('.') && (resolve(dirname(file), spec) + sep).startsWith(root + sep);
      if (!inside) found.push(`${relative(root, file)} imports ${spec}`);
    }
  }
  assert.deepEqual(found, []);
});

test('the ids of a roll do not depend on rollDice, which only uses them (D60)', () => {
  const read = (path: string): string => readFileSync(join(src, path), 'utf8');
  // One place gives the numbers of the thrown dice, and it needs nothing of the dice from outside.
  const givers = filesIn(src).filter((path) => /nextThrown(\+\+| \+=)/.test(readFileSync(path, 'utf8')));
  assert.deepEqual(givers.map((path) => relative(src, path).split(sep).join('/')), ['evaluator/thrown.ts']);
  assert.deepEqual(specifiers(read('evaluator/thrown.ts')), ['./types.ts']);
  assert.ok(!/\.outside\b/.test(read('evaluator/thrown.ts')));
  // The attempts, which call `rollDice`, get the id of the roll and the numbers of the dice, and make none.
  assert.ok(!/nextThrown(\+\+| \+=)|newRollId/.test(read('attempts.ts')));
});
