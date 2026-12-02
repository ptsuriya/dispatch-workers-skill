import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDuration } from "./src/duration.mjs";
test("zero and large", () => { assert.equal(parseDuration("0s"), 0); assert.equal(parseDuration("999d"), 999 * 86400); });
test("hidden invalid inputs", () => {
  for (const bad of ["1h1h", "30m1h", "1.5h", "1H", "1h30", "s", " ", "+5s", "1h-5m"]) assert.throws(() => parseDuration(bad), RangeError, bad);
});
test("hidden non-strings", () => { for (const v of [null, undefined, {}, ["1s"]]) assert.throws(() => parseDuration(v), TypeError); });
test("hidden mixed", () => { assert.equal(parseDuration("1d1s"), 86401); assert.equal(parseDuration("\t2h5m\n"), 7500); });
