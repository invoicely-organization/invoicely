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
// one (`latest` is its last day, null when it is empty), or it was loaded with success in the last minutes. Only then
// is a rate given, so a document never takes an old rate because the api has just woken up.
export function knowsRatesUpTo(date: string, latest: string | null, memory: LoadMemory, now: number): boolean {
  if (latest !== null && latest >= date) return true;
  return memory.loadedAt !== null && now - memory.loadedAt < FRESH_MS;
}

// Whether a request that needs the rates up to `date` tries a load first: the table is not known to reach the date,
// and no load failed in the last minutes.
export function shouldLoad(date: string, latest: string | null, memory: LoadMemory, now: number): boolean {
  if (knowsRatesUpTo(date, latest, memory, now)) return false;
  return memory.failedAt === null || now - memory.failedAt >= FAILED_LOAD_REMEMBERED_MS;
}
