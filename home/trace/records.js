// What is in a company's file (data/<code>.json, written by home/tools/trace.py), opened up, and the three rules of the
// pipeline that the page repeats: which report speaks on a day (pipeline/inyear.py, as_of), which figure was the first
// (first_reported), and two of the checks (consistency). home/tests/trace.test.mjs holds each of them to the pipeline's
// own files, for every figure of every company. No DOM here, so the tests and build.mjs use the same code.

export const PERIODS = ["Q1", "H1", "Q3", "FY"], METRICS = { R: "revenue", O: "operating_income" };
export const SHARE = { Q1: [0.10, 0.45], H1: [0.28, 0.70], Q3: [0.50, 0.93] }; // of a year's sales: inyear.py, SHARE_BOUNDS
const STANDARD = { J: "JGAAP", I: "IFRS", U: "USGAAP" }, SUMMARY = /(SummaryOfBusinessResults|KeyFinancialData)$/, PARENT = "_NonConsolidatedMember";
/** The last day whose filings the panel holds (tokyo-comps/data/INYEAR.md). */
export const PANEL_DAY = "2026-12-24";
const DATA = "scott-summers/trace@1";

/** A figure as a report writes it: "△1,255,000,000" is below zero, "－" is nothing. */
export function written(raw) {
  const t = raw.trim().replaceAll(",", ""), v = t.replace(/^[△▲]/, "");
  return /^-?\d+(\.\d+)?$/.test(v) ? (v === t ? +v : -v) : null;
}
const after = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
/** Later knows more: the report about the latest period, then the later day, then a correction over its original. */
const vintage = (r) => [r.doc.last, r.doc.filed, r.doc.amends ? 1 : 0, r.doc.id];

export function openCompany(file) {
  if (file?.schema !== DATA) throw new Error("not a company's file");
  const docs = file.docs.map(([id, type, filed, title, sha, kept, byFiler, parent, period, fye, [start, end, last, label, standard]], i) =>
    ({ i, id, type, filed, title, sha, kept, byFiler: !!byFiler, parent, period, fye, stated: { start, end, last, label, standard }, last, amends: type.endsWith("30") || type === "150" || type === "170", annual: type[0] === "1" && (type === "120" || type === "130") }));
  const lines = file.lines.map(([d, e, c, raw], i) => ({ i, doc: docs[d], element: file.elements[e][0], label: file.elements[e][1], context: file.contexts[c], raw, value: written(raw), parent: file.contexts[c].endsWith(PARENT) }));
  const words = (list) => (list ?? []).map((k) => file.words[k]);
  const row = ([at, standard, group, speaks, flags]) => {
    const from = [].concat(at).map((k) => lines[k]), [first, ...rest] = from;
    return { doc: first.doc, lines: from, element: from.map((l) => l.element).join(" - "), context: first.context, value: rest.reduce((v, l) => v - l.value, first.value),
      standard: STANDARD[standard], group: !!group, speaks: !!speaks, flags: words(flags), back: +(first.context.match(/^Prior(\d)/)?.[1] ?? 0), source: from.length === 1 && SUMMARY.test(first.element) ? "summary" : "statement" };
  };
  const figures = new Map();
  for (const [fye, periods] of Object.entries(file.figures)) for (const [period, spot] of Object.entries(periods)) for (const metric of ["R", "O"]) {
    if (!spot[metric]) continue;
    const [start, end, months] = spot.span, rows = spot[metric].map(row), p = spot[`${metric}p`];
    const f = { fye, period, metric, start, end, months, rows, group: rows.some((r) => r.group) };
    f.panel = p ? { regime: file.words[p[0]], single: p[1], singleMonths: p[2], how: file.words[p[3]], reports: p[4], restated: p[5], flags: words(p[6]) } : null;
    figures.set(`${fye}/${period}/${metric}`, f);
  }
  const forecasts = file.forecasts.map(([metric, d, a, now, then, full, low, high, truth, scored]) => ({ metric, doc: docs[d], annual: docs[a], fye: docs[d].fye, period: docs[d].period, now, then, full, sum: now + full - then, low, high, truth, scored: !!scored }));
  return { code: file.code, lastDay: PANEL_DAY, name: { en: file.en, ja: file.ja }, sector: { en: file.sector[0], ja: file.sector[1] }, docs, lines, figures, states: file.states, findings: file.findings, forecasts, lock: file.lock };
}
export const figure = (co, { fye, period, metric }) => co.figures.get(`${fye}/${period}/${metric}`) ?? null;
/** The rows that speak for their report, oldest knowledge first: one report, one row. */
export const speaking = (f) => f.rows.filter((r) => r.speaks && r.group === f.group).sort((a, b) => (after(vintage(a), vintage(b)) ? 1 : -1));
/** What was known on a day: pipeline/inyear.py, as_of. */
export const asOf = (f, day) => speaking(f).filter((r) => r.doc.filed <= day).at(-1) ?? null;
/** The report about this very period that was handed in first; where none is held, the oldest that states the figure. */
export function origin(f) {
  const own = firstReported(f); if (own) return own;
  return [...speaking(f)].sort((a, b) => (a.doc.filed + a.doc.id < b.doc.filed + b.doc.id ? -1 : 1))[0];
}
export const firstReported = (f) => f.rows.filter((r) => r.speaks && r.group === f.group && r.back === 0 && !r.doc.amends).sort((a, b) => (a.doc.filed + a.doc.id < b.doc.filed + b.doc.id ? -1 : 1))[0] ?? null;
export const differs = (a, b) => Math.abs(a - b) > 0.001 * Math.max(Math.abs(a), Math.abs(b)); // panel.py, TOLERANCE

