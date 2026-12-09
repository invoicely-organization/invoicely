// How the sample documents print their values. Only string work: the sums are given in data.ts and never computed here.
// A sum and a rate are printed by packages/domain (`formatCents`, `formatRateBp`), as the PDF of an issued invoice does.

// "2026-11-24" -> "24.11.2026".
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  if (!year || !month || !day) throw new Error(`not a YYYY-MM-DD date: ${date}`);
  return `${day}.${month}.${year}`;
}
