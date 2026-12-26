// Builds the API reference site with TypeDoc, into the folder in argv[2] (default `temp/api`).
// Safeguard S44 (docs/safeguards.md): `typedoc.json` has `treatWarningsAsErrors`, so any
// TypeDoc warning makes this script fail, and so the CI.
import { Application } from 'typedoc';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? 'temp/api');

// TypeDoc reads `typedoc.json` from the current folder.
process.chdir(root);
const app = await Application.bootstrapWithPlugins({});
const project = await app.convert();
// `validate` is what finds the links that do not resolve and the types that are not exported.
if (project) app.validate(project);
if (!project || app.logger.hasErrors() || app.logger.hasWarnings()) {
  console.error('TypeDoc found problems; see above.');
  process.exit(1);
}
await app.generateDocs(project, out);
if (app.logger.hasErrors() || app.logger.hasWarnings()) {
  console.error('TypeDoc found problems while writing the site; see above.');
  process.exit(1);
}
console.log(`API reference written to ${out}`);
