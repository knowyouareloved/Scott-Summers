// "Inside the forecaster": the page's arithmetic against the Python model's own answers (written by home/tools/machine.py),
// and the page as a file. Tolerances are stated where they are used.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { columns, student, stranger, forecast, twenty, at, plainSum, ownShare, interp, FINE } from "../machine/model.js";
import { readSlice, move, luck, rhoOf } from "../machine/nuts.js";
import { readBorrow, moved, beliefs, quantile, wOf } from "../machine/borrow.js";
import { hill, map, fan, zoom, GRID } from "../machine/draw.js";
import { WORDS } from "../machine/words.js";
import { TEXT } from "../machine/text.mjs";
import { SHOCK, FIRST, facts, CORNERS } from "../machine/page.mjs";

const home = (p) => new URL(`../${p}`, import.meta.url), read = (p) => readFileSync(home(p)), text = (p) => read(p).toString("utf8"), json = (p) => JSON.parse(text(p));
const draws = json("machine/draws.json"), shared = columns(draws.columns), cdfs = Array.from(shared.nu, student), answers = json("tests/machine/answers.json");
const company = (a) => json(a.listed ? `machine/company/${a.code}.json` : `tests/machine/${a.code}.json`), figures = (c) => ({ last: c.last, lastHalf: c.last_half, half: c.half });
const repo = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const locked = () => { const [head, ...rows] = repo("tokyo-comps/arena/record/2026/forecasts.csv").trim().split("\n").map((l) => l.split(",")), col = (n) => head.indexOf(n); return rows.filter((r) => r[col("target")] === "R").map((r) => ({ entrant: r[col("entrant")], code: r[col("code")], ytd: +r[col("ytd")], q: Array.from({ length: 19 }, (_, k) => +r[col(`q${String(5 * (k + 1)).padStart(2, "0")}`)]) })); };

test("Student's t is scipy's, to 1e-13", () => { for (const { nu, x, p } of answers.student) { const f = student(nu); x.forEach((v, i) => assert.ok(Math.abs(f(v) - p[i]) < 1e-13, `nu ${nu}, x ${v}`)); } });

test("every locked sales forecast of the model comes out of the page's arithmetic: 19 quantiles, within 0.001% of the year's sales", () => {
  const rows = locked(), mine = rows.filter((r) => r.entrant === "hier");
  assert.equal(mine.length, 123); assert.deepEqual(new Set(mine.map((r) => r.code)), new Set(answers.locked.map((a) => a.code)));
  let worst = 0;
  for (const r of mine) {
    const a = answers.locked.find((x) => x.code === r.code), c = company(a), sold = forecast(shared, columns(c.columns), draws.unit, figures(c), a.listed ? cdfs : undefined);
    assert.equal(c.half, r.ytd, "the half year's sales are the locked file's");
    r.q.forEach((q, k) => { worst = Math.max(worst, Math.abs(at(sold, (k + 1) / 20) / Math.exp(q) - 1)); });
    [0.1, 0.5, 0.9].forEach((q, k) => assert.ok(Math.abs(c.locked[k] / Math.exp(r.q[Math.round(q * 20) - 1]) - 1) < 1e-9, "what the page prints as locked is the locked file"));
  }
  assert.ok(worst < 1e-5, `${worst}`);
});

test("the evidence companies are on the list, and the four others are not", () => {
  const lock = JSON.parse(repo("tokyo-comps/arena/record/2026/lock.json")), list = json("machine/companies.json").companies.map((c) => c[0]);
  assert.deepEqual(list.sort(), lock.companies.filter((c) => c.set === "evidence").map((c) => c.code).sort());
  assert.deepEqual(readdirSync(home("machine/company")).sort(), list.map((c) => `${c}.json`).sort());
  assert.equal(draws.locked_on, lock.locked_on); assert.ok(list.includes(FIRST));
});

test("a company it has not met is what the Python model makes of one, within 0.001%", () => {
  const s = answers.stranger, sector = json("machine/sectors.json").sectors[s.sector], sold = forecast(shared, stranger(shared, columns({ c: sector.c, m: sector.m })), draws.unit, { last: s.last, lastHalf: s.last_half, half: s.half }, cdfs);
  sold.forEach((v, k) => assert.ok(Math.abs(v / Math.exp(s.log_quantiles[k]) - 1) < 1e-5, `${k}`));
});

