import { test } from "node:test";
import assert from "node:assert/strict";
import { discountCents } from "./src/coupons.mjs";
import { price } from "./src/cart.mjs";
import { receiptLines } from "./src/format.mjs";
import { main } from "./src/cli.mjs";

const NOW = new Date("2026-06-01T00:00:00Z");
const pct = (value, extra = {}) => ({ code: "P", type: "percent", value, ...extra });
test("hidden: rounding and bounds", () => {
  assert.equal(discountCents(999, pct(10), NOW), 99);
  assert.equal(discountCents(999, pct(100), NOW), 999);
  assert.equal(discountCents(0, pct(50), NOW), 0);
  assert.equal(discountCents(250, { code: "F", type: "fixed", value: 1000 }, NOW), 250);
});
test("hidden: boundaries", () => {
  assert.equal(discountCents(1000, pct(10, { expires: "2026-06-01T00:00:00Z" }), NOW), 100);
  assert.equal(discountCents(1000, pct(10, { minSubtotalCents: 1000 }), NOW), 100);
  assert.throws(() => discountCents(999, pct(10, { minSubtotalCents: 1000 }), NOW), { message: "minimum" });
  assert.throws(() => discountCents(1000, pct(10, { expires: "2026-05-31T23:59:59Z" }), NOW), { message: "expired" });
});
test("hidden: invalid values", () => {
  for (const c of [pct(101), pct(1.5), pct(-5), { code: "F", type: "fixed", value: 0 }, { code: "F", type: "fixed", value: 2.5 }, { code: "F", type: "fixed", value: -1 }]) {
    assert.throws(() => discountCents(1000, c, NOW), { name: "RangeError", message: "invalid" });
  }
  assert.equal(discountCents(1000, { code: "S", type: "shipping", value: "ignored" }, NOW), 0);
});
test("hidden: shipping uses the discounted subtotal", () => {
  const items = [{ name: "a", priceCents: 5200, qty: 1 }];
  const r = price(items, { coupon: { code: "F", type: "fixed", value: 300 }, now: NOW });
  assert.deepEqual([r.subtotalCents, r.discountCents, r.shippingCents, r.totalCents], [5200, 300, 500, 5400]);
  const s = price([{ name: "a", priceCents: 1000, qty: 1 }], { coupon: { code: "S", type: "shipping", value: 0 }, now: NOW });
  assert.deepEqual([s.shippingCents, s.totalCents, s.discountCents], [0, 1000, 0]);
  const e = price(items, { coupon: pct(100), now: NOW });
  assert.deepEqual([e.totalCents, e.shippingCents], [500, 500]);
  assert.throws(() => price(items, { coupon: pct(0), now: NOW }), RangeError);
});
test("hidden: no-coupon result is unchanged", () => {
  const r = price([{ name: "a", priceCents: 1000, qty: 2 }]);
  assert.deepEqual(r, { items: [{ name: "a", priceCents: 1000, qty: 2 }], subtotalCents: 2000, shippingCents: 500, totalCents: 2500, discountCents: 0, couponCode: null });
  assert.ok(!receiptLines(r).some((l) => l.startsWith("Discount")));
});
test("hidden: shipping coupon line", () => {
  const items = [{ name: "a", priceCents: 1000, qty: 1 }];
  const lines = receiptLines(price(items, { coupon: { code: "SHIP", type: "shipping", value: 0 }, now: NOW }));
  assert.deepEqual(lines.slice(-4), ["Subtotal $10.00", "Discount (SHIP) -$0.00", "Shipping $0.00", "Total $10.00"]);
});
test("hidden: cli options", () => {
  const files = { "c.json": JSON.stringify([{ name: "a", priceCents: 2000, qty: 1 }]), "my.json": JSON.stringify([{ code: "Zed", type: "percent", value: 50 }]) };
  const read = (p) => files[p] ?? (() => { throw new Error(`no ${p}`); })();
  const r = main(["c.json", "--coupons", "my.json", "--coupon", "ZED"], { now: NOW, readFile: read });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes("Discount (Zed) -$10.00"));
  assert.equal(r.out.at(-1), "Total $15.00");
  assert.equal(main(["c.json", "--coupon"], { now: NOW, readFile: read }).code, 1);
  assert.equal(main(["c.json", "--coupon", "zed", "--coupons", "my.json"], { now: NOW, readFile: read }).code, 0);
  assert.deepEqual(main(["c.json", "--coupon", "Q", "--coupons", "my.json"], { now: NOW, readFile: read }), { code: 2, out: [], err: "unknown coupon: Q" });
  const plain = main(["c.json"], { now: NOW, readFile: read });
  assert.equal(plain.out.at(-1), "Total $25.00");
});
