import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError } from '../helpers/api-error';

const MAX_RETRIES = 2;

// ADR-001 §4 and §13: what the browser already has is shown at once and counts as fresh for a minute; it is kept for
// 30 minutes after its screen is left, so a screen opened again shows its data with no skeleton. The chart of accounts
// and the reference lists change rarely: fresh for an hour. The user and his workspace are read once and change only
// through a write of this browser, which marks them old itself.
export const FRESH_MS = 60_000;
export const KEEP_MS = 30 * 60_000;
export const REFERENCE_FRESH_MS = 60 * 60_000;
export const READ_ONCE = Infinity;

// A request is retried only when it may pass the second time: a network error or a 5xx, never a 4xx answer.
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

// The one cache of the app (ADR-001 §4: no global store; the state is in the cache, the address and the component).
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // Back in the window, only what is older than its freshness is asked again (refetchOnWindowFocus).
      queries: { retry: shouldRetry, refetchOnWindowFocus: true, staleTime: FRESH_MS, gcTime: KEEP_MS },
      // A write is never repeated by the cache; the user repeats it with the same Idempotency-Key (useIntent).
      mutations: { retry: false },
    },
  });
}

// The cache of the running app. The router asks it for the data of a screen when its link is pointed at (prefetch).
export const queryClient = createQueryClient();

// Brings the data of a key into the cache ahead of its screen; nothing is asked while the cache has it fresh. A failure
// is left for the screen, which asks again and shows it.
// A list that is fresh longer than the default (the chart, the reference lists) gives its freshness, else a link
// pointed at would ask it again after a minute.
export function prefetch<T>(queryKey: QueryKey, read: (signal: AbortSignal) => Promise<T>, staleTime: number = FRESH_MS): void {
  void queryClient.prefetchQuery({ queryKey, queryFn: ({ signal }) => read(signal), retry: false, staleTime });
}
