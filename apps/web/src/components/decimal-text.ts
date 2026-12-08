// DecimalInput's text and the value for the API (ADR-003 §1: numeric(18,4)): "2,5" gives "2.5", "1 000" gives "1000";
// "2.5" is shown as "2,5".
import { groupThousands } from '../helpers/number';
import { isZero, parseDecimalText } from './number-text';

export type DecimalValueResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'value'; readonly value: string }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'too-many-decimals' }
  | { readonly kind: 'negative' }
  | { readonly kind: 'too-large' };

const MAX_DECIMALS = 4;
const MAX_INTEGER_DIGITS = 14; // numeric(18,4)

export function parseDecimalValue(text: string, allowNegative: boolean): DecimalValueResult {
  const d = parseDecimalText(text);
  if (d === 'empty') return { kind: 'empty' };
  if (d === 'invalid') return { kind: 'invalid' };
  if (d.fraction.length > MAX_DECIMALS) return { kind: 'too-many-decimals' };
  if (d.integer.length > MAX_INTEGER_DIGITS) return { kind: 'too-large' };
  if (isZero(d)) return { kind: 'value', value: '0' };
  if (d.negative && !allowNegative) return { kind: 'negative' };
  const fraction = d.fraction.replace(/0+$/, '');
  return { kind: 'value', value: `${d.negative ? '-' : ''}${d.integer}${fraction === '' ? '' : `.${fraction}`}` };
}

/** The value "1000.5" as the text of the field, "1 000,5". A value that is not a number is shown as it is. */
export function formatDecimalText(value: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (m === null) return value;
  const fraction = m[3] ?? '';
  return `${m[1] ?? ''}${groupThousands(m[2] ?? '')}${fraction === '' ? '' : `,${fraction}`}`;
}
