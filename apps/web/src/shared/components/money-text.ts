// MoneyInput's text and integer euro cents, with operations on the text only (ADR-001 §5): "1 160,5" and "1160.50"
// give 116050; 116050 is shown as "1 160,50".
import { groupThousands, isZero, parseDecimalText } from './number-text';

export type MoneyTextResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'cents'; readonly cents: number }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'negative' }
  | { readonly kind: 'too-large' };

// Up to 13 digits of euro and 2 of cents stay a safe integer.
const MAX_INTEGER_DIGITS = 13;

export function parseMoneyText(text: string, allowNegative: boolean): MoneyTextResult {
  const d = parseDecimalText(text);
  if (d === 'empty') return { kind: 'empty' };
  if (d === 'invalid' || d.fraction.length > 2) return { kind: 'invalid' };
  if (d.integer.length > MAX_INTEGER_DIGITS) return { kind: 'too-large' };
  if (isZero(d)) return { kind: 'cents', cents: 0 };
  if (d.negative && !allowNegative) return { kind: 'negative' };
  const digits = `${d.integer}${d.fraction.padEnd(2, '0')}`.replace(/^0+(?=\d)/, '');
  return { kind: 'cents', cents: Number.parseInt(`${d.negative ? '-' : ''}${digits}`, 10) };
}

/** Integer cents as the text of the field: 116050 is "1 160,50", -5 is "-0,05", 0 is "0,00". */
export function formatMoneyText(cents: number): string {
  const text = String(cents);
  const negative = text.startsWith('-');
  const digits = (negative ? text.slice(1) : text).padStart(3, '0');
  return `${negative ? '-' : ''}${groupThousands(digits.slice(0, -2))},${digits.slice(-2)}`;
}
