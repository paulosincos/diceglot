/**
 * Safeguard S60 (docs/safeguards.md): the playground never treats text of the screen or of the link as
 * HTML or as code. Its output is made with `textContent` and `createElement`; there is no `eval`, no
 * `new Function`, and nothing to register a function or a modifier from the screen.
 *
 * The test reads every file of `playground/src/` and fails when it finds one of the ways to turn text
 * into HTML or code. The comment of the safeguard in the code does not write these names, because the
 * test looks for them in the whole file.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const FORBIDDEN = [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\s*\.\s*write(ln)?\b/, /\beval\s*\(/, /\bnew\s+Function\b/, /\bsrcdoc\b/, /\bsetTimeout\s*\(\s*['"`]/, /\bimportScripts\b/];

/** What a file does that S60 forbids, as a list of the patterns found. */
function problems(source: string): string[] {
  return FORBIDDEN.filter((pattern) => pattern.test(source)).map(String);
}

const folder = new URL('../playground/src/', import.meta.url);
const files = (readdirSync(folder, { recursive: true }) as string[]).filter((name) => name.endsWith('.ts'));

test('Safeguard S60: no file of playground/src/ turns text into HTML or code', () => {
  assert.ok(files.length >= 6, 'the playground has its source files');
  for (const file of files) {
    assert.deepEqual(problems(readFileSync(new URL(file, folder), 'utf8')), [], file);
  }
});

test('Safeguard S60: the check can fail', () => {
  assert.ok(problems('el.innerHTML = text;').length > 0);
  assert.ok(problems('x.outerHTML = y').length > 0);
  assert.ok(problems("node.insertAdjacentHTML('beforeend', t)").length > 0);
  assert.ok(problems('document.write(t)').length > 0);
  assert.ok(problems('eval(code)').length > 0);
  assert.ok(problems('new Function("a", t)').length > 0);
  assert.deepEqual(problems('node.textContent = text; document.createElement("p");'), []);
});
