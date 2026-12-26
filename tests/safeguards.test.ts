/**
 * Checks `docs/safeguards.md`, the registry of the safeguards (decision D50),
 * against the code, the tests and the catalog of ids below (`CATALOG`).
 *
 * Safeguard S56 (docs/safeguards.md): the rules below only change by a decision
 * of their own. Never loosen one to make a change pass.
 *
 * What it checks:
 * - every entry has the nine fields, the ids are `S<n>`, in order and without repeats;
 * - every id of the catalog, from S1 up to `CATALOG`, has an entry, so an entry
 *   is never deleted (D54, D58); every id of the registry is in the catalog;
 * - `Status` is `active` or `removed in <version>: <reason>`; a removed entry stays;
 * - each path of `Where` exists, and each file of it in `src/`, `playground/`,
 *   `examples/`, `scripts/` or `.github/` has a `Safeguard S<n>` comment (a folder: one file inside);
 * - each `Guarded by` names a file that exists and has the text it quotes;
 * - each `Safeguard S<n>` comment in those folders names an entry that is not removed.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

/** What the checker reads of the repository, so a test can give it a small made-up one. */
interface Files {
  exists(path: string): boolean;
  read(path: string): string;
  /** Every file under a folder, recursively, as paths from the root; none when the folder is missing. */
  walk(dir: string): string[];
}

const FIELDS = ['Kind', 'Rule', 'Why', 'Evidence', 'Where', 'Guarded by', 'Changing it', 'Decisions', 'Status'];
/** The folders where the comments live. */
const CODE_DIRS = ['src/', 'playground/', 'examples/', 'scripts/', '.github/'];

interface Entry {
  id: number;
  fields: Map<string, string>;
}

function readEntries(registry: string, problems: string[]): Entry[] {
  const entries: Entry[] = [];
  for (const block of registry.split(/^(?=### S\d+\. )/m).slice(1)) {
    const id = Number(/^### S(\d+)\. /.exec(block)?.[1]);
    const fields = new Map<string, string>();
    for (const line of block.split('\n')) {
      const m = /^- \*\*([^:*]+):\*\* (.*)$/.exec(line);
      if (m) fields.set(m[1], m[2].trim());
    }
    for (const name of FIELDS) if (!fields.get(name)) problems.push(`S${id} has no field "${name}".`);
    entries.push({ id, fields });
  }
  return entries;
}

/**
 * The catalog: the registry has an entry for every id from S1 up to this one,
 * and none above it. A new safeguard raises it in the same pull request; it
 * never goes down, because a removed safeguard keeps its entry (decision D58).
 */
const CATALOG = 69;

/** Every problem of a registry. Empty means the registry is sound. */
function checkRegistry(registry: string, catalog: number, files: Files): string[] {
  const problems: string[] = [];
  const entries = readEntries(registry, problems);
  const ids = new Set<number>();
  let last = 0;
  for (const { id } of entries) {
    if (ids.has(id)) problems.push(`S${id} is written twice.`);
    else if (id < last) problems.push(`S${id} is out of order: ids go up.`);
    ids.add(id);
    last = Math.max(last, id);
    if (!(id >= 1 && id <= catalog)) problems.push(`S${id} is not in the catalog: raise CATALOG in tests/safeguards.test.ts.`);
  }
  for (let n = 1; n <= catalog; n++) {
    if (!ids.has(n)) problems.push(`S${n} is missing: its entry may not be deleted.`);
  }

  const active = new Set<number>();
  for (const { id, fields } of entries) {
    const status = fields.get('Status') ?? '';
    if (status === 'active') active.add(id);
    else if (!/^removed in \S+: \S/.test(status)) problems.push(`S${id} has the status "${status}", not "active" or "removed in <version>: <reason>".`);
  }

  const commentOf = (path: string, id: number): boolean => new RegExp(`Safeguard S${id}\\b`).test(files.read(path));
  for (const { id, fields } of entries) {
    if (!active.has(id)) continue;
    const paths = [...(fields.get('Where') ?? '').matchAll(/`([^`]+)`/g)]
      .map((m) => m[1])
      .filter((t) => t.includes('/') || /\.(ts|mjs|js|json|md|html|yml|css)$/.test(t));
    for (const path of paths) {
      const inside = files.walk(path);
      if (!files.exists(path) && inside.length === 0) {
        problems.push(`S${id}: ${path} does not exist.`);
        continue;
      }
      if (!CODE_DIRS.some((dir) => path.startsWith(dir))) continue;
      if (inside.length > 0) {
        if (!inside.some((file) => commentOf(file, id))) problems.push(`S${id}: no file in ${path} has a "Safeguard S${id}" comment.`);
      } else if (!commentOf(path, id)) {
        problems.push(`S${id}: ${path} has no "Safeguard S${id}" comment.`);
      }
    }
    for (const part of (fields.get('Guarded by') ?? '').split(/;\s+(?=`)/)) {
      const m = /^`([^`]+)`\s+"([\s\S]*)"\.?$/.exec(part.trim());
      if (!m) problems.push(`S${id}: "Guarded by" has a part that is not \`path\` "text": ${part}`);
      else if (!files.exists(m[1])) problems.push(`S${id}: ${m[1]} (Guarded by) does not exist.`);
      else if (!files.read(m[1]).includes(m[2])) problems.push(`S${id}: ${m[1]} does not have the text "${m[2]}".`);
    }
  }

  for (const dir of CODE_DIRS) {
    for (const file of files.walk(dir)) {
      for (const m of files.read(file).matchAll(/Safeguard S(\d+)\b/g)) {
        if (!active.has(Number(m[1]))) problems.push(`${file} cites S${m[1]}, which has no active entry.`);
      }
    }
  }
  return problems;
}

