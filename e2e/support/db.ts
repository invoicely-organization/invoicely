// INV-94: the database of the local stack, for the seeds (К8) and the audit (К12). Postgres through `pg`, which
// packages/db already has (no new dependency): it is loaded from there.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { dbUrl, repoRoot } from './env';

interface PgResult<R> {
  rows: R[];
}
export interface PgClient {
  query<R = Record<string, unknown>>(text: string, values?: unknown[]): Promise<PgResult<R>>;
  release(): void;
}
interface PgPool {
  connect(): Promise<PgClient>;
  end(): Promise<void>;
}
interface PgModule {
  Pool: new (config: { connectionString: string; max?: number }) => PgPool;
}

let pool: PgPool | undefined;

function getPool(): PgPool {
  if (pool) return pool;
  const loadFromDb = createRequire(join(repoRoot(), 'packages/db/package.json'));
  const pg = loadFromDb('pg') as PgModule;
  pool = new pg.Pool({ connectionString: dbUrl(), max: 4 });
  return pool;
}

// One transaction as the stack's superuser (it bypasses RLS: the test's own view of what is in the database).
export async function inTx<T>(work: (c: PgClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function query<R = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<R[]> {
  return inTx(async (c) => (await c.query<R>(text, values)).rows);
}

// A query as the api sees it: role app_api under RLS, with app.user_id of `userId` (ADR-003, INV-76).
export async function asUser<R = Record<string, unknown>>(userId: string, text: string, values: unknown[] = []): Promise<R[]> {
  return inTx(async (c) => {
    await c.query('set local role app_api');
    await c.query("select set_config('app.user_id', $1, true)", [userId]);
    return (await c.query<R>(text, values)).rows;
  });
}
