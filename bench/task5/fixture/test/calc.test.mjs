import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../src/tokenize.mjs";
import { parse } from "../src/parse.mjs";
import { evaluate } from "../src/evaluate.mjs";
import { format } from "../src/format.mjs";
import { run } from "../src/calc.mjs";
import { ParseError } from "../src/errors.mjs";

test("tokenize", () => {
  assert.deepEqual(tokenize("a1 <= 3.5"), [{ type: "id", value: "a1", pos: 0 }, { type: "op", value: "<=", pos: 3 }, { type: "num", value: 3.5, pos: 6 }, { type: "eof", pos: 9 }]);
  assert.throws(() => tokenize("1 $ 2"), { name: "ParseError", message: "unexpected character '$'", pos: 2 });
});
test("parse precedence", () => {
  assert.equal(format(parse(tokenize("1 + 2 * 3"))), "(1 + (2 * 3))");
  assert.equal(format(parse(tokenize("-2^2"))), "(-(2 ^ 2))");
  assert.equal(format(parse(tokenize("2^3^2"))), "(2 ^ (3 ^ 2))");
  assert.equal(format(parse(tokenize("x = max(1, y) - 2"))), "x = (max(1, y) - 2)");
});
test("parse errors", () => {
  assert.throws(() => parse(tokenize("(1 + 2")), { name: "ParseError", message: "expected ')'", pos: 6 });
  assert.throws(() => parse(tokenize("1 +")), { message: "unexpected end of input" });
  assert.throws(() => parse(tokenize("1 = 2")), ParseError);
});
test("evaluate", () => {
  const env = {};
  assert.equal(evaluate(parse(tokenize("x = 2 + 3")), env), 5);
  assert.equal(env.x, 5);
  assert.equal(evaluate(parse(tokenize("x * 2 > 9")), env), 1);
  assert.equal(evaluate(parse(tokenize("round(2.5) + abs(-1)")), env), 4);
  assert.throws(() => evaluate(parse(tokenize("1 / 0")), env), { name: "EvalError", message: "division by zero" });
});
test("run", () => {
  assert.deepEqual(run("1 + 2"), { ok: true, value: 3, text: "3" });
  assert.deepEqual(run("   "), { ok: true, value: null, text: "" });
  assert.deepEqual(run("1 +"), { ok: false, kind: "parse", message: "unexpected end of input", pos: 3 });
  assert.deepEqual(run("y"), { ok: false, kind: "eval", message: "undefined variable: y" });
});
