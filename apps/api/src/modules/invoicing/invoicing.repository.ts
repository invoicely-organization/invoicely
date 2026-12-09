import type { SequenceKind } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';

// The queries of module invoicing on its tables number_sequences and issued_numbers (INV-162; ADR-009; ADR-011),
// private to the module. RLS shows the rows of the company of the transaction only, and only to a user with an access
// to it; every query also names the company (ADR-002 §5). A number is a whole number in the database and text with
// leading zeros outside it, made here by the width of its sequence (ADR-009 §1).

// A sequence as stored, with the numbers its answer needs.
export interface SequenceRow {
  readonly id: string;
  readonly kind: SequenceKind;
  readonly version: number;
  readonly startNumberSetAt: Date | null;
  // The number after the counter: what the next document gets once the start number is set.
  readonly afterCounter: string;
  // The largest number of the sequence in issued_numbers; null when it knows none.
  readonly largestKnown: string | null;
  // The document of the largest number; null when it knows none or the number has no document here (INV-226 К18).
  readonly largestKnownDocumentId: string | null;
  // The number after the largest known one; the first number when it knows none.
  readonly afterLargestKnown: string;
}

const SELECT = `select s.id::text as id, s.kind, s.version, s.start_number_set_at as "startNumberSetAt",
    lpad((s.last_number + 1)::text, s.width, '0') as "afterCounter",
    lpad(m.number::text, s.width, '0') as "largestKnown", m.document_id::text as "largestKnownDocumentId",
    lpad((coalesce(m.number, 0) + 1)::text, s.width, '0') as "afterLargestKnown"
  from app.number_sequences s
  left join lateral (
    select i.number, i.document_id from app.issued_numbers i
     where i.company_id = s.company_id and i.sequence_id = s.id
     order by i.number desc limit 1
  ) m on true`;

// The setting of the start number of one sequence waits here for the one before it, until the end of its transaction:
// of two at the same time the second sees the number the first one set (INV-162 К3). The sequence may have no row yet,
// so there is no row to lock.
export async function lockSequence(tx: CompanyTx, kind: SequenceKind): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.number_sequence:' || $1 || ':' || $2, 0))", [tx.companyId, kind]);
}

export async function listSequences(tx: CompanyTx): Promise<SequenceRow[]> {
  return tx.query<SequenceRow>(`${SELECT} where s.company_id = $1`, [tx.companyId]);
}

export async function findSequence(tx: CompanyTx, kind: SequenceKind): Promise<SequenceRow | null> {
  const rows = await tx.query<SequenceRow>(`${SELECT} where s.company_id = $1 and s.kind = $2`, [tx.companyId, kind]);
  return rows[0] ?? null;
}

// The row of a sequence that had none, with its start number set: the counter is the start number minus one, so the
// first document gets the start number (INV-162 К2). A sequence with no row is version 1, and this is its first change.
export async function insertStartedSequence(
  tx: CompanyTx,
  sequence: { id: string; kind: SequenceKind; startNumber: number; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.number_sequences
       (id, created_at, created_by, updated_at, version, company_id, kind, last_number, start_number_set_at)
     values ($1, $2, $3, $2, 2, $4, $5, $6::bigint - 1, $2)`,
    [sequence.id, sequence.at, tx.userId, tx.companyId, sequence.kind, sequence.startNumber],
  );
}

// Sets the start number of a sequence that has a row and no start number yet (it knows numbers from elsewhere); false
// when the row is not at `version` or already has one.
export async function startSequence(
  tx: CompanyTx,
  sequence: { id: string; version: number; startNumber: number; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.number_sequences
        set last_number = $4::bigint - 1, start_number_set_at = $5, updated_at = $5, version = version + 1
      where company_id = $1 and id = $2 and version = $3 and start_number_set_at is null
      returning id::text as id`,
    [tx.companyId, sequence.id, sequence.version, sequence.startNumber, sequence.at],
  );
  return rows.length === 1;
}

// Takes the next number of the sequence (ADR-009 §2): the UPDATE locks the row until the end of the transaction, so
// two takes at once get different numbers, and a transaction that fails gives its number back. Not SELECT MAX + 1 and
// not a SEQUENCE of Postgres (ADR-009 "Отхвърлени варианти"). Null when the sequence has no start number.
export async function takeNextNumber(tx: CompanyTx, kind: SequenceKind, at: Date): Promise<string | null> {
  const rows = await tx.query<{ number: string }>(
    `update app.number_sequences
        set last_number = last_number + 1, updated_at = $3, version = version + 1
      where company_id = $1 and kind = $2 and start_number_set_at is not null
      returning lpad(last_number::text, width, '0') as number`,
    [tx.companyId, kind, at],
  );
  return rows[0]?.number ?? null;
}

// Takes the number `number` written in a document (ADR-009 §4, the decision of 09.12.2026; INV-226 К13–К16): only
// forward, so the counter becomes `number` when it is below it. A number after a gap is taken; the missing numbers
// may be of another program. Under the lock of the row, as takeNextNumber: of two documents with the same number at
// once the second finds the counter at it. Null when the counter is at `number` or above, or the sequence has no start
// number.
export async function takeNumberAfterLast(tx: CompanyTx, kind: SequenceKind, number: string, at: Date): Promise<string | null> {
  const rows = await tx.query<{ number: string }>(
    `update app.number_sequences
        set last_number = $3::bigint, updated_at = $4, version = version + 1
      where company_id = $1 and kind = $2 and start_number_set_at is not null and last_number < $3::bigint
      returning lpad(last_number::text, width, '0') as number`,
    [tx.companyId, kind, number, at],
  );
  return rows[0]?.number ?? null;
}

// The number a document of the platform took, with its document (ADR-009 §1): a row that is never deleted.
export async function insertIssuedNumber(
  tx: CompanyTx,
  issued: { id: string; kind: SequenceKind; number: string; documentId: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.issued_numbers (id, created_at, created_by, company_id, sequence_id, number, document_id, origin)
     select $1, $2, $3, s.company_id, s.id, $6::bigint, $7, 'platform'
       from app.number_sequences s where s.company_id = $4 and s.kind = $5`,
    [issued.id, issued.at, tx.userId, tx.companyId, issued.kind, issued.number, issued.documentId],
  );
}

// The largest number of the sequence in issued_numbers and its document; null when the sequence knows no number.
export async function findLargestIssued(
  tx: CompanyTx,
  kind: SequenceKind,
): Promise<{ number: string; documentId: string | null } | null> {
  const rows = await tx.query<{ number: string; documentId: string | null }>(
    `select lpad(i.number::text, s.width, '0') as number, i.document_id::text as "documentId"
       from app.issued_numbers i
       join app.number_sequences s on s.company_id = i.company_id and s.id = i.sequence_id
      where s.company_id = $1 and s.kind = $2
      order by i.number desc limit 1`,
    [tx.companyId, kind],
  );
  return rows[0] ?? null;
}

// The event of the audit for a start number (ADR-003 §19; INV-162 К11): the sequence and the number as the user gave
// it. The row change of the trigger holds the counter, which is the start number minus one.
export async function recordStartNumberSet(
  tx: CompanyTx,
  event: { sequenceId: string; kind: SequenceKind; startNumber: string },
): Promise<void> {
  await tx.query("select app.audit_event('number_sequence.start_number_set', $1::jsonb)", [JSON.stringify(event)]);
}
