// The comps table. All columns on a wide screen; on a phone one group of columns
// at a time, so nothing hides off to the side.
import { METHODS, isNum, stats } from "../valuation.js";
import { valueOf } from "../trace.js";
import { nmFlagReason } from "../flags.js";
import { compsRows, toDelimited } from "../csv.js";
import { h, segmented } from "./dom.js";

const COLS = [
  ...METHODS.map((m) => ({ key: m, label: m, group: "multiples" })),
  { key: "market_cap", label: "col_mcap", group: "size" },
  { key: "enterprise_value", label: "col_ev", group: "size" },
  { key: "revenue", label: "col_revenue", group: "size" },
  { key: "ebitda", label: "col_ebitda", group: "profit" },
  { key: "net_income", label: "col_ni", group: "profit" },
  { key: "roe", label: "roe", group: "profit" },
];
export const SORT_KEYS = COLS.map((c) => c.key);
const GROUPS = ["multiples", "size", "profit"];
const STATS = [["stat_max", "max"], ["stat_p75", "p75"], ["stat_median", "median"], ["stat_p25", "p25"], ["stat_min", "min"]];

export function sortCodes(codes, valueFor, dir) {
  return [...codes].sort((a, b) => {
    const x = valueFor(a), y = valueFor(b);
    if (!isNum(x) || !isNum(y)) return isNum(y) - isNum(x); // blanks last, whichever way it's sorted
    return (x - y) * dir;
  });
}

export function table(ctx) {
  const { L, state, code } = ctx, { key, dir } = state.sort;
  const listed = [...new Set([...state.defaults, ...state.peers])].filter((c) => c !== code && ctx.company(c));
  const rows = sortCodes(listed, (c) => valueOf(ctx.company(c), key), dir);
  const cls = (c) => `g-${c.group}`;
  const head = h("tr", null, h("th", { scope: "col" }, L("col_company")), COLS.map((c) => h("th", { scope: "col", class: cls(c), "aria-sort": c.key === key ? (dir > 0 ? "ascending" : "descending") : null },
    h("button", { type: "button", "data-k": `sort-${c.key}`, title: L("sort_by", { col: L(c.label) }), on: { click: () => ctx.actions.sort(c.key) } }, L(c.label), h("i", { "aria-hidden": "true" }, c.key === key ? (dir > 0 ? "▲" : "▼") : "")))));
  const line = (c) => {
    const mine = c === code, on = mine || state.peers.includes(c);
    const name = [h("span", { class: "co long" }, ctx.name(c)), h("span", { class: "co short" }, ctx.short(c)), " ", h("span", { class: "tse" }, c),
      ctx.company(c).incomplete?.length > 0 && h("small", { class: "partly" }, L("partly"))];
    return h("tr", { class: mine ? "this" : on ? null : "out" },
      h("th", { scope: "row" }, mine ? h("div", { class: "who" }, h("span", null, name))
        : h("label", { class: "who" }, h("input", { type: "checkbox", checked: on, "data-k": `row-${c}`, "aria-label": L("include", { name: ctx.name(c) }), on: { change: () => ctx.actions.toggle(c) } }), h("span", null, name))),
      COLS.map((k) => h("td", { class: cls(k) }, isNum(valueOf(ctx.company(c), k.key)) ? ctx.num(c, k.key) : missing(ctx, c, k))));
  };
  const summary = STATS.map(([label, k], i) => h("tr", { class: `stat${i === 0 ? " first" : ""}${k === "median" ? " med" : ""}` }, h("th", { scope: "row" }, L(label)),
    COLS.map((c) => {
      if (c.group !== "multiples") return h("td", { class: cls(c) });
      const v = stats(ctx.peers.map((p) => p.multiples?.[c.key]))[k];
      return h("td", { class: cls(c) }, isNum(v) ? (k === "median" ? ctx.stat(c.key, ctx.x(v)) : ctx.x(v)) : "—");
    })));
  return h("section", { class: "wrap", "aria-labelledby": "tb-h" },
    h("div", { class: "head" }, h("div", null, h("h2", { id: "tb-h" }, L("tb_title")), h("p", null, L("tb_sub", { name: ctx.short(code) }))),
      h("div", { class: "tools" },
        h("button", { type: "button", class: "plain", "data-k": "csv", on: { click: () => download(ctx, [code, ...rows]) } }, L("csv")),
        h("button", { type: "button", class: "plain", "data-k": "copy-table", on: { click: () => copy(ctx, [code, ...rows]) } }, L("copy_table")))),
    h("div", { class: "narrow-only" }, segmented({ name: "cols", legend: L("grp"), options: GROUPS.map((g) => ({ id: g, label: L(`grp_${g}`) })), value: state.group, onChange: ctx.actions.group })),
    h("div", { class: "scroll" }, h("table", { class: "comps", "data-group": state.group },
      h("thead", null, head), h("tbody", null, line(code), rows.map(line)), h("tbody", null, summary))));
}

function missing(ctx, code, col) {
  const c = ctx.company(code), { L } = ctx;
  const metric = { ev_sales: "revenue", ev_ebitda: "ebitda", pe: "net_income", pb: "total_equity" }[col.key];
  const loss = metric && (valueOf(c, metric) ?? 1) <= 0;
  const why = (c.reasons?.[col.key] && L(`why_${c.reasons[col.key]}`)) || nmFlagReason(c.flags, col.key, ctx.lang) || (loss ? L("nm_loss", { name: ctx.short(code) }) : L("nm_default"));
  return h("button", { type: "button", class: "n nm", "data-k": `n-${code}-${col.key}`, "aria-haspopup": "dialog", on: { click: () => ctx.actions.trace({ kind: "missing", code, key: col.key, why }) } }, L("nm"));
}

const rowsFor = (ctx, codes) => compsRows(codes.filter((c) => c === ctx.code || ctx.state.peers.includes(c)), Object.fromEntries(codes.map((c) => [c, ctx.company(c)])), ctx.code);

function download(ctx, codes) {
  // the byte-order mark makes Excel read the Japanese names as UTF-8
  const url = URL.createObjectURL(new Blob(["\ufeff", toDelimited(rowsFor(ctx, codes))], { type: "text/csv;charset=utf-8" }));
  const a = h("a", { href: url, download: `tokyo-comps-${ctx.code}-${String(ctx.target.market?.price_date || "").slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copy(ctx, codes) {
  try { await navigator.clipboard.writeText(toDelimited(rowsFor(ctx, codes), "\t")); ctx.actions.say(ctx.L("table_copied")); }
  catch { ctx.actions.say(ctx.L("not_copied")); }
}
