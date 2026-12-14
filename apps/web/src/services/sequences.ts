import { getListSequencesQueryKey, listSequences, useListSequences } from './generated';
import { prefetch } from './query-client';
import type { ListSequences200, ListSequences200ItemsItem } from './generated/model';

// The number sequences of a company (ADR-0001): GET /companies/{companyId}/sequences through the generated
// client.
export type NumberSequence = ListSequences200ItemsItem;
export type SequenceKind = NumberSequence['kind'];
export type SequenceList = ListSequences200;

// The key starts with the company; a write refreshes everything under it.
export const sequenceKeys = {
  list: (companyId: string) => getListSequencesQueryKey(companyId),
};

// A failed load is shown at once with "Опитай пак"; the user repeats it, not the cache.
export function useSequences(companyId: string) {
  return useListSequences(companyId, { query: { retry: false } });
}

/** The start number is set: the sequence gives its next number and is never set again. */
export function isStartNumberSet(sequence: NumberSequence): boolean {
  return sequence.startNumberSetAt !== null;
}

export function prefetchSequences(companyId: string): void {
  prefetch(sequenceKeys.list(companyId), (signal) => listSequences(companyId, { signal }));
}
