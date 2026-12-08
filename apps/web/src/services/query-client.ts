import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../helpers/api-error';

const MAX_RETRIES = 2;

// A request is retried only when it may pass the second time: a network error or a 5xx, never a 4xx answer.
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

// The one cache of the app (ADR-001 §4: no global store; the state is in the cache, the address and the component).
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: true },
      // A write is never repeated by the cache; the user repeats it with the same Idempotency-Key (useIntent).
      mutations: { retry: false },
    },
  });
}
