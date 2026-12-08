import type { QueryKey } from '@tanstack/react-query';

// A list that comes page after page by a cursor (ADR-002 §8; ADR-001 §15: the next page near the end of the list): the
// options of its infinite query, for the screen (useInfiniteQuery) and for the prefetch of its route.
export function cursorPagesOptions<TPage extends { readonly nextCursor: string | null }, TKey extends QueryKey>(
  queryKey: TKey,
  read: (cursor: string | null, signal: AbortSignal) => Promise<TPage>,
) {
  return {
    queryKey,
    queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: string | null }) => read(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last: TPage) => last.nextCursor,
    // A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
    retry: false,
  };
}
