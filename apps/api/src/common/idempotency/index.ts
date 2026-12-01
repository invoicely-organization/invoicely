// common/idempotency: the keys for a repeat (ADR-002 §8 "Ключ за повторение"; ADR-003 §18). Infrastructure: it owns the
// table idempotency_keys and never imports a module.
import { createHash } from 'node:crypto';
import { AppError } from '../errors/index.js';
import { uuidV7 } from '../db/index.js';
import { deleteKeysBefore, findAnswer, type IdempotencyTx, insertAnswer, lockKey } from './idempotency.repository.js';

export type { IdempotencyTx } from './idempotency.repository.js';

const KEY_MAX = 200;

// How long a key is kept (ADR-003 §18; ADR-002 §8: "ключът се пази 7 дни").
const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// The handler of the queue jobs.cleanup calls it every night, in a transaction of the system: the keys older than 7
// days at `now` are deleted. Returns how many.
export function deleteExpiredKeys(tx: Pick<IdempotencyTx, 'query'>, now: Date): Promise<number> {
  return deleteKeysBefore(tx, new Date(now.getTime() - KEEP_DAYS * DAY_MS));
}

// The Idempotency-Key header of a request that creates a record: missing or empty is 400 IDEMPOTENCY_KEY_REQUIRED.
export function requireIdempotencyKey(header: string | string[] | undefined): string {
  const key = (Array.isArray(header) ? header[0] : header)?.trim() ?? '';
  if (key === '' || key.length > KEY_MAX) {
    throw new AppError({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      status: 400,
      message: 'Липсва ключ за повторение (Idempotency-Key)',
    });
  }
  return key;
}

// The text of a value with the keys of every object in order, so two equal bodies give the same hash.
function stableText(value: unknown): string {
  return (
    JSON.stringify(value, (_key, v: unknown) =>
      v !== null && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : v,
    ) ?? 'null'
  );
}

export interface IdempotentRequest {
  readonly key: string;
  // What identifies the action: the method and the path ("POST /workspaces/{id}/companies").
  readonly action: string;
  readonly body: unknown;
  readonly companyId?: string | null;
  readonly at: Date;
}

function hashOf(request: IdempotentRequest): string {
  return createHash('sha256').update(`${request.action}\n${stableText(request.body)}`).digest('hex');
}

// The answer already written for the key of this request, or null when the key is new; another request with the same
// key is 409 IDEMPOTENCY_KEY_REUSED. `withIdempotency` asks it under the lock of the key; an action whose work is
// outside the transaction, a call to VIES (INV-143), asks it first too, so a repeat gets the first answer without the
// call, and `withIdempotency` after the call still decides which of two requests at once writes.
export async function storedAnswer(tx: IdempotencyTx, request: IdempotentRequest, status: number): Promise<{ body: unknown } | null> {
  const stored = await findAnswer(tx, request.key);
  if (stored === null) return null;
  if (stored.requestHash !== hashOf(request) || stored.responseStatus !== status) {
    throw new AppError({
      code: 'IDEMPOTENCY_KEY_REUSED',
      status: 409,
      message: 'Този ключ за повторение вече е ползван за друга заявка',
    });
  }
  return { body: stored.responseBody };
}

// Runs `work` once for one key of the user, in the transaction `tx` (ADR-002 §8): the same key with the same body
// returns the answer written the first time; the same key with another body is 409 IDEMPOTENCY_KEY_REUSED. An error of
// `work` writes nothing, so a repeat runs it again.
export async function withIdempotency(
  tx: IdempotencyTx,
  request: IdempotentRequest,
  status: number,
  work: () => Promise<unknown>,
): Promise<unknown> {
  await lockKey(tx, request.key);
  const stored = await storedAnswer(tx, request, status);
  if (stored !== null) return stored.body;
  // The answer as JSON, the same the repeat gets from the table.
  const body: unknown = JSON.parse(JSON.stringify(await work()));
  await insertAnswer(tx, {
    id: uuidV7(request.at.getTime()),
    key: request.key,
    companyId: request.companyId ?? null,
    requestHash: hashOf(request),
    status,
    body,
    at: request.at,
  });
  return body;
}
