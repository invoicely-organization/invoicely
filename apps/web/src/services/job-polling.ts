// The polling of a long operation (ADR-001 §11 "Фонови задачи (202)"): GET /companies/{companyId}/jobs/{jobId} every
// 1 s the first 10 s, then every 3 s up to 2 minutes, then every 10 s, and no more once it is `succeeded` or `failed`.
// The time is counted in reads, not by the clock: the first 10 reads 1 s apart, the next 37 (110 s) 3 s apart.
// TanStack Query does not ask while the tab is hidden and goes on when it is back.

const FAST_READS = 10;
const SLOW_READS = FAST_READS + 37;

export const JOB_DONE_STATUSES: readonly string[] = ['succeeded', 'failed'];

// The `refetchInterval` of a job query: the pause before the next read, or false when the job is done.
export function jobPollInterval(status: string | undefined, reads: number): number | false {
  if (status !== undefined && JOB_DONE_STATUSES.includes(status)) return false;
  if (reads < FAST_READS) return 1_000;
  if (reads < SLOW_READS) return 3_000;
  return 10_000;
}
