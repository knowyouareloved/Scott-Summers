// SYNTHETIC inputs only.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCode } from "../src/codes.js";

test("numeric codes pass through", () => {
  assert.equal(parseCode("7203"), "7203");
  assert.equal(parseCode("#7203"), "7203");
});

test("alphanumeric codes (2024+) are accepted and upper-cased", () => {
  assert.equal(parseCode("509A"), "509A");
  assert.equal(parseCode("509a"), "509A");
  assert.equal(parseCode(" 130A "), "130A");
});

test("anything else is rejected", () => {
  for (const bad of ["", "720", "72030", "A509", "72-3", "<img>", null, undefined]) {
    assert.equal(parseCode(bad), null, String(bad));
  }
});
