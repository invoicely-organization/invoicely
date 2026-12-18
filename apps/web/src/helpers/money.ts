// A sum of integer cents as text (ADR-0006): 116000 EUR is "1 160,00 €", 100000 USD "1 000,00 USD".
// The one place of the frontend that works on sums: on the digits of their text, never with arithmetic, parseFloat or
// toFixed. The thousands, the space before the sign and the minus follow the Bulgarian format.
import { groupThousands, NO_BREAK_SPACE } from './number';

// The sign of the euro after the sum; any other currency shows its code ("USD").
const EURO = 'EUR';
const EURO_SIGN = '€';

function checkCents(cents: number): void {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`not an integer number of cents: ${String(cents)}`);
}

/** The sum without its currency, for a column whose header names it („Сума, €“): "1 160,00". */
export function formatMoneyAmount(cents: number): string {
  checkCents(cents);
  const text = String(cents);
  const negative = text.startsWith('-');
  const digits = (negative ? text.slice(1) : text).padStart(3, '0');
  return `${negative ? '-' : ''}${groupThousands(digits.slice(0, -2))},${digits.slice(-2)}`;
}

/**
 * The sum with its currency: "1 160,00 €", "-200,00 €", "1 000,00 USD". Without a currency (an expense whose currency
 * nobody read or chose yet) the sum alone: no sign is assumed.
 */
export function formatMoney(cents: number, currency: string | null): string {
  if (currency === null) return formatMoneyAmount(cents);
  return `${formatMoneyAmount(cents)}${NO_BREAK_SPACE}${currency === EURO ? EURO_SIGN : currency}`;
}

// The price of one unit as the api gives it: a decimal text with up to 4 places after the point ("100", "0.1234").
const UNIT_PRICE = /^(\d+)(?:\.(\d+))?$/;
const MIN_PRICE_DECIMALS = 2;

// The whole part and the places after the point of a price of a unit, at least two of them; null for another text.
function unitPriceParts(price: string): { readonly whole: string; readonly decimals: string } | null {
  const match = UNIT_PRICE.exec(price);
  if (match === null) return null;
  return { whole: match[1] ?? '', decimals: (match[2] ?? '').padEnd(MIN_PRICE_DECIMALS, '0') };
}

/**
 * The price of one unit, in euro unless another currency is given: "100" is "100,00 €", "0.1234" "0,1234 €", "70" in
 * USD "70,00 USD". At least two places, never rounded.
 */
export function formatUnitPrice(price: string, currency: string = EURO): string {
  const parts = unitPriceParts(price);
  if (parts === null) throw new RangeError(`not a price of a unit: ${price}`);
  return `${groupThousands(parts.whole)},${parts.decimals}${NO_BREAK_SPACE}${currency === EURO ? EURO_SIGN : currency}`;
}

/** The price of one unit as its field shows it, a decimal text with the cents: "200" is "200.00", "0.125" stays. */
export function unitPriceWithCents(price: string): string {
  const parts = unitPriceParts(price);
  return parts === null ? price : `${parts.whole}.${parts.decimals}`;
}
