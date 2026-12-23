// What every section of the page needs: the current view, words, numbers and the
// "click a number, see its source" button. app.js makes one per render.
import { t, formatDate } from "../i18n.js";
import { isNum, formatYenBig, formatPrice } from "../valuation.js";
import { longName, shortName } from "../names.js";
import { valueOf, unitOf } from "../trace.js";
import { inView } from "../evview.js";
import { h } from "./dom.js";

/** 9.38 -> "9.4x" / "9.4倍"; under 1 a second decimal matters (0.19x). */
export function formatX(v, lang) {
  if (!isNum(v)) return t(lang, "nm");
  const n = v.toFixed(Math.abs(v) < 0.995 ? 2 : 1);
  return lang === "ja" ? `${n}倍` : `${n}x`;
}
export const formatShare = (v, digits = 1) => (isNum(v) ? `${v < 0 ? "−" : ""}${(Math.abs(v) * 100).toFixed(digits)}%` : "—");

export function makeContext(state, actions) {
  const lang = state.lang;
  const seen = new Map();
  const extra = (code) => state.extra?.companies?.[code] || null;
  // every company as the chosen EV view sees it, so no section can mix two views
  const company = (code) => {
    if (!seen.has(code)) seen.set(code, inView(state.comps?.companies?.[code] || null, state.ev, extra(code)));
    return seen.get(code);
  };
  const entry = (code) => ({ ...(state.index[code] || {}), ...(company(code)?.name_en ? { name_en: company(code).name_en, name_ja: company(code).name_ja } : {}) });
  const everyName = Object.keys(state.index).map((c) => longName(entry(c), c, lang));
  const L = (key, vars) => t(lang, key, vars);

  const ctx = {
    lang, L, state, actions, company, extra,
    target: company(state.code), code: state.code,
    peerCodes: state.peers, peers: state.peers.map(company).filter(Boolean),
    name: (code) => longName(entry(code), code, lang),
    short: (code) => (lang === "ja" ? state.index[code]?.short_ja : state.index[code]?.short_en) || shortName(entry(code), code, lang, everyName),
    date: (d) => formatDate(d, lang),
    yen: (v) => formatYenBig(v, lang),
    price: (v) => formatPrice(v, lang),
    x: (v) => formatX(v, lang),
    // "24.3 times ..." in English needs a bare number, 24.3倍 in Japanese doesn't
    xWords: (v) => (lang === "ja" ? formatX(v, lang) : formatX(v, lang).replace(/x$/, "")),
    pct: formatShare,
    format(v, unit) {
      if (!isNum(v)) return "—";
      if (unit === "price") return ctx.price(v);
      if (unit === "x") return ctx.x(v);
      if (unit === "pct") return formatShare(v);
      if (unit === "times") return lang === "ja" ? `${v}倍` : `× ${v}`;
      if (unit === "shares") return Math.round(v).toLocaleString("en-US");
      return ctx.yen(v);
    },
    /** A number that opens its source. */
    num(code, key, text) {
      const c = company(code), v = valueOf(c, key);
      const shown = text ?? ctx.format(v, unitOf(key));
      if (v === null) return h("span", { class: "nm" }, shown);
      return h("button", {
        type: "button", class: "n", "data-k": `n-${code}-${key}`, "aria-haspopup": "dialog",
        on: { click: () => actions.trace({ kind: "company", code, key }) },
      }, shown);
    },
    /** One line of the bridge. The parts only some views have carry their own source. */
    step(code, item, text) {
      const c = company(code);
      if (item.key === "market_cap" || item.key === "enterprise_value" || !c.recipes) return ctx.num(code, item.key, text);
      return traceButton(actions, { kind: "step", code, method: item.key }, text);
    },
    /** The same for a statistic over the peers, or a price implied by one. */
    stat(method, text) { return traceButton(actions, { kind: "stat", method }, text); },
    implied(method, text) { return traceButton(actions, { kind: "implied", method }, text); },
  };
  return ctx;
}

const traceButton = (actions, spec, text) => h("button", {
  type: "button", class: "n", "data-k": `n-${spec.kind}-${spec.method}`, "aria-haspopup": "dialog", on: { click: () => actions.trace(spec) },
}, text);
