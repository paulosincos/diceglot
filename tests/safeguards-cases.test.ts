/**
 * Tests for safeguards that no other test protects: the shape of the package
 * (S46), its dependencies (S58) and the permissions of the workflows (S61).
 *
 * Safeguard S46, S58 and S61 are in `docs/safeguards.md`. Do not change what
 * these tests expect to make a change pass: a change of one of them is a
 * decision of its own.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const pkg = JSON.parse(read('package.json')) as Record<string, unknown>;

test('the package is ESM only with one entry and one type file', () => {
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.main, './dist/index.js');
  assert.equal(pkg.types, './dist/index.d.ts');
  assert.deepEqual(pkg.files, ['dist', 'docs', 'examples/my-notation/my-notation.ts']);
  const exportsMap = pkg.exports as Record<string, unknown>;
  assert.deepEqual(Object.keys(exportsMap), ['.', './package.json']);
  assert.deepEqual(exportsMap['.'], { types: './dist/index.d.ts', default: './dist/index.js' });
  assert.equal(exportsMap['./package.json'], './package.json');
  // What `docs/getting-started.md` promises. The tests need a newer one, which is in `.nvmrc`.
  assert.deepEqual(pkg.engines, { node: '>=22' });
  assert.match(read('docs/getting-started.md'), /You need Node 22 or later/);
});

/** The dev dependencies that a decision allowed. A decision that brings another one adds its name here (S58). */
const DEV_DEPENDENCIES = [
  '@arethetypeswrong/cli',
  '@eslint/js',
  '@microsoft/api-extractor',
  '@types/node',
  'diceglot',
  'diceglot-avrae',
  'diceglot-fvtt',
  'diceglot-narrative',
  'diceglot-roll20',
  'diceglot-rollem',
  'esbuild',
  'eslint',
  'eslint-plugin-tsdoc',
  'publint',
  'typedoc',
  'typescript',
  'typescript-eslint',
];

test('the package has no runtime dependencies, no side effects and only the listed dev dependencies', () => {
  for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    assert.deepEqual(Object.keys((pkg[key] as object | undefined) ?? {}), [], `${key} has to stay empty`);
  }
  assert.equal(pkg.sideEffects, false);
  const names = Object.keys(pkg.devDependencies as object);
  const unknown = names.filter((name) => !DEV_DEPENDENCIES.includes(name));
  assert.equal(unknown.join(', '), '', 'These dev dependencies are not in the closed list of S58: only a decision that names it may add one.');
  assert.deepEqual([...names].sort(), [...DEV_DEPENDENCIES].sort());
  // The notations of the playground use this engine, also when its version is a pre-release, which no `^2.5.0` takes (D113).
  assert.equal((pkg.devDependencies as Record<string, string>).diceglot, 'file:.');
  assert.equal((pkg.overrides as Record<string, unknown>).diceglot, '$diceglot');
});

/** The only job with permissions of its own (D111): it publishes what another one tested and packed. */
const PUBLISHES = `
    permissions:
      contents: read
      # Trusted publishing signs in with it.
      id-token: write
    steps:
      - uses: actions/setup-node@v6
`;

/** What a workflow asks for, read as text (the project has no YAML library). Gives the problems it finds. */
function permissionProblems(text: string, allowed: Record<string, string>): string[] {
  const problems: string[] = [];
  const job = text.indexOf('\n  publish:\n');
  const workflow = job < 0 ? text : text.slice(0, job) + text.slice(job).replace(PUBLISHES, '\n');
  const lines = workflow.split('\n');
  const at = lines.map((l, i) => (/^\s*permissions:/.test(l) ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) problems.push(`there must be one "permissions:" line, at the top level; there are ${at.length}`);
  for (const i of at) {
    if (lines[i] !== 'permissions:') problems.push(`"${lines[i]}" is not a "permissions:" at the top level, with a block below it`);
  }
  if (at.length === 1 && lines[at[0]] === 'permissions:') {
    const given: Record<string, string> = {};
    for (let i = at[0] + 1; i < lines.length && /^( {2}\S|\s*#|\s*$)/.test(lines[i]); i++) {
      const m = /^ {2}([\w-]+):\s*(\S+)\s*$/.exec(lines[i]);
      if (m) given[m[1]] = m[2];
    }
    assert.deepEqual(given, allowed, 'the permissions are not exactly the ones of the rule');
  }
  const on = /^on:\n([\s\S]*?)(?=^\S)/m.exec(workflow)?.[1] ?? '';
  if (/pull_request_target/.test(on)) problems.push('the workflow uses pull_request_target');
  return problems;
}

test('the workflows ask for the least permissions', () => {
  const rules: Record<string, Record<string, string>> = {
    'ci.yml': { contents: 'read' },
    'publish.yml': { contents: 'read' },
    'pages.yml': { contents: 'read', pages: 'write', 'id-token': 'write' },
  };
  for (const [file, allowed] of Object.entries(rules)) {
    assert.deepEqual(permissionProblems(read(`.github/workflows/${file}`), allowed), [], file);
  }
  // No other workflow may appear without a rule here.
  const files = readdirSync(new URL('.github/workflows/', ROOT)).filter((f) => /\.ya?ml$/.test(f));
  assert.deepEqual(files.sort(), Object.keys(rules).sort(), 'A workflow has no rule in this test.');

  // The job that can publish runs no code of a package: only actions of GitHub, and `npm publish` with no scripts.
  const [, job] = read('.github/workflows/publish.yml').split('\n  publish:\n');
  assert.ok(job.includes(PUBLISHES));
  assert.deepEqual([...job.matchAll(/^ +- run: (.*)$/gm)].map(([, command]) => command), ['npm publish ./*.tgz --ignore-scripts --tag "${{ needs.plan.outputs.channel }}"']);
  assert.deepEqual([...job.matchAll(/uses: (\S+)@/g)].map(([, action]) => action), ['actions/setup-node', 'actions/download-artifact']);

  // The check can fail: a permission inside a job, the one-line form and pull_request_target.
  const base = 'name: x\non:\n  push:\n    branches: [main]\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: x\n';
  assert.deepEqual(permissionProblems(base, { contents: 'read' }), []);
  assert.ok(permissionProblems(base + '    permissions:\n      contents: write\n', { contents: 'read' }).length > 0);
  // Only the job `publish` may have the ones of `PUBLISHES`, and nothing more.
  assert.ok(permissionProblems(base + PUBLISHES.slice(1), { contents: 'read' }).length > 0);
  assert.deepEqual(permissionProblems(base + '  publish:\n    runs-on: x' + PUBLISHES, { contents: 'read' }), []);
  assert.ok(permissionProblems(base + '  publish:\n    runs-on: x' + PUBLISHES.replace('contents: read', 'contents: write'), { contents: 'read' }).length > 0);
  assert.ok(permissionProblems(base.replace('permissions:\n  contents: read', 'permissions: write-all'), { contents: 'read' }).length > 0);
  assert.ok(permissionProblems(base.replace('push:', 'pull_request_target:'), { contents: 'read' }).length > 0);
  assert.throws(() => permissionProblems(base.replace('contents: read', 'contents: write'), { contents: 'read' }));
});
