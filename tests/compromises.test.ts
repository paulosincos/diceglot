/**
 * The register of compromises (`docs/compromises.md`, decision D91): each entry has all its fields, and names only
 * safeguards and decisions that exist.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file: string): string => readFileSync(new URL(`../docs/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FIELDS = ['We wanted', 'What stopped it', 'What we did', 'To change it', 'Status'];

/** What is wrong in a register, as texts. */
function problemsIn(text: string, safeguards: string, decisions: string): string[] {
  const problems: string[] = [];
  const entries = text.split(/^### /m).slice(1);
  entries.forEach((entry, i) => {
    const id = `C${i + 1}`;
    // No id is missing: a compromise that ends keeps its entry.
    if (!entry.startsWith(`${id}. `)) problems.push(`${id}: the entry in its place is "${entry.split('\n')[0]}"`);
    const fields = [...entry.matchAll(/^- \*\*([^*]+):\*\* (.*)$/gm)];
    if (fields.map(([, name]) => name).join() !== FIELDS.join()) problems.push(`${id}: the fields are ${fields.map(([, name]) => name).join(', ')}`);
    const status = fields.find(([, name]) => name === 'Status')?.[2] ?? '';
    if (!/^(open|settled in D\d+)$/.test(status)) problems.push(`${id}: the status "${status}"`);
    for (const [named] of entry.matchAll(/\bS\d+\b/g)) if (!safeguards.includes(`\n### ${named}. `)) problems.push(`${id}: there is no ${named}`);
    for (const [named] of entry.matchAll(/\bD\d+\b/g)) if (!decisions.includes(`\n| ${named} | `)) problems.push(`${id}: there is no ${named}`);
  });
  return entries.length === 0 ? ['no entries'] : problems;
}

const entry = (id: string, changes: Record<string, string> = {}): string => `### ${id}. A thing\n\n${FIELDS.map((name) => `- **${name}:** ${changes[name] ?? (name === 'Status' ? 'open' : 'a text, S1 and D1')}`).join('\n')}\n`;
const check = (text: string): string[] => problemsIn(text, '\n### S1. A rule\n', '\n| D1 | A choice |\n');

test('the register of compromises is sound', () => {
  assert.deepEqual(problemsIn(read('compromises.md'), read('safeguards.md'), read('decisions.md')), []);
});

test('the check of the register finds what is wrong', () => {
  assert.deepEqual(check(entry('C1') + entry('C2', { Status: 'settled in D1' })), []);
  assert.deepEqual(check('# Compromises\n'), ['no entries']);
  assert.deepEqual(check(entry('C1') + entry('C3')), ['C2: the entry in its place is "C3. A thing"']);
  assert.deepEqual(check(entry('C1', { 'We wanted': 'S2 and D2' })), ['C1: there is no S2', 'C1: there is no D2']);
  assert.deepEqual(check(entry('C1', { Status: 'done' })), ['C1: the status "done"']);
  assert.deepEqual(check('### C1. A thing\n\n- **Status:** open\n'), ['C1: the fields are Status']);
});
