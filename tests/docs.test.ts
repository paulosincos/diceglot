/**
 * The documentation is tested: every code block of `README.md`, of `docs/**\/*.md` and of the `@example` of the comments of `src/` runs, passes the
 * type checker, and imports only from `'diceglot'` and from `./my-notation.ts`, the notation of `examples/my-notation/`; every relative link points to a file of `docs/`.
 *
 * How a block is read:
 * - a block marked ` ```ts no-run ` is not run (for a piece that is not complete), and the type checker still reads it;
 * - a line `expression; // → value` becomes `assert.deepStrictEqual(expression, value);`;
 * - `from 'diceglot'` is the source of the package, so the test needs no build;
 * - a block of an `@example` has no import of `'diceglot'`, as in an editor, so the test imports the names it uses (D108);
 * - a block that gives a value uses a seed or `random.sequence`, so the value is always the same.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as diceglot from '../src/index.ts';

const { configure, getConfig } = diceglot;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_URL = pathToFileURL(join(ROOT, 'src', 'index.ts')).href;

/** The notation that the guides use where a formula has a function, a modifier or a table. The package has none that takes the ones of a program. */
const MY_NOTATION = readFileSync(join(ROOT, 'examples', 'my-notation', 'my-notation.ts'), 'utf8');

/** `imports` are the names that the test imports for an `@example`. */
type Block = { file: string; line: number; lang: string; noRun: boolean; code: string; imports?: readonly string[] };

/** The Markdown files that are tested: the README and everything under `docs/`. */
function markdownFiles(): string[] {
  const docs = (readdirSync(join(ROOT, 'docs'), { recursive: true }) as string[])
    .filter((f) => f.endsWith('.md'))
    .map((f) => 'docs/' + f.split('\\').join('/'))
    .sort();
  return ['README.md', ...docs];
}

const FENCE = /^(`{3,})\s*([\w-]*)\s*(.*)$/;

/** Splits a Markdown file into code blocks and prose lines (the prose has the blocks cut out, with the same line numbers). */
function parse(file: string): { blocks: Block[]; prose: { line: number; text: string }[] } {
  const lines = readFileSync(join(ROOT, file), 'utf8').split(/\r?\n/);
  const blocks: Block[] = [];
  const prose: { line: number; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i]);
    if (!open) {
      prose.push({ line: i + 1, text: lines[i] });
      continue;
    }
    const fence = open[1];
    const body: string[] = [];
    let j = i + 1;
    while (j < lines.length && !(lines[j].startsWith(fence) && lines[j].slice(fence.length).trim() === '')) body.push(lines[j++]);
    blocks.push({ file, line: i + 1, lang: open[2], noRun: /\bno-run\b/.test(open[3]), code: body.join('\n') });
    i = j;
  }
  return { blocks, prose };
}

const parsed = markdownFiles().map((file) => ({ file, ...parse(file) }));

/** The code of every `@example` of a file of `src/`. */
function examplesOf(file: string): Block[] {
  const lines = readFileSync(join(ROOT, file), 'utf8').split(/\r?\n/);
  const text = (line: string): string => line.replace(/^\s*\* ?/, '');
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (text(lines[i]) !== '@example') continue;
    const open = lines.findIndex((line, at) => at > i && text(line).startsWith('```'));
    const close = lines.findIndex((line, at) => at > open && text(line) === '```');
    const code = lines.slice(open + 1, close).map(text).join('\n');
    const imports = Object.keys(diceglot).filter((name) => new RegExp(`(?<![.\\w])${name}\\b(?!:)`).test(code) && !new RegExp(`const (?:${name}\\b|\\{[^}]*\\b${name}\\b)`).test(code));
    blocks.push({ file, line: open + 1, lang: 'ts', noRun: false, code, imports });
    i = close;
  }
  return blocks;
}

const examples = (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).map((f) => 'src/' + f.split('\\').join('/')).sort().flatMap(examplesOf);
const codeBlocks = [...parsed.flatMap((p) => p.blocks).filter((b) => b.lang === 'ts' || b.lang === 'js'), ...examples];
const where = (b: Block, line = 0): string => `${b.file}:${b.line + line}`;

/** `expression; // → value` becomes an assertion. A line keeps its number. */
function withAssertions(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      const m = /^(\s*(?:if \(.+?\.ok\) )?)(.+?);\s*\/\/ → (.+)$/.exec(line);
      return m ? `${m[1]}__deepEqual(${m[2]}, ${m[3]});` : line;
    })
    .join('\n');
}

