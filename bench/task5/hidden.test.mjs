import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "./src/tokenize.mjs";
import { parse } from "./src/parse.mjs";
import { evaluate } from "./src/evaluate.mjs";
import { format } from "./src/format.mjs";
import { run } from "./src/calc.mjs";
const f = (s) => format(parse(tokenize(s)));
const ev = (s, env = {}) => evaluate(parse(tokenize(s)), env);
test("hidden tokenize", () => {
  assert.deepEqual(tokenize("").map((t) => t.type), ["eof"]);
  assert.deepEqual(tokenize("a<=b==c!=d>=e<f>g").map((t) => t.value ?? "eof").slice(0, -1), ["a", "<=", "b", "==", "c", "!=", "d", ">=", "e", "<", "f", ">", "g"]);
  assert.deepEqual(tokenize("\t_x9\n+1"), [{ type: "id", value: "_x9", pos: 1 }, { type: "op", value: "+", pos: 5 }, { type: "num", value: 1, pos: 6 }, { type: "eof", pos: 7 }]);
  for (const [s, pos, c] of [[".5", 0, "."], ["1.", 1, "."], ["a ! b", 2, "!"], ["#", 0, "#"]]) assert.throws(() => tokenize(s), { name: "ParseError", pos, message: `unexpected character '${c}'` });
  assert.equal(tokenize("12.50")[0].value, 12.5);
});
test("hidden parse shapes", () => {
  assert.deepEqual(parse(tokenize("f()")), { type: "call", name: "f", args: [] });
  assert.deepEqual(parse(tokenize("-x")), { type: "unary", op: "-", arg: { type: "var", name: "x" } });
  assert.deepEqual(parse(tokenize("a = b = 1")), { type: "assign", name: "a", value: { type: "assign", name: "b", value: { type: "num", value: 1 } } });
});
test("hidden precedence", () => {
  assert.equal(f("1 - 2 - 3"), "((1 - 2) - 3)"); assert.equal(f("8 / 4 / 2"), "((8 / 4) / 2)"); assert.equal(f("1 + 2 < 4 == 1"), "(((1 + 2) < 4) == 1)");
  assert.equal(f("2 ^ -1"), "(2 ^ (-1))"); assert.equal(f("--3"), "(-(-3))"); assert.equal(f("-2 * 3"), "((-2) * 3)"); assert.equal(f("a % b * c"), "((a % b) * c)");
  assert.equal(f("x = 1 + 2"), "x = (1 + 2)"); assert.equal(f("(1 + 2) * 3"), "((1 + 2) * 3)"); assert.equal(f("min(1, 2 + 3, f(x))"), "min(1, (2 + 3), f(x))");
});
test("hidden parse errors", () => {
  const bad = (s, message, pos) => assert.throws(() => parse(tokenize(s)), { name: "ParseError", message, pos }, s);
  bad("", "unexpected end of input", 0); bad("1 2", "unexpected token '2'", 2); bad(")", "unexpected token ')'", 0); bad("f(1,", "unexpected end of input", 4);
  bad("f(1 2)", "expected ')'", 4); bad("a + * b", "unexpected token '*'", 4); bad("(1", "expected ')'", 2); bad("x + 1 = 2", "invalid assignment target", 6); bad("f(1) = 2", "invalid assignment target", 5);
  bad("1 +", "unexpected end of input", 3); bad("= 1", "unexpected token '='", 0);
});
test("hidden evaluate", () => {
  assert.equal(ev("-2^2"), -4); assert.equal(ev("2^3^2"), 512); assert.equal(ev("2^-1"), 0.5); assert.equal(ev("7 % 4 * 2"), 6); assert.equal(ev("-7 % 4"), -3);
  assert.equal(ev("1 < 2"), 1); assert.equal(ev("2 <= 1"), 0); assert.equal(ev("1 == 1"), 1); assert.equal(ev("1 != 1"), 0); assert.equal(ev("3 >= 3"), 1);
  assert.equal(ev("min(4, 2, 9)"), 2); assert.equal(ev("max(4)"), 4); assert.equal(ev("sqrt(16)"), 4); assert.equal(ev("round(-2.5)"), -3); assert.equal(ev("round(2.4)"), 2); assert.equal(ev("round(-0.4)") === 0, true);
  const env = { a: 1 }; assert.equal(ev("b = a + 1", env), 2); assert.deepEqual(env, { a: 1, b: 2 }); assert.equal(ev("a = b = 7", env), 7); assert.deepEqual(env, { a: 7, b: 7 });
  const bad = (s, message) => assert.throws(() => ev(s), { name: "EvalError", message }, s);
  bad("1 % 0", "division by zero"); bad("sqrt(-1)", "domain"); bad("nope", "undefined variable: nope"); bad("nope(1)", "unknown function: nope");
  bad("abs()", "arity: abs"); bad("abs(1, 2)", "arity: abs"); bad("min()", "arity: min"); bad("sqrt(1, 2)", "arity: sqrt"); bad("round()", "arity: round");
});
test("hidden run", () => {
  const env = {};
  assert.deepEqual(run("x = 10 / 4", env), { ok: true, value: 2.5, text: "2.5" }); assert.equal(env.x, 2.5);
  assert.equal(run("0.1 + 0.2").text, "0.3"); assert.equal(run("1 / 3").text, "0.333333333333"); assert.equal(run("2 ^ 40").text, "1099511627776"); assert.equal(run("  3 * 4  ").text, "12");
  assert.deepEqual(run("1 / 0"), { ok: false, kind: "eval", message: "division by zero" });
  assert.deepEqual(run("1 $ 2"), { ok: false, kind: "parse", message: "unexpected character '$'", pos: 2 });
  assert.deepEqual(run("(1 + 2"), { ok: false, kind: "parse", message: "expected ')'", pos: 6 });
  assert.deepEqual(run("a = 1", env), { ok: true, value: 1, text: "1" }); assert.equal(run("a + x", env).text, "3.5"); assert.deepEqual(run(""), { ok: true, value: null, text: "" });
});
