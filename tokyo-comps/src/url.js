// What the page is showing, written in the address after "#", so a view can be
// shared as a link. Pure: strings in, plain objects out.
//
//   #7203                              Toyota with its default peers (old links)
//   #7203&peers=7267,7269&ev=industrial&sort=-pb&lang=ja
//   #at=record, #7203&at=record        straight to "On the record", far down the page; it is not kept in the address
//
// Only what differs from the default is written, so the common link stays "#7203".
import { parseCode } from "./codes.js";

const WORD = /^[a-z0-9_]{1,40}$/;

/** "#7203&peers=7267,7269" -> {code, peers, ev, sort, assume, lang, at}; anything unusable is left out. */
export function parseHash(hash) {
  let raw;
  try { raw = decodeURIComponent(String(hash ?? "").replace(/^#/, "")); } catch { return {}; }
  const parts = raw.split("&"), [head, ...rest] = parts[0].includes("=") ? ["", ...parts] : parts; // "#lang=ja" names no company
  const out = {};
  const code = parseCode(head);
  if (code) out.code = code;
  for (const part of rest) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i), value = part.slice(i + 1);
    if (key === "peers") out.peers = [...new Set(value.split(",").map(parseCode).filter(Boolean))];
    if (key === "ev" && WORD.test(value)) out.ev = value;
    if (key === "sort" && WORD.test(value.replace(/^-/, ""))) {
      out.sort = { key: value.replace(/^-/, ""), dir: value.startsWith("-") ? -1 : 1 };
    }
    if (key === "assume") {
      const n = value.split(",").map(Number); // whole percentages: required return, growth, share of the gap kept
      if (n.length === 3 && n.every(Number.isFinite)) out.assume = { r: n[0] / 100, g: n[1] / 100, phi: n[2] / 100 };
    }
    if (key === "lang" && (value === "en" || value === "ja")) out.lang = value;
    if (key === "at" && value === "record") out.at = value;
  }
  return out;
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** The reverse. `defaults` says what may be left out: {peers, ev, sort, lang}. */
export function buildHash(view, defaults = {}) {
  const parts = [view.code];
  if (view.peers && !sameSet(view.peers, defaults.peers || [])) parts.push(`peers=${view.peers.join(",")}`);
  if (view.ev && view.ev !== defaults.ev) parts.push(`ev=${view.ev}`);
  if (view.sort && !(view.sort.key === defaults.sort?.key && view.sort.dir === defaults.sort?.dir)) {
    parts.push(`sort=${view.sort.dir < 0 ? "-" : ""}${view.sort.key}`);
  }
  if (view.assume) parts.push(`assume=${["r", "g", "phi"].map((k) => +(view.assume[k] * 100).toFixed(2)).join(",")}`);
  if (view.lang && view.lang !== defaults.lang) parts.push(`lang=${view.lang}`);
  return `#${parts.join("&")}`;
}
