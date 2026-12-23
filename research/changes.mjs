// List every displayed number that differs between two versions of the repo.
//
//   git worktree add /tmp/before origin/main
//   node research/changes.mjs /tmp/before .          # Markdown tables
//
// Each side uses its OWN code and data, so this shows what a reader of the site
// would see change, whatever the cause.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [before, after = "."] = process.argv.slice(2);
if (!before) {
  console.error("usage: node research/changes.mjs <old checkout> [new checkout]");
  process.exit(2);
}

async function load(dir) {
  const v = await import(pathToFileURL(resolve(dir, "src/valuation.js")));
  const { companies } = JSON.parse(readFileSync(resolve(dir, "data/comps.json"), "utf8"));
  const all = Object.values(companies), out = {};
  for (const c of all) {
    if (!c.market?.price) continue;
    const ff = v.footballField(c, all.filter((p) => p !== c && p.sector === c.sector));
    const pick = v.headlineMethod(ff, c.market.price, c.sector);
    out[c.code] = {
      name: c.name_en, ...c.multiples,
      ev: c.market.enterprise_value == null ? null : c.market.enterprise_value / 1e9,
      method: pick?.method ?? null, implied: pick?.mid ?? null,
      premium: pick ? v.premium(c.market.price, pick.mid) : null,
      bars: Object.fromEntries(ff.map((r) => [r.method, r.ok ? r.mid : null])),
    };
  }
  return out;
}

const NAMES = { ev_sales: "EV/Sales", ev_ebitda: "EV/EBITDA", pe: "P/E", pb: "P/B" };
const x = (v) => (v == null ? "n/m" : `${v.toFixed(1)}x`);
const bn = (v) => (v == null ? "n/m" : Math.round(v).toLocaleString("en-US"));
const yen = (v) => (v == null ? "none" : `¥${Math.round(v).toLocaleString("en-US")}`);
const pct = (v) => (v == null ? "none" : `${v > 0 ? "+" : ""}${(100 * v).toFixed(1)}%`);
const arrow = (a, b, f) => (f(a) === f(b) ? "" : `${f(a)} → ${f(b)}`);

const a = await load(before), b = await load(after);
const codes = Object.keys(a).filter((c) => b[c]);
let n = 0;
const row = (cells) => { if (cells.slice(1).some(Boolean)) { n++; console.log(`| ${cells.join(" | ")} |`); } };
const label = (c) => `${c} ${b[c].name}`;

console.log("| Company | EV, ¥bn | EV/Sales | EV/EBITDA | P/E | P/B |\n|---|---|---|---|---|---|");
codes.forEach((c) => row([label(c), arrow(a[c].ev, b[c].ev, bn), ...Object.keys(NAMES).map((m) => arrow(a[c][m], b[c][m], x))]));
console.log("\n| Company | Headline method | Implied at peer median | Price vs implied |\n|---|---|---|---|");
codes.forEach((c) => row([label(c), arrow(a[c].method, b[c].method, (m) => NAMES[m] ?? "none"),
  arrow(a[c].implied, b[c].implied, yen), arrow(a[c].premium, b[c].premium, pct)]));
console.log("\n| Company | Football field: EV/Sales | EV/EBITDA | P/E | P/B |\n|---|---|---|---|---|");
codes.forEach((c) => row([label(c), ...Object.keys(NAMES).map((m) => arrow(a[c].bars[m], b[c].bars[m], yen))]));
console.error(`${n} rows with changes, ${codes.length} companies compared`);
