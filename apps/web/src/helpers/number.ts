// The digits of a number as text on the screen (ADR-001 §7 "Формат на български"): the thousands split by a no-break
// space, also at 4 digits. Operations on the text only, never on a float.

/** The no-break space (U+00A0): between the thousands and before the sign of the currency. */
export const NO_BREAK_SPACE = String.fromCharCode(0xa0);

/** "1160" as "1 160" with no-break spaces, also at 4 digits (ADR-001 §7). */
export function groupThousands(integer: string): string {
  const groups: string[] = [];
  for (let end = integer.length; end > 0; end -= 3) groups.unshift(integer.slice(Math.max(0, end - 3), end));
  return groups.join(NO_BREAK_SPACE);
}
