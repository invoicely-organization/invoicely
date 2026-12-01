// The ЕИК (BULSTAT) and the Bulgarian VAT number built from it (INV-82; moved here by INV-132, so the web, the api and
// the schemas of the contract check one way). packages/domain/vat calls these; there is no second check.

// The 9 digits of a company's ЕИК (BULSTAT), or 13 for a branch: the first 9 are the company's own.
export const EIK_FORMAT = /^\d{9}(\d{4})?$/;

// The weighted sum mod 11 with the first weights; a remainder of 10 is tried again with the second weights, and a
// remainder of 10 there gives the check digit 0.
function checkDigit(digits: readonly number[], first: readonly number[], second: readonly number[]): number {
  const sum = (weights: readonly number[]): number =>
    weights.reduce((acc, w, i) => acc + w * (digits[i] ?? 0), 0) % 11;
  const a = sum(first);
  if (a !== 10) return a;
  const b = sum(second);
  return b === 10 ? 0 : b;
}

// Whether `eik` is an ЕИК of 9 or 13 digits with the right check digits (the 9th, and for 13 digits also the 13th).
// Example: 175074752 is valid, 175074753 is not.
export function isValidEik(eik: string): boolean {
  if (!EIK_FORMAT.test(eik)) return false;
  const d = [...eik].map(Number);
  if (checkDigit(d, [1, 2, 3, 4, 5, 6, 7, 8], [3, 4, 5, 6, 7, 8, 9, 10]) !== d[8]) return false;
  if (d.length === 9) return true;
  return checkDigit(d.slice(8, 12), [2, 7, 3, 5], [4, 9, 5, 7]) === d[12];
}

// The Bulgarian VAT number of a company registered for VAT: BG plus its ЕИК (BG175074752; the sign "BG" before the
// number: ЗДДС чл. 94, ал. 2, lex.bg, read on 01.12.2026).
export function vatNumberOf(eik: string): string {
  return `BG${eik}`;
}
