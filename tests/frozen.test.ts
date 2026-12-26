/**
 * The parity references, which never change without a decision of their own: the recorded rolls and the tests that read them.
 * `tests/frozen.json` lists the SHA-256 of each one. Safeguard S11 (docs/safeguards.md).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url);
const read = (path: string): Buffer => readFileSync(new URL(path, ROOT));
const frozen = JSON.parse(read('tests/frozen.json').toString('utf8')) as Record<string, string>;

test('every frozen file is where frozen.json says and has the same bytes', () => {
  for (const [path, hash] of Object.entries(frozen)) {
    assert.equal(
      createHash('sha256').update(read(path)).digest('hex'),
      hash,
      `${path} changed. It is a parity reference: change it only with a parity fix, explain it in the pull request and the changelog, and update tests/frozen.json in the same commit.`,
    );
  }
});

test('every fixture and every parity test is frozen', () => {
  const fixtures = readdirSync(new URL('tests/fixtures/', ROOT), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => `tests/fixtures/${file.replaceAll('\\', '/')}`);
  const tests = readdirSync(new URL('tests/', ROOT)).filter((file) => /^(parity-.*|frozen)\.test\.ts$/.test(file)).map((file) => `tests/${file}`);
  assert.deepEqual([fixtures.length, tests.length], [5, 5]);
  assert.deepEqual([...fixtures, ...tests].sort(), Object.keys(frozen).sort());
});