test("a forecast rises with its levels, scales with its unit, and never falls below what is reported", () => {
  const c = company({ code: "7974", listed: true }), own = columns(c.columns), g = figures(c), a = forecast(shared, own, draws.unit, g, cdfs), b = forecast(shared, own, draws.unit, { last: g.last / 1e9, lastHalf: g.lastHalf / 1e9, half: g.half / 1e9 }, cdfs);
  a.forEach((v, k) => { assert.ok(!k || v > a[k - 1]); assert.ok(v > g.half); assert.ok(Math.abs(v / b[k] / 1e9 - 1) < 1e-9); });
  assert.equal(twenty(a).length, 20); assert.ok(twenty(a).filter((v) => v >= at(a, 0.1) && v <= at(a, 0.9)).length === 16, "sixteen of twenty are the 80% range");
  assert.equal(ownShare({ last: 100, lastHalf: 40, half: 44 }), 44 / 0.4); assert.equal(ownShare({ last: 100, lastHalf: 40, half: 44 }, 0.5), 88);
  assert.deepEqual(interp([-1, 0, 0.5, 2, 3], [0, 1, 2], [10, 20, 40]), [10, 10, 15, 40, 40]); assert.equal(FINE.length, 199);
});

// ---------- the sampler ----------
const slice = readSlice(json("machine/slice.json")), moves = json("tests/machine/moves.json");
test("the sampler makes the moves of nuts.py from the same random numbers, to 1e-9", () => {
  assert.equal(moves.moves.length, 15);
  for (const m of moves.moves) {
    const set = slice.settings.find((s) => s.n === m.n), density = slice.density(set), here = density(m.start);
    let i = 0, j = 0;
    assert.ok(Math.abs(here.lp - m.lp0) < 1e-9); here.grad.forEach((g, k) => assert.ok(Math.abs(g - m.grad0[k]) < 1e-8 * (1 + Math.abs(g))));
    const r = move({ q: m.start, ...here }, density, { ...set, maxDepth: slice.max_depth, limit: slice.diverged }, { normal: () => m.normals[i++], coin: () => m.coins[j++] });
    assert.equal(r.depth, m.depth); assert.equal(r.diverged, m.diverged); assert.ok(Math.abs(r.accept - m.accept) < 1e-9); r.at.q.forEach((v, k) => assert.ok(Math.abs(v - m.end[k]) < 1e-9, `${m.n} ${m.start}`));
    assert.ok(r.passed.length >= 2 ** (m.depth - 1)); assert.ok(r.stayed || r.passed.some((p) => p.q.every((v, k) => v === r.at.q[k])), "it stops at a point it passed");
  }
});
test("its slope is the slope of its height", () => {
  const f = slice.density(slice.settings[1]);
  for (const q of [[0.3, 0.2], [-2, 0.9], [3, -0.1]]) f(q).grad.forEach((g, k) => { const up = [...q], down = [...q]; up[k] += 1e-5; down[k] -= 1e-5; assert.ok(Math.abs((f(up).lp - f(down).lp) / 2e-5 - g) < 1e-4 * (1 + Math.abs(g))); });
});
test("4,000 stops find the hill: by adding it up on a grid, and by the Python chain", () => {
  for (const [n, set] of slice.settings.entries()) {
    const density = slice.density(set), roll = luck(7), rho = [], c = [];
    let ball = { q: [Math.log(0.98 / 0.02), 1], ...density([Math.log(0.98 / 0.02), 1]) }, flew = 0;
    for (let k = 0; k < 4020; k += 1) { const r = move(ball, density, { ...set, maxDepth: slice.max_depth, limit: slice.diverged }, roll); ball = r.at; flew += r.diverged; if (k >= 20) { rho.push(rhoOf(ball.q[0])); c.push(ball.q[1]); } }
    assert.equal(flew, 0);
    const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, sd = (v) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2))), range = (v) => { const s = [...v].sort((a, b) => a - b); return [0.1, 0.5, 0.9].map((q) => s[Math.floor(q * s.length)]); };
    const python = moves.python_chain[n];
    for (const [v, key] of [[rho, "rho"], [c, "c"]]) range(v).forEach((x, k) => assert.ok(Math.abs(x - python[key][k]) < 0.16 * sd(v), `${set.n} ${key} ${x} ${python[key][k]}`));
    if (n !== 1) continue; // the grid takes a while: once is enough
    let mass = 0, mx = 0, mc = 0; const lps = [], G = 90, X = (i) => -2.2 + (3.8 * i) / G, C = (j) => 0.02 + (0.42 * j) / G;
    for (let i = 0; i <= G; i += 1) for (let j = 0; j <= G; j += 1) lps.push([X(i), C(j), density([X(i), C(j)]).lp]);
    const top = Math.max(...lps.map((l) => l[2])); for (const [x, y, lp] of lps) { const p = Math.exp(lp - top); mass += p; mx += p * rhoOf(x); mc += p * y; }
    assert.ok(Math.abs(mx / mass - mean(rho)) < 0.1 * sd(rho), `${mx / mass} ${mean(rho)}`); assert.ok(Math.abs(mc / mass - mean(c)) < 0.1 * sd(c));
  }
});
test("what the page says about the map is so", () => {
  const all = hill(slice.density(slice.settings.at(-1))), few = hill(slice.density(slice.settings[0]));
  const inside = ([x, y], curve) => curve.reduce((n, [ax, ay], i) => { const [bx, by] = curve[(i + 1) % curve.length]; return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !n : n; }, false);
  for (const corner of Object.values(CORNERS)) assert.ok(!inside(corner, all.curves[3]) && !inside(corner, all.curves[2]), "no corner is left in the deep yellow");
  const area = (c) => Math.abs(c.reduce((s, [x, y], i) => { const [a, b] = c[(i + 1) % c.length]; return s + x * b - a * y; }, 0)) / 2; assert.ok(area(few.curves[3]) > 15 * area(all.curves[3]), "more years, a smaller hill");
  const posterior = JSON.parse(repo("tokyo-comps/arena/out/real/results.json")).targets.R.fits.at(-1).posterior; assert.equal(posterior.rho[1].toFixed(2), "0.45"); assert.equal(posterior.rho[2].toFixed(2), "0.56"); assert.ok(Math.abs(posterior.c[0] - 0.2) < 0.03 && Math.abs(posterior.rho[0] - 0.5) < 0.05);
  const [low, , high] = moves.python_chain.at(-1).rho; assert.equal(low.toFixed(2), "0.40"); assert.equal(high.toFixed(2), "0.46");
});

