import type { NumberSequence, SequenceKind } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';
import { documentsQueries } from '../documents/index.js';
import { type SequenceRow, findLargestIssued, findSequence } from './invoicing.repository.js';

// The read-only queries of module invoicing for other modules (ADR-011): ready objects, not rows of its tables. The
// company is the one of the transaction.

// A number is 10 digits with leading zeros (ADR-009 §1; the default of number_sequences.width).
const SEQUENCE_WIDTH = 10;
const FIRST_NUMBER = '1'.padStart(SEQUENCE_WIDTH, '0');
// A sequence with no row has no change yet: the versions of the contract start at 1 (INV-160).
const FIRST_VERSION = 1;

// The sequence `kind` as the contract gives it (INV-160 "Поредицата в отговора"), from its row and the date of issue
// of the document of its last number (INV-226 К18); a sequence with no row has no start number and knows no number, so
// the suggestion is the first number (ADR-009 §4).
export function sequenceOf(kind: SequenceKind, row: SequenceRow | null, lastIssueDate: string | null): NumberSequence {
  if (row === null) {
    return {
      kind,
      startNumberSetAt: null,
      lastNumber: null,
      lastIssueDate: null,
      nextNumber: null,
      suggestedStartNumber: FIRST_NUMBER,
      version: FIRST_VERSION,
    };
  }
  const set = row.startNumberSetAt !== null;
  return {
    kind,
    startNumberSetAt: row.startNumberSetAt?.toISOString() ?? null,
    lastNumber: row.largestKnown,
    lastIssueDate,
    nextNumber: set ? row.afterCounter : null,
    suggestedStartNumber: set ? null : row.afterLargestKnown,
    version: row.version,
  };
}

// The sequence `kind` of the company: whether its start number is set and which number comes next.
export async function getSequence(tx: CompanyTx, kind: SequenceKind): Promise<NumberSequence> {
  return readSequence(tx, kind, await findSequence(tx, kind));
}

// The sequence of the row `row` with the date of issue of its last number, which module documents owns (ADR-011).
export async function readSequence(tx: CompanyTx, kind: SequenceKind, row: SequenceRow | null): Promise<NumberSequence> {
  const documentId = row?.largestKnownDocumentId ?? null;
  return sequenceOf(kind, row, documentId === null ? null : await documentsQueries.getIssueDate(tx, documentId));
}

// The largest number of a sequence, for the check of the order of the dates (ADR-009 §7). The date is of its document,
// which module documents owns: the issuing reads it by `documentId` (null for a number with no document here).
export interface LastIssuedNumber {
  readonly number: string;
  readonly documentId: string | null;
}

// Null when the sequence knows no number.
export async function lastIssued(tx: CompanyTx, kind: SequenceKind): Promise<LastIssuedNumber | null> {
  return findLargestIssued(tx, kind);
}
