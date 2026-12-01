// The text of MoneyInput and DecimalInput, parsed and shown with operations on the text only: no parseFloat, no
// floating point (ADR-001 §5). A comma or a point is the decimal sign; spaces (also no-break) may split the thousands.

import { NO_BREAK_SPACE } from '../format';

// A space, a no-break space (U+00A0) and a narrow no-break space (U+202F).
const SPACE_CLASS = `[ ${NO_BREAK_SPACE}${String.fromCharCode(0x202f)}]`;

export interface DecimalText {
  readonly negative: boolean;
  /** The digits before the decimal sign, without leading zeros ("0" for zero). */
  readonly integer: string;
  /** The digits after the decimal sign, as typed ("" when there is none). */
  readonly fraction: string;
}

export type DecimalTextResult = DecimalText | 'empty' | 'invalid';

// The integer part: plain digits, or groups of three split by one space each ("1 160", "1 000 000").
const INTEGER = new RegExp(`^(?:\\d+|\\d{1,3}(?:${SPACE_CLASS}\\d{3})+)$`);
const ALL_SPACES = new RegExp(SPACE_CLASS, 'g');

export function parseDecimalText(text: string): DecimalTextResult {
  const t = text.trim();
  if (t === '') return 'empty';
  const negative = t.startsWith('-');
  const unsigned = negative ? t.slice(1).trim() : t;
  const parts = unsigned.split(/[.,]/);
  if (parts.length > 2) return 'invalid';
  const [integerPart = '', fraction = ''] = parts;
  if (!INTEGER.test(integerPart)) return 'invalid';
  if (parts.length === 2 && !/^\d+$/.test(fraction)) return 'invalid';
  const integer = integerPart.replace(ALL_SPACES, '').replace(/^0+(?=\d)/, '');
  return { negative, integer, fraction };
}

export const isZero = (d: DecimalText): boolean => /^0*$/.test(d.integer) && /^0*$/.test(d.fraction);

// The grouping of the thousands is the one of shared/format (ADR-001 §7), the same on the screen and in the fields.
export { groupThousands } from '../format';
