import { test } from "node:test";
import assert from "node:assert/strict";
import { discountCents } from "../src/coupons.mjs";
import { price } from "../src/cart.mjs";
import { receiptLines } from "../src/format.mjs";
import { main } from "../src/cli.mjs";

const NOW = new Date("2026-06-01T00:00:00Z");
const items = [{ name: "lamp", priceCents: 6000, qty: 1 }];
const coupons = [
  { code: "TEN", type: "percent", value: 10 },
  { code: "FIVE", type: "fixed", value: 500 },
  { code: "SHIP", type: "shipping", value: 0 },
  { code: "OLD", type: "percent", value: 10, expires: "2026-01-01T00:00:00Z" },
];
const read = (p) => (p === "cart.json" ? JSON.stringify([{ name: "pen", priceCents: 250, qty: 4 }]) : JSON.stringify(coupons));

test("percent and fixed", () => {
  assert.equal(discountCents(1999, coupons[0], NOW), 199);
  assert.equal(discountCents(300, coupons[1], NOW), 300);
  assert.equal(discountCents(1000, coupons[2], NOW), 0);
});
test("rejections", () => {
  assert.throws(() => discountCents(1000, coupons[3], NOW), { name: "RangeError", message: "expired" });
  assert.throws(() => discountCents(1000, { code: "X", type: "percent", value: 10, minSubtotalCents: 2000 }, NOW), { name: "RangeError", message: "minimum" });
  assert.throws(() => discountCents(1000, { code: "X", type: "percent", value: 0 }, NOW), { name: "RangeError", message: "invalid" });
  assert.throws(() => discountCents(1000, { code: "X", type: "bogus", value: 1 }, NOW), { name: "RangeError", message: "invalid" });
});
test("price with coupon", () => {
  const r = price(items, { coupon: coupons[0], now: NOW });
  assert.deepEqual([r.discountCents, r.shippingCents, r.totalCents, r.couponCode], [600, 0, 5400, "TEN"]);
  assert.deepEqual([price(items).discountCents, price(items).couponCode], [0, null]);
});
test("receipt shows the discount", () => {
  const lines = receiptLines(price(items, { coupon: coupons[0], now: NOW }));
  assert.ok(lines.indexOf("Discount (TEN) -$6.00") === lines.indexOf("Subtotal $60.00") + 1);
});
test("cli coupon flow", () => {
  const ok = main(["cart.json", "--coupon", "five"], { now: NOW, readFile: read });
  assert.equal(ok.code, 0);
  assert.ok(ok.out.includes("Discount (FIVE) -$5.00"));
  assert.deepEqual(main(["cart.json", "--coupon", "nope"], { now: NOW, readFile: read }), { code: 2, out: [], err: "unknown coupon: nope" });
  assert.equal(main(["cart.json", "--coupon", "OLD"], { now: NOW, readFile: read }).err, "coupon rejected: expired");
});
