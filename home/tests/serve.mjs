// The repository as GitHub Pages will serve it: under /Scott-Summers/, with 404.html for anything missing.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PREFIX } from "../build.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
export const SILENT = Symbol("silent");
/** rules: { "home/cases.json": 404 | "a body" | SILENT, one request without an answer } stands in for a file. log: every path asked for. */
export async function serve(rules = {}, log = []) {
  const server = http.createServer(async (req, res) => {
    const url = decodeURIComponent(new URL(req.url, "http://x").pathname), file = url.startsWith(PREFIX) ? url.slice(PREFIX.length) || "index.html" : null;
    log.push(url);
    if (rules[file] === SILENT) { delete rules[file]; return; }
    try {
      if (file === null || file.includes("..") || rules[file] === 404) throw new Error("missing");
      const name = file.endsWith("/") ? `${file}index.html` : file, body = rules[file] ?? await readFile(path.join(ROOT, name));
      res.writeHead(200, { "content-type": TYPES[path.extname(name)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404, { "content-type": TYPES[".html"] }).end(await readFile(path.join(ROOT, "404.html"))); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}${PREFIX}`, rules, log, close: () => { server.close(); server.closeAllConnections(); } };
}
/** Playwright is not a dependency of the project: PLAYWRIGHT names a copy that is somewhere else. */
export async function browsers() {
  const { createRequire } = await import("node:module");
  try { return createRequire(import.meta.url)(process.env.PLAYWRIGHT || "playwright"); } catch { console.error("Playwright is not installed: npm install --no-save playwright && npx playwright install, or PLAYWRIGHT=/path/to/node_modules/playwright"); process.exit(1); }
}