test("the ball never leaves the picture: beyond the edge of the map it is drawn on the edge, and that is said", () => {
  for (const c of [1.6, -0.9]) { const S = 400, ball = map(S, { curves: [], stops: [], ball: [0.4, c], marks: [] }).find(([, a]) => a.class === "ball")[1]; assert.ok(+ball.cy >= 0 && +ball.cy <= S, `${c}: ${ball.cy}`); assert.equal(+ball.cx, 160); }
  for (const w of Object.values(WORDS)) assert.ok(w.beyond.length > 10);
});

// ---------- borrowing ----------
const file = readBorrow(json("machine/borrow.json")), byYear = (change) => file.years.map((y) => (y.fy_end.slice(0, 4) in change ? 1 / (1 + Math.exp(change[y.fy_end.slice(0, 4)])) : null));
test("a company put back by hand gives what a whole new fit gives: ends and middle within 0.2 points", () => {
  const { refits } = json("tests/machine/refits.json"); assert.equal(refits.length, 4);
  for (const r of refits) { const h = beliefs(file, moved(file.years, byYear(r.change)).slice(-r.keep), GRID); [0.1, 0.5, 0.9].forEach((q, k) => assert.ok(Math.abs(quantile(h.both, GRID, q) - r.share[k]) < 0.002, `${JSON.stringify(r.change)} ${q}`)); }
});
test("what the page says about borrowing is so", () => {
  const mid = (years) => { const h = beliefs(file, years, GRID); return { both: quantile(h.both, GRID, 0.5), alone: h.alone && quantile(h.alone, GRID, 0.5), sector: quantile(h.sector, GRID, 0.5) }; };
  const all = mid(file.years), few = mid(file.years.slice(-2)), none = mid([]), i = file.years.findIndex((y) => y.fy_end.startsWith("2024")), odd = (s) => mid(moved(file.years, file.years.map((_, k) => (k === i ? s : null))));
  assert.ok(all.alone < all.both && all.both < all.sector); assert.ok(few.both > all.both, "fewer years: closer to the neighbours"); assert.ok(Math.abs(none.both - none.sector) < 1e-9); assert.equal(none.alone, null);
  assert.ok(odd(0.57).both > all.both + 0.005 && odd(0.57).both < all.sector, "it leans on the neighbours"); assert.ok(Math.abs(odd(0.57).both - odd(0.52).both) < 0.005, "and does not run after the year"); assert.ok(Math.abs(odd(0.57).alone - all.alone) < 0.004);
  assert.ok(wOf(0.5) === 0); assert.equal(facts.peers, 7);
});