/** Sales as first reported, period by period, of one year: what two of the checks compare. */
export const course = (co, fye, metric) => PERIODS.map((period) => ({ period, f: figure(co, { fye, period, metric }) })).filter((x) => x.f && firstReported(x.f)).map(({ period, f }) => ({ period, months: f.months, value: firstReported(f).value, doc: firstReported(f).doc }));
/** The checks that touch this figure. what: "order" (sales so far never fall), "share" (a part of the year a season can
    produce), "twice" (table and statement of one report), "again" (next year's report repeats it). */
export function checks(co, f) {
  const out = [], me = firstReported(f);
  if (f.metric === "R" && me) {
    const way = course(co, f.fye, "R"), at = way.findIndex((x) => x.period === f.period), full = way.find((x) => x.period === "FY");
    for (const [a, b] of [[way[at - 1], way[at]], [way[at], way[at + 1]]]) if (a && b) out.push({ what: "order", a, b, ok: a.value <= b.value * 1.001 });
    if (full && SHARE[f.period] && full.value > 0) { const v = me.value / full.value, [low, high] = SHARE[f.period]; out.push({ what: "share", v, low, high, ok: v >= low && v <= high }); }
  }
  if (me) {
    const both = f.rows.filter((r) => r.doc === me.doc && r.back === 0 && r.group === f.group && r.standard === me.standard);
    if (both.length > 1) out.push({ what: "twice", ok: !differs(both[0].value, both[1].value), a: both.find((r) => r.source === "summary")?.value ?? both[0].value, b: both.find((r) => r.source === "statement")?.value ?? both[1].value });
    const next = speaking(f).find((r) => r.back === 1 && r.standard === me.standard);
    if (next) out.push({ what: "again", ok: !differs(next.value, me.value), first: me.value, now: next.value, doc: next.doc });
  }
  return out;
}
export const findings = (co, f) => co.findings.filter(([, fye, period, metric]) => fye === f.fye && period === f.period && metric === METRICS[f.metric]).map(([check, , , , detail, rule, read]) => ({ check, detail, rule, read }));

/** The row of data/inyear/panel.csv, every column as it is written there. */
export function panelRow(co, f) {
  if (!f.panel) return null;
  const all = speaking(f), now = all.at(-1), first = [...all].sort((a, b) => (a.doc.filed + (a.doc.amends ? 1 : 0) + a.doc.id < b.doc.filed + (b.doc.amends ? 1 : 0) + b.doc.id ? -1 : 1))[0], p = f.panel, t = (v) => (v === null || v === undefined ? "" : String(v));
  return { code: co.code, fiscal_year_end: f.fye, period: f.period, period_end: f.end, months: t(f.months), metric: METRICS[f.metric], ytd: t(now.value), single: t(p.single), single_months: t(p.singleMonths), single_how: p.how,
    unit: "JPY", scope: f.group ? "consolidated" : "nonconsolidated", standard: now.standard, regime: p.regime, doc_id: now.doc.id, doc_type: now.doc.type, filed_on: now.doc.filed, source: now.source, element: now.element, context: now.context,
    n_reports: t(p.reports), first_ytd: t(first.value), first_filed_on: first.doc.filed, restated: t(p.restated), flags: p.flags.join(";") };
}

/** The sums this figure stands in, newest first. as: "now" (this year so far), "then" (last year so far), "full" (last
    year's whole). value is what THAT forecast took, which is the figure as known on its day. */
export function uses(co, f) {
  const year = (a, b) => { const d = (Date.parse(a) - Date.parse(b)) / 864e5; return d > 300 && d < 430; };
  return co.forecasts.filter((x) => x.metric === f.metric).flatMap((x) => {
    if (x.fye === f.fye && x.period === f.period) return [{ ...x, as: "now", value: x.now }];
    if (!year(x.fye, f.fye)) return [];
    if (f.period === "FY") return [{ ...x, as: "full", value: x.full }];
    return x.period === f.period ? [{ ...x, as: "then", value: x.then }] : [];
  }).sort((a, b) => (a.doc.filed < b.doc.filed ? 1 : -1));
}
/** The company's lines of the locked file, read: yen for sales are written as their logarithm, profit as a part of last year's sales. */
export function locked(co, metric) {
  if (!co.lock) return null;
  const rows = co.lock.lines.map(([n, text]) => {
    const [entrant, , , fye, target, point, day, scale, ytd, ...q] = text.split(","), yen = (v) => (target === "R" ? Math.exp(v) : v * scale);
    return { n, text, entrant, fye, target, point, day, ytd: +ytd, low: yen(+q[1]), mid: yen(+q[9]), high: yen(+q[17]) };
  }).filter((x) => x.target === metric);
  return { fye: co.lock.fye, day: co.lock.day, due: co.lock.due, set: co.lock.set, why: co.lock.why, rows: ["rest", "share", "hier"].map((e) => rows.find((r) => r.entrant === e)).filter(Boolean) };
}
/** "9433/2026-03-31/H1/profit", the address of a figure. */
export const address = (s) => `${s.code}/${s.fye}/${s.period}/${s.metric === "O" ? "profit" : "sales"}`;
export function readAddress(hash) {
  const m = /^#?([0-9][0-9A-Z]{3})\/(\d{4}-\d\d-\d\d)\/(Q1|H1|Q3|FY)\/(sales|profit)$/.exec(hash);
  const real = m && !Number.isNaN(Date.parse(m[2])) && new Date(m[2]).toISOString().startsWith(m[2]); // 30 February is no day
  return real ? { code: m[1], fye: m[2], period: m[3], metric: m[4] === "profit" ? "O" : "R" } : null;
}
