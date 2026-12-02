import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "./src/slugify.mjs";
import { encode, decode } from "./src/rle.mjs";
import { compare } from "./src/semver.mjs";
test("hidden slugify", () => {
  assert.equal(slugify("a---b__c"), "a-b-c"); assert.equal(slugify("-x-"), "x"); assert.equal(slugify("Ünï Cödé 2026"), "uni-code-2026");
  assert.equal(slugify("hello world", 6), "hello"); assert.equal(slugify("abc", 10), "abc"); assert.equal(slugify("a-b", 2), "a");
  for (const v of [null, undefined, {}, ["a"]]) assert.throws(() => slugify(v), TypeError);
});
test("hidden rle", () => {
  assert.equal(encode("aaaaaaaaaaaa"), "12a"); assert.equal(encode("abc"), "1a1b1c"); assert.equal(encode(" ! "), "1 1!1 ");
  assert.equal(decode(encode("zzzyxx")), "zzzyxx"); assert.equal(decode("2 1!"), "  !");
  for (const bad of ["3", "0a", "01a", "a", "3a2", "-1a", "1a b"]) assert.throws(() => decode(bad), RangeError, bad);
  assert.throws(() => encode("1"), RangeError); assert.throws(() => decode(5), TypeError); assert.throws(() => encode(null), TypeError);
});
test("hidden semver", () => {
  const lt = (a, b) => { assert.equal(compare(a, b), -1, `${a} < ${b}`); assert.equal(compare(b, a), 1); };
  lt("1.0.0-alpha", "1.0.0-alpha.1"); lt("1.0.0-alpha.1", "1.0.0-alpha.beta"); lt("1.0.0-alpha.beta", "1.0.0-beta"); lt("1.0.0-beta.2", "1.0.0-beta.11"); lt("1.0.0-beta.11", "1.0.0-rc.1"); lt("1.0.0-rc.1", "1.0.0");
  lt("1.0.0-1", "1.0.0-a"); lt("1.0.0-A", "1.0.0-a"); lt("2.1.1", "2.1.2"); lt("1.999.999", "2.0.0");
  assert.equal(compare("1.0.0-rc.1+x", "1.0.0-rc.1+y"), 0);
  for (const bad of ["01.0.0", "1.0.0-01", "1.0.0-", "1.0.0-a..b", "1.0.0.0", "v1.0.0", "1.0.0+", "1.0.0-a_b", ""]) assert.throws(() => compare(bad, "1.0.0"), RangeError, bad);
  assert.throws(() => compare("1.0.0", 2), TypeError);
});
