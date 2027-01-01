/** `scripts/pages-tag.mjs`: which tag the root of the GitHub Pages site shows. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
// @ts-expect-error The script is JavaScript without types.
import { compareTags, parseTag, pickTag } from '../scripts/pages-tag.mjs';

const pick = (tags: string[], without: string[] = ['v0.1.1']): string | null =>
  (pickTag as (tags: string[], has: (tag: string) => boolean) => string | null)(tags, (tag) => !without.includes(tag));

test('the newest pre-release with the playground when there is no stable one that has it', () => {
  assert.equal(pick(['v0.1.1', 'v1.0.0-beta.1', 'v1.0.0-beta.2']), 'v1.0.0-beta.2');
});

test('a stable tag beats the pre-releases of the same version', () => {
  assert.equal(pick(['v1.0.0-beta.2', 'v1.0.0']), 'v1.0.0');
});

test('a stable tag beats a newer pre-release', () => {
  assert.equal(pick(['v1.0.0', 'v1.1.0-beta.1']), 'v1.0.0');
});

test('the order of the list does not matter, and numbers are compared as numbers', () => {
  assert.equal(pick(['v1.0.0-beta.10', 'v1.0.0-beta.2', 'v1.0.0-beta.9']), 'v1.0.0-beta.10');
  assert.equal(pick(['v1.10.0', 'v1.2.0', 'v1.9.9']), 'v1.10.0');
  assert.equal(pick(['v1.0.0-rc.1', 'v1.0.0-beta.11', 'v1.0.0-alpha']), 'v1.0.0-rc.1');
  assert.equal(pick(['v1.0.0-alpha', 'v1.0.0-alpha.1']), 'v1.0.0-alpha.1');
});

test('a stable tag without the playground is skipped, and no tag at all gives null', () => {
  assert.equal(pick(['v0.1.1', 'v1.0.0-beta.1']), 'v1.0.0-beta.1');
  assert.equal(pick(['v1.0.0', 'v1.0.0-beta.2'], ['v1.0.0']), 'v1.0.0-beta.2');
  assert.equal(pick(['v0.1.0', 'v0.1.1'], ['v0.1.0', 'v0.1.1']), null);
  assert.equal(pick([]), null);
});

test('a tag that is not a version is ignored', () => {
  assert.equal(parseTag('latest'), null);
  assert.equal(parseTag('v1.0'), null);
  assert.equal(pick(['latest', 'v1.0.0-beta.1', 'nightly']), 'v1.0.0-beta.1');
  assert.ok((compareTags as (a: unknown, b: unknown) => number)(parseTag('v1.0.0-beta.1'), parseTag('v1.0.0')) < 0);
});

test('the script prints a tag of this repository, or nothing, and exits with 0', () => {
  const out = execFileSync(process.execPath, ['scripts/pages-tag.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.match(out, /^(v\d+\.\d+\.\d+(-[\w.-]+)?\n)?$/);
});

// GitHub Pages takes one deploy of each commit, and a release has the same commit as the merge of its version.
test('the site is not built for the merge of a version, so the release can change the root', () => {
  const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const [, build] = /^ {2}build:\n {4}if: "(.*)"$/m.exec(read('.github/workflows/pages.yml')) ?? [];
  assert.equal(build, "github.event_name != 'push' || !startsWith(github.event.head_commit.message, 'chore: release ')");
  // The title that the steps of a release ask for is the one that the workflow looks for.
  assert.match(read('CONTRIBUTING.md'), /Open a pull request `chore: release <version>`/);
});

// GitHub ignores a workflow that is not valid YAML, and the CI of the pull request stays green. The project has no
// YAML library, so this looks for the usual mistake: a text with no quotes and with ": " in it.
test('no value of a workflow needs quotes that it does not have', () => {
  const folder = new URL('../.github/workflows/', import.meta.url);
  const wrongIn = (text: string): string[] => {
    const wrong: string[] = [];
    let block = -1; // The indentation of the key of a block of text (`run: |`), whose lines are not YAML.
    for (const line of text.split(/\r?\n/)) {
      const indent = line.search(/\S/);
      if (indent < 0 || (block >= 0 && indent > block)) continue;
      block = -1;
      const [, key, value] = /^(\s*(?:- )?)[\w-]+:\s+(.*)$/.exec(line) ?? [];
      if (value === undefined) continue;
      if (/^[|>]/.test(value)) block = key.length;
      else if (!/^["'{[#]/.test(value) && /: |:$/.test(value)) wrong.push(line.trim());
    }
    return wrong;
  };
  const files = readdirSync(folder).filter((file) => /\.ya?ml$/.test(file));
  assert.ok(files.includes('pages.yml'));
  for (const file of files) assert.deepEqual(wrongIn(readFileSync(new URL(file, folder), 'utf8')), [], file);
  // The check can fail, and does not look inside a block of text.
  assert.deepEqual(wrongIn("  build:\n    if: !startsWith(x, 'chore: release ')\n"), ["if: !startsWith(x, 'chore: release ')"]);
  assert.deepEqual(wrongIn('  - run: |\n      echo "a: b"\n      x: y: z\n    name: ok\n'), []);
});
