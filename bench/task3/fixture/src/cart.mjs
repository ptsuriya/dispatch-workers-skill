export const SHIPPING_CENTS = 500;
export const FREE_SHIPPING_FROM = 5000;

export const subtotal = (items) => items.reduce((sum, i) => sum + i.priceCents * i.qty, 0);
export const shipping = (subtotalCents) => (subtotalCents >= FREE_SHIPPING_FROM ? 0 : SHIPPING_CENTS);

export function price(items) {
  const s = subtotal(items);
  const sh = shipping(s);
  return { items, subtotalCents: s, shippingCents: sh, totalCents: s + sh };
}