// ---------- the pictures and the page ----------
test("the fan: twenty dots, none over another, labels a line apart", () => {
  for (const code of ["7203", "7974", "9433", "3391", "4507"]) for (const [W, H, narrow] of [[1280, 380, false], [390, 320, true], [320, 320, true]]) {
    const c = company({ code, listed: true }), g = figures(c), sold = forecast(shared, columns(c.columns), draws.unit, g, cdfs), ends = twenty(sold), middle = c.locked[1];
    const shapes = fan(W, H, { ends, middle, narrow, label: narrow ? 66 : 90, reach: zoom(ends[0] / middle - 1, ends[19] / middle - 1), half: ["a", "b"], marks: [...c.locked, plainSum(g), ownShare(g, c.usual_share)].map((v) => ({ at: v, text: "x", cls: "r" })) });
    const dots = shapes.filter(([t, a]) => t === "circle" && a.class.startsWith("end")).map(([, a]) => [+a.cx, +a.cy, a.r]); assert.equal(dots.length, 20);
    dots.forEach(([x, y, r], i) => { assert.ok(y > r && y < H - r, `${code}: inside`); dots.slice(i + 1).forEach(([a, b]) => assert.ok(Math.hypot(x - a, y - b) > 2 * r - 0.3, `${code} ${W}`)); });
    const ys = shapes.filter(([t, a]) => t === "text" && a.class === "r").map(([, a]) => +a.y).sort((a, b) => a - b); ys.forEach((y, i) => assert.ok(!i || y - ys[i - 1] > (narrow ? 15 : 19), `${code} ${W}: ${ys}`));
  }
});
test("both languages say the same, and the shock numbers are the table's", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja)); assert.deepEqual(shape(TEXT.en(facts)), shape(TEXT.ja(facts)));
  const table = repo("tokyo-comps/arena/out/known/known.md"); assert.match(table, new RegExp(`as assumed \\| 0.45, 0.45, 0.50 .*\\| 56 / ${SHOCK.usual} / 92%`)); assert.match(table, new RegExp(`a shock no year had .*\\| 19 / ${SHOCK.shock} / 65%`));
  assert.match(repo("tokyo-comps/arena/README.md"), /\| `hier` \| \*\*0\.652\*\* \| 76% /); assert.match(repo("tokyo-comps/arena/README.md"), /shock five times the usual size/);
  for (const [p, honest] of [["machine/index.html", /that proves nothing/], ["machine/ja.html", /何の証明にもなりません/]]) { const t = text(p).replace(/<[^>]+>/g, " "); assert.match(t, honest); assert.match(t, /76/); assert.doesNotMatch(t, /\bAI\b|outperform|\bbeats?\b(?! the sum)|independent/i); }
});
test("the page's scripts ask nobody else and write no HTML, and a visit stays small", () => {
  const scripts = readdirSync(home("machine")).filter((f) => f.endsWith(".js")); assert.equal(scripts.length, 6);
  for (const f of scripts) assert.doesNotMatch(text(`machine/${f}`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\/(?!www\.w3\.org)|setAttribute\("style"/, f);
  assert.doesNotMatch(text("machine/machine.css"), /@import|url\(/);
  const gz = (p) => gzipSync(read(p), { level: 9 }).length, parts = [...scripts.map((f) => `machine/${f}`), "words.js", "js.js", "home.css", "machine/machine.css", "machine/index.html", "machine/draws.json", "machine/slice.json", "machine/borrow.json", `machine/company/${FIRST}.json`].map(gz), font = read("../tokyo-comps/fonts/archivo.woff2").length;
  const sum = parts.reduce((a, b) => a + b, font); assert.ok(sum < 125_000, `${sum}`); assert.ok(gz("machine/sectors.json") < 34_000);
});
