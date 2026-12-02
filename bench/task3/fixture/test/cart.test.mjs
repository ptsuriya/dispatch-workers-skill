import { test } from "node:test";
import assert from "node:assert/strict";
import { price, subtotal, shipping } from "../src/cart.mjs";
import { receiptLines } from "../src/format.mjs";
import { main } from "../src/cli.mjs";

const items = [{ name: "pen", priceCents: 250, qty: 4 }, { name: "book", priceCents: 1200, qty: 1 }];
test("subtotal and shipping", () => {
  assert.equal(subtotal(items), 2200);
  assert.equal(shipping(4999), 500);
  assert.equal(shipping(5000), 0);
});
test("price without coupon", () => {
  const r = price(items);
  assert.equal(r.totalCents, 2700);
});
test("receipt lines", () => {
  assert.deepEqual(receiptLines(price(items)).slice(-3), ["Subtotal $22.00", "Shipping $5.00", "Total $27.00"]);
});
test("cli prints a receipt", () => {
  const r = main(["cart.json"], { readFile: () => JSON.stringify(items) });
  assert.equal(r.code, 0);
  assert.equal(r.out.at(-1), "Total $27.00");
  assert.equal(main([]).code, 1);
});
