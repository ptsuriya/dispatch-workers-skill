import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDuration } from "../src/duration.mjs";

test("single units", () => {
  assert.equal(parseDuration("90s"), 90);
  assert.equal(parseDuration("5m"), 300);
  assert.equal(parseDuration("2h"), 7200);
  assert.equal(parseDuration("2d"), 172800);
});
test("combined units", () => {
  assert.equal(parseDuration("1h30m"), 5400);
  assert.equal(parseDuration("1d2h3m4s"), 93784);
});
test("surrounding whitespace is ignored", () => assert.equal(parseDuration("  1h "), 3600));
test("bad strings throw RangeError", () => {
  for (const bad of ["", "abc", "10", "1x", "-5s", "1h 30m"]) assert.throws(() => parseDuration(bad), RangeError, bad);
});
test("non-string throws TypeError", () => assert.throws(() => parseDuration(5), TypeError));
