// A small static server to look at the playground on your machine.
//
//   node playground/serve.mjs [folder] [port]
//
// It serves `site/next` (build it first with `npm run playground:build -- site/next`) on port 8080.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const folder = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'site', 'next'));
const port = Number(process.argv[3] ?? process.env.PORT ?? 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

const server = createServer((request, response) => {
  void (async () => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    let file = normalize(join(folder, path.endsWith('/') ? `${path}index.html` : path));
    // Never serve a file outside the folder.
    if (file !== folder && !file.startsWith(folder + sep)) file = join(folder, 'no-such-file');
    try {
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
    }
  })();
});
server.listen(port, () => console.log(`Serving ${folder} at http://localhost:${port}/`));
