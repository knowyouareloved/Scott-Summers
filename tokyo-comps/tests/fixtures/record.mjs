// A SYNTHETIC arena/record/live/page.json in the shape arena/score.py writes (docs/ARENA.md), for tests and pictures.
// The forecasts and outcomes are made up around last year's figures in comps.json; it is marked as a sample, which the page prints.
export const LOCKED = "2026-12-28", CLOSES = "2027-07-31";
export const STAGES = { today: "2026-12-28", june: "2027-06-28", closed: "2027-08-02" };
const E = (id, kind, name_en, name_ja, champion_of = []) => ({ id, version: "sample", kind, name_en, name_ja, what_en: kind === "baseline" ? "" : `A made-up method that stands in for ${name_en.toLowerCase()} in this sample.`, what_ja: kind === "baseline" ? "" : "見本のための架空の方法です。", targets: ["R", "O"], champion_of });
const ENTRANTS = [E("rest", "baseline", "The plain sum", "足し算"), E("share", "baseline", "The own-share rule", "いつもの割合"), E("carried", "baseline", "The change carried on in full", "変化がそのまま続く"), E("rw", "baseline", "Same as last year", "前年と同じ"),
  E("hier", "model", "The company model with sector pooling", "業種で補う会社ごとのモデル", ["R"]), E("trees", "model", "Boosted trees", "勾配ブースティング"), E("pool", "combination", "The weighted mix", "重み付きの組み合わせ", ["O"])];
/** One company for every state the section has a sentence for. */
const SPECIAL = { "9983": { set: "outside", why: "year_ended_before_lock_may_be_announced", fy_end: "2026-10-31", made: "2026-06-12", due: "2027-01-31" }, "6758": { left: "standard_changed" }, "8001": { noProfit: true }, "7269": { late: true }, "7201": { loss: true } };
export const NOT_LOCKED = "7270";

export function syntheticRecord(universe, comps, { stage = "today" } = {}) {
  const seen = STAGES[stage], companies = {};
  const codes = Object.values(universe.sectors).flatMap((s) => Object.keys(s.companies)).filter((c) => comps.companies[c]?.metrics?.revenue || comps.companies[c]?.revenue || comps.companies[c]);
  for (const [i, code] of codes.entries()) {
    if (code === NOT_LOCKED) continue;
    const x = SPECIAL[code] ?? {}, revenue = 1e12 * (1 + (i % 7)), due = x.due ?? "2027-06-30", arrived = stage !== "today" && !x.late;
    const one = (last, ytd, spread) => {
      const entrants = Object.fromEntries(ENTRANTS.map((e, k) => { const mid = Math.round(last * (1.02 + 0.012 * k)), w = Math.abs(last) * spread * (1 + (k % 3) / 4); return [e.id, [Math.round(mid - w), mid, Math.round(mid + 1.4 * w)]]; }));
      const left = x.left && arrived;
      return { ytd, last_year: last, entrants, status: left ? "left_out" : arrived ? "scored" : "waiting", why: left ? x.left : null, outcome: arrived && !left ? { value: Math.round(last * (i % 5 === 0 ? 1.4 : 1.05)), filed: "2027-06-18", doc_id: `SYNTH${code}` } : null };
    };
    companies[code] = { fy_end: x.fy_end ?? "2027-03-31", made: x.made ?? "2026-11-10", doc_id: `SYNTH${code}H1`, due, set: x.set ?? "evidence", why: x.why ?? null, revenue: one(revenue, Math.round(revenue * 0.49), 0.03), operating_income: x.noProfit ? null : one(x.loss ? -4e10 : revenue * 0.08, Math.round(revenue * 0.04), 0.25) };
  }
  const n = 119, k = { today: 0, june: 117, closed: 118 }[stage], closed = stage === "closed";
  const claim = (id, target, entrant, reference, needed, after) => ({ id, target, entrant, reference, needed, after, state: k ? "open" : "no_outcome", since: null, evidence: closed ? 1.6692 : null, against: closed ? 0.1603 : null, trail: [],
    years: [{ fiscal_year: 2026, n_locked: n, n_scored: k, closed, counts: closed, ahead: k ? 88 : null, mean_z: k ? 0.1496 : null, crps_entrant: k ? 0.01975 : null, crps_reference: k ? 0.02605 : null, without_restated: null }] });
  return { schema: "tokyo-comps/arena-page@1", rehearsal: true, sample: true, fiscal_year: 2026, locked_on: LOCKED, panel_day: "2026-12-25", read_until: seen, closes: CLOSES, level: 0.8, due_basis: "statutory_three_months", lock: "arena/record/2026/lock.json", forecasts_sha256: "0".repeat(64), protocol_sha256: "0".repeat(64),
    entrants: ENTRANTS, claims: [claim("P1", "R", "share", "rest", 20, null), claim("P2", "R", "hier", "share", 40, "P1"), claim("P3", "O", "pool", "rest", 40, "P1")], coverage: [], companies };
}
