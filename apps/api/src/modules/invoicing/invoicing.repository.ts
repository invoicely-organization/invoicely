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

// The row of a sequence, made by the first number written in it; `id` is the id the row gets then.
async function ensureSequence(tx: CompanyTx, sequence: { id: string; kind: SequenceKind; at: Date }): Promise<void> {
  await tx.query(
    `insert into app.number_sequences (id, created_at, created_by, company_id, kind)
     values ($1, $2, $3, $4, $5)
     on conflict (company_id, kind) do nothing`,
    [sequence.id, sequence.at, tx.userId, tx.companyId, sequence.kind],
  );
}

// A write of a number that wrote no row is a broken sequence, never a quiet success: the transaction fails.
function written(rows: readonly unknown[], what: string): void {
  if (rows.length !== 1) throw new Error(`issued_numbers: ${what} wrote ${String(rows.length)} rows, not one`);
}

// The number of a document issued now, with its document: a row that is never deleted. The first one makes the row of
// its sequence; `sequenceId` is the id that row gets then.
export async function insertIssuedNumber(
  tx: CompanyTx,
  issued: { id: string; sequenceId: string; kind: SequenceKind; number: string; documentId: string; at: Date },
): Promise<void> {
  await ensureSequence(tx, { id: issued.sequenceId, kind: issued.kind, at: issued.at });
  const rows = await tx.query(
    `insert into app.issued_numbers (id, created_at, created_by, company_id, sequence_id, number, document_id, origin)
     select $1, $2, $3, s.company_id, s.id, $6::bigint, $7, 'platform'
       from app.number_sequences s where s.company_id = $4 and s.kind = $5
     returning id`,
    [issued.id, issued.at, tx.userId, tx.companyId, issued.kind, issued.number, issued.documentId],
  );
  written(rows, `the number ${issued.number} of an issued document`);
}

// The number of an issued document that is made void now: it stays in its sequence as void, with the reason, who and
// when (ADR-0001).
export async function voidIssuedNumber(tx: CompanyTx, voided: { documentId: string; reason: string; at: Date }): Promise<void> {
  const rows = await tx.query(
    `update app.issued_numbers set status = 'void', void_reason = $3, voided_by = $4, voided_at = $5
      where company_id = $1 and document_id = $2 and status = 'issued'
      returning id`,
    [tx.companyId, voided.documentId, voided.reason, tx.userId, voided.at],
  );
  written(rows, `the voiding of the number of the document ${voided.documentId}`);
}

// A number made void without ever being issued, with the void invoice that fills its gap (ADR-0001): the reason, who
// and when. The row of the sequence is made when the company has issued nothing yet.
export async function insertVoidedNumber(
  tx: CompanyTx,
  voided: { id: string; sequenceId: string; kind: SequenceKind; number: string; documentId: string; reason: string; at: Date },
): Promise<void> {
  await ensureSequence(tx, { id: voided.sequenceId, kind: voided.kind, at: voided.at });
  const rows = await tx.query(
    `insert into app.issued_numbers
       (id, created_at, created_by, company_id, sequence_id, number, document_id, origin, status, void_reason, voided_by, voided_at)
     select $1, $2, $3, s.company_id, s.id, $6::bigint, $7, 'platform', 'void', $8, $3, $2
       from app.number_sequences s where s.company_id = $4 and s.kind = $5
     returning id`,
    [voided.id, voided.at, tx.userId, tx.companyId, voided.kind, voided.number, voided.documentId, voided.reason],
  );
  written(rows, `the void number ${voided.number}`);
}
