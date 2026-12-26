// The site as GitHub Pages will serve it, on this machine: `node tools/site/serve.mjs [port]`.
//
// Pages publishes the repository's root under /Scott-Summers/. A folder without its slash is redirected, a
// path that does not exist answers 404 with the repository's 404.html, whatever its depth, and with .nojekyll
// every file is served as it is. No headers can be set there, so none are set here beyond the content type
// (the pages carry their security policy in a meta element).
//
// `also` serves other folders beside it under their own prefix. The browser test uses that to stand the old
// address (/spendscape/) and the new one on ONE origin, which is what hiroyukisen.com is.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PREFIX = '/Scott-Summers/';
export const HOME = `https://hiroyukisen.com${PREFIX}`;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.csv': 'text/csv; charset=utf-8', '.gz': 'application/gzip',
};

/** `also`: { '/spendscape/': '/some/folder' }. Resolves with the listening server. */
export function serve({ port = 0, root = ROOT, also = {} } = {}) {
  const sites = { ...also, [PREFIX]: root };
  const server = http.createServer(async (req, res) => {
    const { pathname, search } = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/plain; charset=utf-8', extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };
    if (pathname === '/favicon.ico') return send(204, '');   // the host's, not this repository's
    const prefix = Object.keys(sites).find(p => pathname.startsWith(p) || `${pathname}/` === p);
    if (!prefix) return send(404, 'not part of this site');
    if (`${pathname}/` === prefix) return send(301, '', undefined, { location: prefix + search });
    const base = sites[prefix];
    const missing = async () => send(404, await readFile(path.join(base, '404.html')).catch(() => 'not found'), TYPES['.html']);
    let file;
    try { file = path.resolve(base, decodeURIComponent(pathname.slice(prefix.length)) || '.'); } catch { return missing(); }
    const inside = path.relative(base, file);
    if (inside.startsWith('..') || inside.split(path.sep).includes('.git')) return missing();
    const found = await stat(file).catch(() => null);
    if (found?.isDirectory()) {
      if (!pathname.endsWith('/')) return send(301, '', undefined, { location: `${pathname}/${search}` });
      file = path.join(file, 'index.html');
    } else if (!found || pathname.endsWith('/')) return missing();
    try { send(200, await readFile(file), TYPES[path.extname(file)] ?? 'application/octet-stream'); } catch { await missing(); }
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const server = await serve({ port: Number(process.argv[2] ?? 8000) });
  console.log(`http://localhost:${server.address().port}${PREFIX}`);
}
