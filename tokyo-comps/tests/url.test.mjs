// The address bar: old links keep working, shared views survive a round trip.
import test from "node:test";
import assert from "node:assert/strict";
import { parseHash, buildHash } from "../src/url.js";

const DEFAULTS = { peers: ["7267", "7269"], ev: "standard", sort: { key: "market_cap", dir: -1 }, lang: "en" };

test("links made before v2 still open the company", () => {
  assert.deepEqual(parseHash("#7203"), { code: "7203" });
  assert.deepEqual(parseHash("#509a"), { code: "509A" });
});

test("a full view survives a round trip", () => {
  const view = { code: "7203", peers: ["7269", "8058"], ev: "industrial", sort: { key: "pb", dir: 1 }, lang: "ja" };
  const hash = buildHash(view, DEFAULTS);
  assert.equal(hash, "#7203&peers=7269,8058&ev=industrial&sort=pb&lang=ja");
  assert.deepEqual(parseHash(hash), view);
  assert.deepEqual(parseHash(hash.replace(/,/g, "%2C")), view); // chat apps escape commas
});

test("the assumptions behind the reverse reading can be shared", () => {
  const hash = buildHash({ code: "7203", assume: { r: 0.075, g: -0.01, phi: 0.6 } });
  assert.equal(hash, "#7203&assume=7.5,-1,60");
  assert.deepEqual(parseHash(hash).assume, { r: 0.075, g: -0.01, phi: 0.6 });
  assert.equal(parseHash("#7203&assume=8,1").assume, undefined);
  assert.equal(parseHash("#7203&assume=8,x,1").assume, undefined);
});

test("the default view is just the code, whatever order the peers are in", () => {
  assert.equal(buildHash({ code: "7203", ...DEFAULTS, peers: ["7269", "7267"] }, DEFAULTS), "#7203");
});

test("no peers at all is a view too", () => {
  const hash = buildHash({ code: "7203", ...DEFAULTS, peers: [] }, DEFAULTS);
  assert.deepEqual(parseHash(hash).peers, []);
});

test("a link can open the page in a language, or at the record, without naming a company", () => {
  assert.deepEqual(parseHash("#lang=ja"), { lang: "ja" });
  assert.deepEqual(parseHash("#at=record&lang=ja"), { at: "record", lang: "ja" });
  assert.deepEqual(parseHash("#7203&at=record"), { code: "7203", at: "record" });
  assert.deepEqual(parseHash("#7203&at=elsewhere"), { code: "7203" });
  assert.equal(buildHash({ code: "7203", at: "record" }), "#7203"); // where one looks is not part of the view
});

test("rubbish is ignored, never thrown", () => {
  for (const h of ["", "#", "#%E0%A4%A", "#<img src=x>", "#7203&peers=<b>,72&ev=../x&sort=--&lang=xx&x", null, undefined]) {
    const v = parseHash(h);
    assert.ok(!v.ev && !v.sort && !v.lang, String(h));
    assert.ok(!v.peers || v.peers.length === 0);
  }
});
