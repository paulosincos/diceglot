// Every error has a code, so a program can translate it (Safeguard S70, docs/safeguards.md).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { message } from '../src/index.ts';
import type { DiceMessage } from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');

test('Safeguard S70: no error of the package is only a text', () => {
  const texts = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) => [...read(join('src', file)).matchAll(/(?:\btextMessage|\bnew DiceError|\.fail)\(\s*['"`]/g)].map(() => file.replaceAll('\\', '/')));
  // This one never leaves the engine: `rollAsync` waits for what is missing, and rolls again.
  assert.deepEqual(texts, ['evaluator/host.ts']);
});

test('Safeguard S70: every code is in the guide of the errors, with its values and its text', () => {
  const source = read('src/messages.ts');
  const list = /interface MessageVars \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  const codes = [...list.matchAll(/^ {2}(\w+): (.*);$/gm)].map(([, code, vars]) => ({ code, names: [...vars.matchAll(/(\w+): /g)].map(([, name]) => name) }));
  assert.ok(codes.length > 70, String(codes.length));
  const guide = read('docs/guides/errors.md');
  const rows = new Map([...guide.matchAll(/^\| `(\w+)` \|(.*?)\| (.*) \|$/gm)].map(([, code, vars, text]) => [code, { vars, text }]));
  for (const { code, names } of codes) {
    const row = rows.get(code);
    assert.ok(row, `${code} is not in docs/guides/errors.md`);
    assert.deepEqual([...row.vars.matchAll(/`(\w+)`/g)].map(([, name]) => name), names, code);
    // The ones that hold another message, or a text, are explained in words.
    if (names.includes('message') || code === 'text') continue;
    const make = message as (code: string, vars?: object) => DiceMessage;
    const text = make(code, Object.fromEntries(names.map((name) => [name, `<${name}>`]))).text;
    assert.ok(row.text.replaceAll('`', '').replaceAll('\\|', '|').startsWith(text), `${code}: ${row.text}`);
  }
});

test('an error gives its values in its text, so an English word is never one of them', () => {
  assert.equal(message('diceAtLeast', { name: 'aro', pos: 3, min: 2, example: '4d6aro' }).text, '"aro" at position 3 is for 2 dice or more, such as 4d6aro.');
  assert.equal(message('twoResults', { name: '>>', example: '(4d6>>5) + 2' }).text, '">>" next to another operator can have two results. Use parentheses to say what goes first, as in (4d6>>5) + 2.');
  assert.equal(message('timesRange', { sign: '#', max: 100, value: 101 }).text, 'The number before "#" goes from 1 to 100; it is 101.');
});
