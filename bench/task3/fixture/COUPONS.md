# Coupon support

Add coupons to the receipt tool. Existing behaviour without a coupon must not change except for the two new fields in `price()` (see 2). Do not edit existing tests. Only `src/` files change. All amounts are integer cents.

A coupon is `{ code, type, value, minSubtotalCents?, expires? }`, `type` is `"percent"`, `"fixed"` or `"shipping"`, `expires` is an ISO date-time string.

## 1. New `src/coupons.mjs`

`export function discountCents(subtotalCents, coupon, now)` returns an integer, at least 0 and at most `subtotalCents`.

- Checks: unknown `type`, or a `value` that is not valid for the type, throws `RangeError("invalid")`. If `expires` is set and `now` is later than it, throws `RangeError("expired")` (equal is not expired). If `minSubtotalCents` is set and `subtotalCents` is below it, throws `RangeError("minimum")` (equal is fine).
- `percent`: `value` is an integer 1 to 100; discount is `Math.floor(subtotalCents * value / 100)`.
- `fixed`: `value` is a positive integer; discount is `min(value, subtotalCents)`.
- `shipping`: `value` is ignored; discount is 0.

## 2. `src/cart.mjs`

`price(items, { coupon, now } = {})` (`now` defaults to `new Date()`). With a coupon the discount comes from `discountCents`; shipping is decided on the subtotal **after** the discount (same threshold rule), except a `shipping` coupon makes shipping 0. The result gains `discountCents` (0 without coupon) and `couponCode` (`null` without coupon). `totalCents = subtotal - discount + shipping`. Errors from the coupon propagate.

## 3. `src/format.mjs`

When `couponCode` is not null, `receiptLines` adds `Discount (CODE) -$X.XX` between the Subtotal and Shipping lines (a shipping coupon shows `-$0.00`).

## 4. `src/cli.mjs`

`main(argv, opts)` accepts `cart.json [--coupon CODE] [--coupons FILE]`. The coupons file (default `coupons.json`, read with `readFile`) is a JSON array of coupons. The code is matched case-insensitively. Unknown code: `{ code: 2, err: "unknown coupon: CODE" }` (CODE as the user typed it). A `RangeError` from the coupon: `{ code: 2, err: "coupon rejected: <message>" }`. `--coupon` without a value: `{ code: 1 }`. Pass `opts.now` through to `price`.