/** The text of the file for a block: one header line, then the code, so that line k of the block is line k + 1 of the file. */
function fileFor(b: Block, from: string): string {
  const names = b.imports?.length ? ` import { ${b.imports.join(', ')} } from 'diceglot';` : '';
  const header = "import { deepStrictEqual as __deepEqual } from 'node:assert/strict';";
  return (header + names + '\n' + withAssertions(b.code)).replace(/from\s+'diceglot'/g, `from '${from}'`).replace(/from\s+"diceglot"/g, `from '${from}'`);
}

const scratch = mkdtempSync(join(tmpdir(), 'diceglot-docs-'));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
// It reads with the source of the package too, so there is one copy of it.
writeFileSync(join(scratch, 'my-notation.ts'), MY_NOTATION.replace(/from 'diceglot'/g, `from '${INDEX_URL}'`));

// The config of the other tests, which comes back after each block.
const before = getConfig();

codeBlocks.forEach((b, index) => {
  const name = `${b.file}:${b.line} runs`;
  if (b.noRun) return test(name, { skip: 'marked no-run' }, () => {});
  test(name, async () => {
    configure({}, { mode: 'replace' });
    const path = join(scratch, `block-${index}.ts`);
    writeFileSync(path, fileFor(b, INDEX_URL));
    try {
      await import(pathToFileURL(path).href);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      assert.fail(`${where(b)}: the block failed: ${text}`);
    } finally {
      configure(before, { mode: 'replace' });
    }
  });
});

test('no code block imports from anywhere but "diceglot" and the example notation', () => {
  const problems: string[] = [];
  for (const b of codeBlocks) {
    const specifiers = [...b.code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"]+)\1/g)].map((m) => m[2]);
    for (const s of specifiers) if (s !== 'diceglot' && s !== './my-notation.ts') problems.push(`${where(b)}: imports "${s}"; the documentation only shows the public API ("diceglot").`);
  }
  assert.equal(problems.join('\n'), '');
});

test('the code blocks pass the type checker', () => {
  const dir = join(ROOT, 'temp', 'docs-types');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'my-notation.ts'), MY_NOTATION);
  const origin = new Map<string, Block>();
  codeBlocks.forEach((b, index) => {
    if (b.lang !== 'ts') return;
    const file = `block-${index}.ts`;
    writeFileSync(join(dir, file), fileFor(b, 'diceglot'));
    origin.set(file, b);
  });
  // The project tsconfig has rootDir "src", ES2018 and no types, which do not suit blocks that use `console` or Node.
  // `moduleDetection: force` makes each block a module, so two blocks may both declare `const r`.
  const tsconfig = {
    extends: '../../tsconfig.json',
    compilerOptions: {
      rootDir: '../..',
      types: ['node'],
      lib: ['ES2022'],
      allowImportingTsExtensions: true,
      noEmit: true,
      moduleDetection: 'force',
      paths: { diceglot: ['../../src/index.ts'] },
    },
    include: ['./*.ts'],
  };
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));
  if (origin.size === 0) return;
  const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const run = spawnSync(process.execPath, [tsc, '-p', dir, '--pretty', 'false'], { cwd: ROOT, encoding: 'utf8' });
  const problems = (run.stdout + run.stderr)
    .split('\n')
    .filter((l) => /error TS\d+/.test(l))
    .map((l) => {
      const m = /^(?:.*[\\/])?(block-\d+\.ts)\((\d+),\d+\): (.*)$/.exec(l);
      const b = m && origin.get(m[1]);
      return m && b ? `${where(b, Number(m[2]) - 1)}: ${m[3]}` : l;
    });
  assert.equal(problems.join('\n'), '');
  assert.equal(run.status, 0, run.stderr);
});

test('the examples of the API are found, and each one is of a name that the package exports', () => {
  assert.ok(examples.length >= 27, `${examples.length} examples`);
  for (const b of examples) assert.ok(b.code.trim() !== '' && b.imports?.length, where(b));
});

