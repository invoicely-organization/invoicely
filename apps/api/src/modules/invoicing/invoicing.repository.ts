import type { SequenceKind } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';

// The queries of module invoicing on its tables number_sequences and issued_numbers, private to the module. RLS shows
// the rows of the company of the transaction only, and only to a user with an access to it; every query also names the
// company. A sequence has no counter (ADR-0001): the number of a document is on the document from its draft on, and
// here is kept every number that was issued.

// Every taking and changing of a number of one sequence waits here for the one before it, until the end of its
// transaction: of two new drafts at once the second reads the number of the first, and no number comes in between
// while the order of the dates is checked. The sequence may have no row yet, so there is no row to lock.
export async function lockSequence(tx: CompanyTx, kind: SequenceKind): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.number_sequence:' || $1 || ':' || $2, 0))", [tx.companyId, kind]);
}

// The number of a document issued now, with its document: a row that is never deleted. The first one makes the row of
// its sequence; `sequenceId` is the id that row gets then.
export async function insertIssuedNumber(
  tx: CompanyTx,
  issued: { id: string; sequenceId: string; kind: SequenceKind; number: string; documentId: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.number_sequences (id, created_at, created_by, company_id, kind)
     values ($1, $2, $3, $4, $5)
     on conflict (company_id, kind) do nothing`,
    [issued.sequenceId, issued.at, tx.userId, tx.companyId, issued.kind],
  );
  await tx.query(
    `insert into app.issued_numbers (id, created_at, created_by, company_id, sequence_id, number, document_id, origin)
     select $1, $2, $3, s.company_id, s.id, $6::bigint, $7, 'platform'
       from app.number_sequences s where s.company_id = $4 and s.kind = $5`,
    [issued.id, issued.at, tx.userId, tx.companyId, issued.kind, issued.number, issued.documentId],
  );
}

// A number made void without ever being issued, with the void invoice that fills its gap (ADR-0001): the reason, who
// and when. The row of the sequence is made when the company has issued nothing yet.
export async function insertVoidedNumber(
  tx: CompanyTx,
  voided: { id: string; sequenceId: string; kind: SequenceKind; number: string; documentId: string; reason: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.number_sequences (id, created_at, created_by, company_id, kind)
     values ($1, $2, $3, $4, $5)
     on conflict (company_id, kind) do nothing`,
    [voided.sequenceId, voided.at, tx.userId, tx.companyId, voided.kind],
  );
  await tx.query(
    `insert into app.issued_numbers
       (id, created_at, created_by, company_id, sequence_id, number, document_id, origin, status, void_reason, voided_by, voided_at)
     select $1, $2, $3, s.company_id, s.id, $6::bigint, $7, 'platform', 'void', $8, $3, $2
       from app.number_sequences s where s.company_id = $4 and s.kind = $5`,
    [voided.id, voided.at, tx.userId, tx.companyId, voided.kind, voided.number, voided.documentId, voided.reason],
  );
}
