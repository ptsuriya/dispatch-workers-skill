import { test } from "node:test";
import assert from "node:assert/strict";
import { compare } from "../src/semver.mjs";
test("numbers", () => { assert.equal(compare("1.2.3", "1.2.3"), 0); assert.equal(compare("1.10.0", "1.9.9"), 1); assert.equal(compare("0.0.1", "0.1.0"), -1); });
test("prerelease", () => { assert.equal(compare("1.0.0-alpha", "1.0.0"), -1); assert.equal(compare("1.0.0-alpha.1", "1.0.0-alpha.beta"), -1); });
test("build ignored", () => assert.equal(compare("1.0.0+a", "1.0.0+b"), 0));
test("invalid", () => { assert.throws(() => compare("1.2", "1.2.3"), RangeError); assert.throws(() => compare(1, "1.0.0"), TypeError); });
