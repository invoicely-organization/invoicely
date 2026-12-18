// The first day rates are kept for. A tax event of 2025 takes the last rate the ECB published by its day (ЗДДС чл. 26,
// ал. 6 in force until 31.12.2025), and 1.1.2025 takes the one of 31.12.2024: the table starts a month before, which
// the look-back of two weeks (fx.repository) never passes. The rates of 2025 turn a foreign sum into leva, and the
// leva into euro by the fixed rate (expenseEuro of packages/domain).
export const FX_RATES_SINCE = '2024-12-01';

// The ECB publishes on every working day, so a table loaded from FX_RATES_SINCE has a rate in the week after it.
const FIRST_WEEK_ENDS = '2024-12-08';

// The first and the last day the table has rates for; both null for an empty table.
export interface TableSpan {
  readonly earliest: string | null;
  readonly latest: string | null;
}

// Whether the table holds the rates from FX_RATES_SINCE on. A table filled when rates were kept from a later day (from
// 1.1.2026 until 18.12.2026) does not, and its first load fills the days before.
export function reachesBack(earliest: string | null): boolean {
  return earliest !== null && earliest < FIRST_WEEK_ENDS;
}

// What this process remembers of its loads of the rates of the ECB, in ms: the last one that succeeded and the last
// one that failed; null before the first.
export interface LoadMemory {
  readonly loadedAt: number | null;
  readonly failedAt: number | null;
}

// How long after a load the table counts as holding everything the ECB has published. The ECB publishes once a
// working day, at around 16:00 CET, and lets its files be cached for 5 minutes.
export const FRESH_MS = 10 * 60 * 1000;

// How long after a failed load no request tries again: while the ECB is down the requests say that the rate is missing
// at once. The job fx.rates is not held by this: it tries by its own schedule.
export const FAILED_LOAD_REMEMBERED_MS = 5 * 60 * 1000;

// Whether the table is known to hold everything published up to the day `date`: it has a rate of that day or a later
// one, and one of that day or an earlier one unless it reaches back to FX_RATES_SINCE; or it was loaded with success in
// the last minutes. Only then is a rate given, so a document never takes an old rate because the api has just woken
// up, nor misses one of 2025 because the table was filled from a later day.
export function knowsRatesUpTo(date: string, table: TableSpan, memory: LoadMemory, now: number): boolean {
  const { earliest, latest } = table;
  if (latest !== null && latest >= date && earliest !== null && (earliest <= date || reachesBack(earliest))) return true;
  return memory.loadedAt !== null && now - memory.loadedAt < FRESH_MS;
}

// Whether a request that needs the rates up to `date` tries a load first: the table is not known to reach the date,
// and no load failed in the last minutes.
export function shouldLoad(date: string, table: TableSpan, memory: LoadMemory, now: number): boolean {
  if (knowsRatesUpTo(date, table, memory, now)) return false;
  return memory.failedAt === null || now - memory.failedAt >= FAILED_LOAD_REMEMBERED_MS;
}
