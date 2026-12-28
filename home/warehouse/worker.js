// All reading, searching and asking happens here, beside the page, so that the page can end it (page.js) whatever a question does.
import { SqlError } from "./sql.js";
import { open, csv } from "./tables.js";

const read = async (file) => { const r = await fetch(new URL(`data/${file}`, import.meta.url)); if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json(); };
let store = null, answer = null;
const opened = () => { store ??= open(read).catch((e) => { store = null; throw e; }); return store; };
/** Rows for the page, each with the number of reports behind it. */
const rows = (s, from, to) => answer.rows.slice(from, to).map((values, k) => ({ values, reports: s.sources(answer, from + k).length }));
const DO = {
  ready: async () => { await opened(); return true; },
  find: async ({ text }) => (await opened()).find(text),
  company: async ({ code }) => { const s = await opened(), edinet = s.named(code); return edinet && s.company(edinet); },
  ask: async ({ id, text }) => { const tell = (loading) => self.postMessage({ id, loading }); tell(true); const s = await opened(); tell(false); answer = await s.ask(text, tell); return { columns: answer.columns, n: answer.rows.length, tables: answer.tables, rows: rows(s, 0, 100) }; },
  more: async ({ from }) => rows(await opened(), from, from + 400),
  /** Up to 40 reports by company, and what each report is where there are few companies: that needs their parts of the list. */
  sources: async ({ i }) => {
    const s = await opened(), all = s.sources(answer, i), by = new Map(); for (const d of all.slice(0, 40)) by.set(d.edinet, [...(by.get(d.edinet) ?? []), d]);
    return { n: all.length, few: by.size <= 3, companies: await Promise.all([...by].map(async ([edinet, docs]) => ({ ...s.who(edinet), docs: by.size <= 3 ? await Promise.all(docs.map(async (d) => ({ ...d, ...await s.report(d) }))) : docs }))) };
  },
  csv: async () => { const s = await opened(); return csv(answer.columns, answer.rows, answer.tables.some((t) => t !== "companies") && ((i) => s.sources(answer, i))); },
};
self.addEventListener("message", async ({ data }) => {
  try { self.postMessage({ id: data.id, value: await DO[data.what](data) }); } catch (e) {
    if (!(e instanceof SqlError)) console.error(e);
    // a question nested so deep that the engine itself runs out of room is the visitor's to shorten, everything else is ours
    self.postMessage({ id: data.id, error: e instanceof SqlError ? { code: e.code, args: e.args, at: e.at } : { code: e instanceof RangeError ? "deep" : "lost", args: {}, at: null } });
  }
});
