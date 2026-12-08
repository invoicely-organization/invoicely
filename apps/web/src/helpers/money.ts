// A sum of integer cents as text (ADR-001 §5, §7; INV-109 К1): 116000 EUR is "1 160,00 €", 100000 USD "1 000,00 USD".
// The one place of the frontend that works on sums: on the digits of their text, never with arithmetic, parseFloat or
// toFixed. The thousands, the space before the sign and the minus are the ones of ADR-001 §7.
import { groupThousands, NO_BREAK_SPACE } from './number';

// The sign of the euro after the sum; any other currency shows its code ("USD").
const EURO = 'EUR';
const EURO_SIGN = '€';

function checkCents(cents: number): void {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`not an integer number of cents: ${String(cents)}`);
}

/** The sum without its currency, for a column whose header names it (ADR-001 §7 "В колона „Сума, €“"): "1 160,00". */
export function formatMoneyAmount(cents: number): string {
  checkCents(cents);
  const text = String(cents);
  const negative = text.startsWith('-');
  const digits = (negative ? text.slice(1) : text).padStart(3, '0');
  return `${negative ? '-' : ''}${groupThousands(digits.slice(0, -2))},${digits.slice(-2)}`;
}

/** The sum with its currency: "1 160,00 €", "-200,00 €", "1 000,00 USD". */
export function formatMoney(cents: number, currency: string): string {
  return `${formatMoneyAmount(cents)}${NO_BREAK_SPACE}${currency === EURO ? EURO_SIGN : currency}`;
}