test('the tsconfig.json of the guide of notations builds the example notation', () => {
  const guide = parsed.find(({ file }) => file === 'docs/guides/writing-a-notation.md');
  const config = guide?.blocks.find(({ lang, code }) => lang === 'json' && code.includes('compilerOptions'));
  assert.ok(config);
  const dir = join(ROOT, 'temp', 'docs-package');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }');
  writeFileSync(join(dir, 'tsconfig.json'), config.code);
  writeFileSync(join(dir, 'src', 'my-notation.ts'), MY_NOTATION);
  writeFileSync(join(dir, 'src', 'index.ts'), "export { myNotation } from './my-notation.ts';\n");
  const run = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', dir, '--pretty', 'false'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.stdout + run.stderr, '');
  assert.match(readFileSync(join(dir, 'dist', 'index.js'), 'utf8'), /\.\/my-notation\.js/);
});

/** The relative links of a file: `[text](target)` and `[id]: target`, outside code blocks and inline code. */
function linksOf(prose: { line: number; text: string }[]): { line: number; target: string }[] {
  const found: { line: number; target: string }[] = [];
  for (const { line, text } of prose) {
    const clean = text.replace(/`[^`]*`/g, '');
    for (const m of clean.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.push({ line, target: m[1] });
    const ref = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+.*)?$/.exec(clean);
    if (ref) found.push({ line, target: ref[1] });
  }
  return found;
}

test('a relative link points to a file of docs/ that exists; anything else uses an absolute URL', () => {
  const problems: string[] = [];
  for (const { file, prose } of parsed) {
    for (const { line, target } of linksOf(prose)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('//')) continue;
      const path = target.split('#')[0].split('?')[0];
      const full = resolve(ROOT, dirname(file), decodeURIComponent(path));
      const inRepo = relative(ROOT, full).split('\\').join('/');
      if (!inRepo.startsWith('docs/') || inRepo.startsWith('..')) {
        problems.push(`${file}:${line}: the link "${target}" leaves docs/; use https://github.com/paulosincos/diceglot/blob/main/... for a file that is not in docs/.`);
      } else if (!existsSync(full)) {
        problems.push(`${file}:${line}: the link "${target}" points to ${inRepo}, which does not exist.`);
      }
    }
  }
  assert.equal(problems.join('\n'), '');
});

/** The id GitHub gives to a heading: lower case, no punctuation, a hyphen for each space. */
function slug(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/**
 * The ids of the headings of a file (the same heading twice gets `-1`, `-2`...). A heading with inline code is left
 * out: GitHub and TypeDoc make different ids for it, and the TypeDoc build fails on an id it does not have.
 */
function headingIds(prose: { line: number; text: string }[]): Set<string> {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  for (const { text } of prose) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(text);
    if (!m || m[1].includes('`')) continue;
    const base = slug(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    ids.add(n === 0 ? base : `${base}-${n}`);
  }
  return ids;
}

test('a link to a section of a file of docs/ points to a heading that exists', () => {
  const byFile = new Map(parsed.map((p) => [p.file, headingIds(p.prose)]));
  const problems: string[] = [];
  for (const { file, prose } of parsed) {
    for (const { line, target } of linksOf(prose)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || !target.includes('#')) continue;
      const [path, fragment] = target.split('#');
      const other = path === '' ? file : relative(ROOT, resolve(ROOT, dirname(file), decodeURIComponent(path))).split('\\').join('/');
      const ids = byFile.get(other);
      if (!ids) continue; // a missing file is reported by the test of links
      if (!ids.has(decodeURIComponent(fragment))) problems.push(`${file}:${line}: the link "${target}" points to a heading that ${other} does not have (a heading with code in it cannot be a target).`);
    }
  }
  assert.equal(problems.join('\n'), '');
});

test('the transform turns a line with an arrow into an assertion and keeps the line count', () => {
  const code = "const a = 1;\nroll('1d6').total; // → 4\n  check('1+'); // → { ok: false }";
  const out = withAssertions(code).split('\n');
  assert.equal(out.length, 3);
  assert.equal(out[0], 'const a = 1;');
  assert.equal(out[1], "__deepEqual(roll('1d6').total, 4);");
  assert.equal(out[2], "  __deepEqual(check('1+'), { ok: false });");
  assert.equal(withAssertions("if (!r.ok) r.error.code; // → 'empty'"), "if (!r.ok) __deepEqual(r.error.code, 'empty');");
});

test('no example looks up a name or a table in a plain object, where constructor is a name too', () => {
  const lookup = /\w+\[(?:name|target)\]/;
  const found = parsed.flatMap(({ blocks }) => blocks.filter(({ code }) => lookup.test(code)).map(({ file, line }) => `${file}:${line}`));
  assert.deepEqual(found, []);
});
