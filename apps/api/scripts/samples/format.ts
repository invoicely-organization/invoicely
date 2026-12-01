// How the sample documents print their values. Only string work: the sums are given in data.ts and never computed here.

// 123456 -> "1 234,56"; 5000 -> "50,00".
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`not a non-negative amount in cents: ${cents}`);
  const digits = String(cents).padStart(3, '0');
  const euros = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${euros},${digits.slice(-2)}`;
}

// 2000 -> "20%".
export function formatRate(rateBp: number): string {
  if (rateBp % 100 !== 0) throw new Error(`the samples print whole percents only: ${rateBp}`);
  return `${rateBp / 100}%`;
}

// "2026-11-24" -> "24.11.2026".
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  if (!year || !month || !day) throw new Error(`not a YYYY-MM-DD date: ${date}`);
  return `${day}.${month}.${year}`;
}
