/**
 * The notations of other packages that the playground offers, for its tests. The packages are installed as source, which
 * Node does not run from `node_modules`, so they are built here, with the `diceglot` of `src/`: one copy of the engine.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { Notation } from '../src/index.ts';

const ENGINE = new URL('../src/index.ts', import.meta.url).href;
const folder = mkdtempSync(join(tmpdir(), 'diceglot-external-'));

async function load(name: string): Promise<Record<string, unknown>> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(`../node_modules/${name}/src/index.ts`, import.meta.url))],
    bundle: true,
    write: false,
    format: 'esm',
    plugins: [{ name: 'engine', setup: (at) => at.onResolve({ filter: /^diceglot$/ }, () => ({ path: ENGINE, external: true })) }],
  });
  const file = join(folder, `${name}.mjs`);
  writeFileSync(file, outputFiles[0].text);
  return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
}

const [first, second, third, fourth, fifth] = await Promise.all(['roll20', 'narrative', 'fvtt', 'avrae', 'rollem'].map((name) => load(`diceglot-${name}`)));
rmSync(folder, { recursive: true, force: true });

export const roll20 = first.roll20 as Notation;
export const fvtt = third.fvtt as Notation;
export const avrae = fourth.avrae as Notation;
export const rollem = fifth.rollem as Notation;
export const narrative = second.narrative as Notation;
export const isNarrative = second.isNarrative as (formula: string) => boolean;