const ROOT = new URL('../', import.meta.url);
const real: Files = {
  exists: (path) => existsSync(new URL(path, ROOT)),
  read: (path) => readFileSync(new URL(path, ROOT), 'utf8'),
  walk(dir) {
    const base = new URL(dir.replace(/\/?$/, '/'), ROOT);
    if (!existsSync(base) || !statSync(base).isDirectory()) return [];
    return (readdirSync(base, { recursive: true }) as string[])
      .map((f) => dir.replace(/\/?$/, '/') + f)
      .filter((f) => statSync(new URL(f, ROOT)).isFile());
  },
};

test('the registry of safeguards is sound', () => {
  const problems = checkRegistry(real.read('docs/safeguards.md'), CATALOG, real);
  assert.equal(problems.join('\n'), '');
});

test('the registry starts with the rules and has no code blocks or Markdown links in Where and Guarded by', () => {
  const text = real.read('docs/safeguards.md');
  assert.match(text, /^1\. Every safeguard has an entry here/m);
  assert.match(text, /^3\. Ids are never reused/m);
  assert.doesNotMatch(text, /```ts/);
  assert.doesNotMatch(text, /^- \*\*(Where|Guarded by):\*\*.*\]\(/m);
});

// A small made-up repository to break one rule at a time; its catalog goes up to S2.
const entry = (id: number, extra: Partial<Record<string, string>> = {}): string => {
  const f: Record<string, string> = {
    Kind: 'stability',
    Rule: 'r',
    Why: 'w',
    Evidence: 'e',
    Where: '`src/a.ts`',
    'Guarded by': '`tests/a.test.ts` "a test"',
    'Changing it': 'c',
    Decisions: 'd',
    Status: 'active',
    ...extra,
  };
  return `### S${id}. Title\n\n${FIELDS.map((k) => `- **${k}:** ${f[k]}`).join('\n')}\n\n`;
};
const world = (tree: Record<string, string>): Files => ({
  exists: (path) => path in tree,
  read: (path) => tree[path],
  walk: (dir) => Object.keys(tree).filter((p) => p.startsWith(dir.replace(/\/?$/, '/'))),
});
const TREE = { 'src/a.ts': '// Safeguard S1 (docs/safeguards.md): a.\n// Safeguard S2 (docs/safeguards.md): b.\n', 'tests/a.test.ts': "test('a test', () => {});" };
const GOOD = entry(1) + entry(2);

test('a broken registry fails each of the rules', () => {
  const run = (registry: string, tree: Record<string, string> = TREE, catalog = 2): string => checkRegistry(`# Safeguards\n\n${registry}`, catalog, world(tree)).join('\n');
  // The made-up repository is sound.
  assert.equal(run(GOOD), '');
  // A field is missing.
  assert.match(run(entry(1) + entry(2).replace(/- \*\*Why:\*\* w\n/, '')), /S2 has no field "Why"/);
  // An id is written twice.
  assert.match(run(entry(1) + entry(1)), /S1 is written twice/);
  // An id goes down.
  assert.match(run(entry(2) + entry(1)), /S1 is out of order/);
  // A hole: S3 and S4 are gone from a catalog that goes up to S5.
  const hole = run(GOOD + entry(5), TREE, 5);
  assert.match(hole, /S3 is missing: its entry may not be deleted/);
  assert.match(hole, /S4 is missing: its entry may not be deleted/);
  // The last entry is deleted: the catalog still has S2.
  assert.match(run(entry(1)), /S2 is missing: its entry may not be deleted/);
  // An id of the registry that the catalog does not have.
  assert.match(run(GOOD + entry(9)), /S9 is not in the catalog/);
  // A file of Where has no comment, while another one does.
  assert.match(run(entry(1, { Where: '`src/a.ts`, `src/b.ts`' }) + entry(2), { ...TREE, 'src/b.ts': '// nothing here\n' }), /S1: src\/b.ts has no "Safeguard S1" comment/);
  // S1 is not found inside S12.
  assert.match(run(entry(1) + entry(2), { ...TREE, 'src/a.ts': '// Safeguard S12 (docs/safeguards.md)\n// Safeguard S2\n' }), /S1: src\/a.ts has no "Safeguard S1" comment/);
  // A Where path that does not exist.
  assert.match(run(entry(1, { Where: '`src/gone.ts`' }) + entry(2)), /S1: src\/gone.ts does not exist/);
  // A test of Guarded by that is gone, in text and in file.
  assert.match(run(entry(1, { 'Guarded by': '`tests/a.test.ts` "another test"' }) + entry(2)), /does not have the text "another test"/);
  assert.match(run(entry(1, { 'Guarded by': '`tests/gone.test.ts` "a test"' }) + entry(2)), /tests\/gone.test.ts \(Guarded by\) does not exist/);
  // A comment that cites an id that was removed, or that has no entry.
  assert.match(run(entry(1) + entry(2, { Status: 'removed in 2.0.0: it is gone' })), /src\/a.ts cites S2, which has no active entry/);
  assert.match(run(entry(1), { ...TREE, 'src/a.ts': TREE['src/a.ts'] + '// Safeguard S7\n' }), /cites S7/);
  // A bad status.
  assert.match(run(entry(1, { Status: 'gone' }) + entry(2)), /S1 has the status "gone"/);
  // A folder in Where needs one file with the comment, and the other files do not matter.
  assert.equal(run(entry(1, { Where: '`src/`' }) + entry(2), { ...TREE, 'src/b.ts': 'x' }), '');
});
