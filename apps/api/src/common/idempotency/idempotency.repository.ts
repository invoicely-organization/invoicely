import type { QueryResultRow } from 'pg';

// The queries of common/idempotency on its table idempotency_keys (ADR-011 infrastructure), in the transaction of the
// request it guards (a WorkspaceTx or a CompanyTx: both set app.user_id, which the policy of the table checks).
export interface IdempotencyTx {
  readonly userId: string;
  query<R extends QueryResultRow>(text: string, values?: readonly unknown[]): Promise<R[]>;
}

export interface StoredAnswer {
  readonly requestHash: string;
  readonly responseStatus: number;
  readonly responseBody: unknown;
}

// Requests with the same key of the same user wait for each other here, until the end of the first transaction, so the
// second one finds the answer the first one wrote (ADR-003 §18; INV-82 К11).
export async function lockKey(tx: IdempotencyTx, key: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.idempotency:' || $1 || ':' || $2, 0))", [
    tx.userId,
    key,
  ]);
}

export async function findAnswer(tx: IdempotencyTx, key: string): Promise<StoredAnswer | null> {
  const rows = await tx.query<StoredAnswer>(
    `select request_hash as "requestHash", response_status as "responseStatus", response_body as "responseBody"
       from app.idempotency_keys where user_id = $1 and key = $2`,
    [tx.userId, key],
  );
  return rows[0] ?? null;
}

export async function insertAnswer(
  tx: IdempotencyTx,
  answer: { id: string; key: string; companyId: string | null; requestHash: string; status: number; body: unknown; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.idempotency_keys (id, created_at, user_id, key, company_id, request_hash, response_status, response_body)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [answer.id, answer.at, tx.userId, answer.key, answer.companyId, answer.requestHash, answer.status, JSON.stringify(answer.body)],
  );
}

// jobs.cleanup (ADR-002 §6; ADR-003 §18: "Пази се 7 дни"): deletes the keys written before `before` and returns how
// many. The table shows a role only the keys of its own user, so the delete goes through the function of the initial
// migration, in a transaction of the system.
export async function deleteKeysBefore(tx: Pick<IdempotencyTx, 'query'>, before: Date): Promise<number> {
  const rows = await tx.query<{ deleted: number }>('select app.delete_idempotency_keys_before($1) as deleted', [before]);
  return rows[0]?.deleted ?? 0;
}
