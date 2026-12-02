import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, decode } from "../src/rle.mjs";
test("encode", () => { assert.equal(encode("aaabcc"), "3a1b2c"); assert.equal(encode(""), ""); });
test("decode", () => { assert.equal(decode("3a1b2c"), "aaabcc"); assert.equal(decode("12x"), "x".repeat(12)); });
test("errors", () => { assert.throws(() => encode("a1"), RangeError); assert.throws(() => decode("a3"), RangeError); assert.throws(() => encode(5), TypeError); });
