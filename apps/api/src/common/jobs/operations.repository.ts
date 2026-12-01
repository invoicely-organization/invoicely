import type { JobProgress, JobStatus } from '@invoicely/shared';
import type { QueryResultRow } from 'pg';
import type { OperationError } from './operations.js';

// The queries of common/jobs on its table operations (ADR-011 infrastructure; ADR-003 §19), private to common/jobs. A
// transaction of one company: RLS shows only that company (a user with an access to it, or the system).
export interface OperationTx {
  readonly companyId: string;
  query<R extends QueryResultRow>(text: string, values?: readonly unknown[]): Promise<R[]>;
}

export interface OperationRow {
  readonly id: string;
  readonly kind: string;
  readonly status: JobStatus;
  readonly progress: JobProgress | null;
  readonly result: Record<string, unknown> | null;
  readonly error: OperationError | null;
}

// The operation of `kind` of the company that is queued or running now, else null.
export async function activeOperationId(tx: OperationTx, kind: string): Promise<string | null> {
  const rows = await tx.query<{ id: string }>(
    `select id::text as id from app.operations
      where company_id = $1 and kind = $2 and status in ('queued', 'running')
      order by created_at limit 1`,
    [tx.companyId, kind],
  );
  return rows[0]?.id ?? null;
}

// A new queued operation; false when one of its kind is already queued or running (operations_one_refresh_key).
export async function insertOperation(
  tx: OperationTx,
  op: { readonly id: string; readonly kind: string; readonly requestedBy: string | null; readonly at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `insert into app.operations (id, company_id, kind, status, requested_by, created_at, updated_at)
     values ($1, $2, $3, 'queued', $4, $5, $5)
     on conflict do nothing
     returning id::text as id`,
    [op.id, tx.companyId, op.kind, op.requestedBy, op.at],
  );
  return rows.length === 1;
}

// The job of the operation started an attempt.
export async function markRunning(tx: OperationTx, id: string, at: Date): Promise<void> {
  await tx.query(
    `update app.operations set status = 'running', updated_at = $3, version = version + 1
      where company_id = $1 and id = $2 and status in ('queued', 'running')`,
    [tx.companyId, id, at],
  );
}

// The end of the operation: succeeded with its result, or failed with its error. An operation already ended stays.
export async function finish(
  tx: OperationTx,
  id: string,
  end: { readonly status: 'succeeded'; readonly result: unknown } | { readonly status: 'failed'; readonly error: OperationError },
  at: Date,
): Promise<void> {
  await tx.query(
    `update app.operations
        set status = $3, result = $4::jsonb, error = $5::jsonb, finished_at = $6, updated_at = $6, version = version + 1
      where company_id = $1 and id = $2 and status in ('queued', 'running')`,
    [
      tx.companyId,
      id,
      end.status,
      end.status === 'succeeded' ? JSON.stringify(end.result ?? null) : null,
      end.status === 'failed' ? JSON.stringify(end.error) : null,
      at,
    ],
  );
}

export async function findOperation(tx: OperationTx, id: string): Promise<OperationRow | null> {
  const rows = await tx.query<OperationRow>(
    `select id::text as id, kind, status, progress, result, error from app.operations where company_id = $1 and id = $2`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

// Whether the user of the transaction has an access to its company (app.accessible_company_ids, ADR-004): the answer is
// then 403, the same for a foreign and for a missing company.
export async function companyAccessible(tx: OperationTx): Promise<boolean> {
  const rows = await tx.query<{ ok: boolean }>('select $1::uuid in (select app.accessible_company_ids()) as ok', [tx.companyId]);
  return rows[0]?.ok === true;
}
