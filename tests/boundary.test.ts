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

type Group = 'door' | 'parser' | 'evaluator' | 'functions' | 'modifiers' | 'shared';

/** The group a file of `src/` belongs to, by its path with `/` between the folders. */
function groupOf(path: string): Group {
  if (path === 'index.ts' || path === 'review.ts') return 'door';
  if (/^[a-z0-9]+\/parser\.ts$/.test(path)) return 'parser';
  if (path.startsWith('evaluator/')) return 'evaluator';
  if (path.startsWith('functions/')) return 'functions';
  if (path.startsWith('modifiers/')) return 'modifiers';
  return 'shared';
}

/**
 * The files each group may import. `shared` is the common vocabulary: the tree
 * (`ast.ts`), the messages and errors, the result types, the reader, the number
 * format and the name check. A parser may also use the contracts and the
 * registries of `functions/` and `modifiers/`, and the evaluator too.
 */
const SHARED: Record<Group, readonly string[]> = {
  // The door may import everything.
  door: [],
  parser: ['ast.ts', 'errors.ts', 'messages.ts', 'reader.ts', 'types.ts'],
  evaluator: ['ast.ts', 'errors.ts', 'format.ts', 'messages.ts', 'types.ts'],
  functions: ['errors.ts', 'messages.ts', 'types.ts'],
  modifiers: ['ast.ts', 'messages.ts', 'types.ts'],
  shared: ['ast.ts', 'errors.ts', 'format.ts', 'messages.ts', 'names.ts', 'reader.ts', 'types.ts'],
};
const FOLDERS: Record<Group, readonly Group[]> = {
  door: [],
  parser: ['functions', 'modifiers'],
  evaluator: ['evaluator', 'functions', 'modifiers'],
  functions: ['functions'],
  modifiers: ['modifiers'],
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
    const to = groupOf(target);
    if (to === 'shared') return !SHARED[from].includes(target);
    return !FOLDERS[from].includes(to);
  });
}

test('every file of the package imports only what its group may import', () => {
  const files = filesIn(src);
  assert.ok(files.length > 20, 'the engine files were not found');
  const found: string[] = [];
  for (const file of files) {
    const path = relative(src, file).split(sep).join('/');
    for (const spec of offences(path, readFileSync(file, 'utf8'))) found.push(`${path} imports ${spec}`);
  }
  assert.deepEqual(found, []);
});

test('the narrative parser is a parser: the same group, and the same limits as the other two', () => {
  const parsers = filesIn(src)
    .map((file) => relative(src, file).split(sep).join('/'))
    .filter((path) => groupOf(path) === 'parser')
    .sort();
  assert.deepEqual(parsers, ['diceroller/parser.ts', 'narrative/parser.ts', 'roll20/parser.ts']);
  // The evaluator knows no game and reads no notation: it only gets the tree of the narrative dice.
  assert.equal(groupOf('evaluator/symbols.ts'), 'evaluator');
});

test('the table catches an import its group may not make', () => {
  const bad: [string, string][] = [
    ['roll20/parser.ts', "import { parse } from '../diceroller/parser.ts';"],
    ['diceroller/parser.ts', "import { roll20 } from '../roll20/parser.ts';"],
    ['roll20/parser.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['roll20/parser.ts', "import { roll } from '../index.ts';"],
    ['roll20/parser.ts', "import { isNarrative } from '../narrative/parser.ts';"],
    ['diceroller/parser.ts', "import { parseNarrative } from '../narrative/parser.ts';"],
    ['narrative/parser.ts', "import { parse } from '../roll20/parser.ts';"],
    ['narrative/parser.ts', "import { parseFormula } from '../diceroller/parser.ts';"],
    ['narrative/parser.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['narrative/parser.ts', "import { formatNumber } from '../format.ts';"],
    ['narrative/parser.ts', "import { roll } from '../index.ts';"],
    ['evaluator/symbols.ts', "import { parseNarrative } from '../narrative/parser.ts';"],
    ['evaluator/symbols.ts', "import { Reader } from '../reader.ts';"],
    ['roll20/parser.ts', "import { formatNumber } from '../format.ts';"],
    ['evaluator/index.ts', "import { parse } from '../roll20/parser.ts';"],
    ['evaluator/dice.ts', "import { Reader } from '../reader.ts';"],
    ['evaluator/dice.ts', "import { review } from '../review.ts';"],
    ['functions/math.ts', "import type { Node } from '../ast.ts';"],
    ['functions/math.ts', "import { evaluateFormula } from '../evaluator/index.ts';"],
    ['modifiers/registry.ts', "import { BUILT_IN } from '../functions/registry.ts';"],
    ['reader.ts', "import { parse } from './roll20/parser.ts';"],
    ['ast.ts', "import { evaluateFormula } from './evaluator/index.ts';"],
    ['types.ts', "import { roll } from './index.ts';"],
    ['evaluator/dice.ts', "import { x } from '../../outside.ts';"],
    ['evaluator/dice.ts', "import { x } from 'node:fs';"],
    ['evaluator/dice.ts', "const m = await import('../roll20/parser.ts');"],
    ['evaluator/dice.ts', "import {\n  a,\n  b,\n} from '../roll20/parser.ts';"],
  ];
  for (const [file, source] of bad) assert.equal(offences(file, source).length, 1, `${file}: ${source}`);
});

test('the table allows what the design lets each group import', () => {
  const good: [string, string][] = [
    ['index.ts', "import { parse } from './roll20/parser.ts';"],
    ['review.ts', "import { parseFormula } from './diceroller/parser.ts';"],
    ['index.ts', "import { isNarrative, parseNarrative } from './narrative/parser.ts';"],
    ['narrative/parser.ts', "import { Reader } from '../reader.ts';\nimport type { Rules, SymbolId } from '../ast.ts';\nimport { message } from '../messages.ts';\nimport { DiceError } from '../errors.ts';"],
    ['evaluator/symbols.ts', "import type { Node, SymbolId } from '../ast.ts';\nimport { highlightFor } from './highlight.ts';\nimport { MAX_DICE } from './types.ts';"],
    ['roll20/parser.ts', "import { Reader } from '../reader.ts';\nimport type { Node } from '../ast.ts';\nimport { message } from '../messages.ts';"],
    ['roll20/parser.ts', "import { BUILT_IN_MODIFIERS } from '../modifiers/registry.ts';\nimport type { RollFunction } from '../functions/types.ts';"],
    ['diceroller/parser.ts', "import { DiceError } from '../errors.ts';\nimport type { Faces } from '../ast.ts';"],
    ['evaluator/dice.ts', "import { formatNumber } from '../format.ts';\nimport { tooMany } from './values.ts';"],
    ['evaluator/calls.ts', "import { BUILT_IN } from '../functions/registry.ts';"],
    ['functions/math.ts', "import { message } from '../messages.ts';\nimport type { RollFunction } from './types.ts';"],
    ['modifiers/roll20.ts', "import type { Target } from '../ast.ts';\nimport type { Comparison } from './types.ts';"],
    ['ast.ts', "import type { DiceModifier } from './modifiers/types.ts';"],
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
      // The tests may read Node's own modules; the engines may not.
      if (inTests && spec.startsWith('node:')) continue;
      const inside = spec.startsWith('.') && (resolve(dirname(file), spec) + sep).startsWith(root + sep);
      if (!inside) found.push(`${relative(root, file)} imports ${spec}`);
    }
  }
  assert.deepEqual(found, []);
});
