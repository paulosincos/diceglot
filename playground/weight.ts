/**
 * What is in the JavaScript of the playground, from the metafile of esbuild. It is apart from `build.mjs`, so a test
 * can give it a build that repeats a file.
 */

/** What is read of the metafile. */
interface Metafile {
  readonly outputs: Readonly<Record<string, { readonly inputs: Readonly<Record<string, { readonly bytesInOutput: number }>> }>>;
}

export interface Weight {
  /** The bytes of each package, and of the page itself, from the biggest to the smallest. */
  readonly parts: readonly (readonly [name: string, bytes: number])[];
  /** The source files that are there more than once: in two files of the page, or from two folders. */
  readonly repeated: readonly string[];
}

const MODULES = 'node_modules/';

/** A source file as its package calls it, so a copy in another folder is the same file. `dist/` is the engine, here or in the folder of a release. */
function nameOf(file: string): string {
  const at = file.lastIndexOf(MODULES);
  if (at >= 0) return file.slice(at + MODULES.length);
  const engine = /(?:^|\/)(dist\/.*)$/.exec(file);
  return engine ? `diceglot/${engine[1]}` : file;
}

/** Safeguard S38 (docs/safeguards.md): the build of the playground fails when something is `repeated`. */
export function weigh({ outputs }: Metafile): Weight {
  const parts = new Map<string, number>();
  const places = new Map<string, string[]>();
  for (const { inputs } of Object.values(outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
      if (bytesInOutput === 0) continue;
      const name = nameOf(file);
      const part = name.startsWith('playground/') ? 'page' : name.slice(0, name.indexOf('/'));
      parts.set(part, (parts.get(part) ?? 0) + bytesInOutput);
      places.set(name, [...(places.get(name) ?? []), file]);
    }
  }
  return {
    parts: [...parts].sort(([, a], [, b]) => b - a),
    repeated: [...places.values()].filter((files) => files.length > 1).flatMap((files) => [...new Set(files)]),
  };
}
