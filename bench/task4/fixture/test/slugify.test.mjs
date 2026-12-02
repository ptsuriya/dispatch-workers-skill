import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../src/slugify.mjs";
test("basic", () => { assert.equal(slugify("Hello, World!"), "hello-world"); assert.equal(slugify("  A  B  "), "a-b"); });
test("accents", () => assert.equal(slugify("Crème Brûlée"), "creme-brulee"));
test("max", () => assert.equal(slugify("hello world again", 11), "hello-world"));
test("errors and empty", () => { assert.equal(slugify("!!!"), ""); assert.throws(() => slugify(1), TypeError); });
