export const money = (cents) => `$${(cents / 100).toFixed(2)}`;

export function receiptLines(r) {
  return [
    ...r.items.map((i) => `${i.qty} x ${i.name} ${money(i.priceCents * i.qty)}`),
    `Subtotal ${money(r.subtotalCents)}`,
    `Shipping ${money(r.shippingCents)}`,
    `Total ${money(r.totalCents)}`,
  ];
}
