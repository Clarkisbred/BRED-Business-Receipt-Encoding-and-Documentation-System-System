import { Decimal } from 'decimal.js';

export function decimalOrZero(value: number | string): Decimal {
  const text = String(value ?? '').trim();
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? new Decimal(text) : new Decimal(0);
}

export function receiptSubtotal(items: { quantity: number | string; unit_price: number | string }[]): Decimal {
  return items.reduce(
    (sum, item) => sum.plus(decimalOrZero(item.quantity)
      .mul(decimalOrZero(item.unit_price)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)),
    new Decimal(0),
  ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function receiptTotal(
  subtotal: Decimal,
  discount: number | string,
  vat: number | string,
  charges: number | string,
): Decimal {
  return subtotal
    .minus(decimalOrZero(discount))
    .plus(decimalOrZero(vat))
    .plus(decimalOrZero(charges))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function receiptEwt(
  total: Decimal,
  vat: number | string,
  rate: number | string,
  vatRegistered: boolean,
): Decimal {
  const base = vatRegistered ? Decimal.max(total.minus(decimalOrZero(vat)), 0) : total;
  return base.mul(decimalOrZero(rate)).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function formatPeso(value: number | string | Decimal): string {
  const amount = (value instanceof Decimal ? value : decimalOrZero(value)).toNumber();
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(amount);
}
