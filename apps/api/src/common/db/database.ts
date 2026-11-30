import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';

const PING_TIMEOUT_MS = 5000;

// The client of the api to the database, as the role app_api (DATABASE_URL), through the session pooler of Supabase
// (ADR-013 "Връзката към базата"). The transactions of a company or a workspace (withCompanyTx, withWorkspaceTx) come
// with the tasks that need them; here are only the readiness check and the login in the audit.
export class Database implements OnModuleDestroy {
  private readonly logger = new Logger(Database.name);
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      application_name: 'invoicely-api',
      max: 5,
      connectionTimeoutMillis: PING_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
    });
    // An idle connection that the database drops (a restart, a stopped database) must not stop the process.
    this.pool.on('error', (error) => this.logger.warn(`A database connection failed: ${error.message}`));
  }

  // GET /health/ready: true when the database answers within 5 s.
  async ping(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), PING_TIMEOUT_MS);
    });
    const query = this.pool.query('select 1').then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Writes the login of a user's session into the audit (ADR-003 §19) through app.audit_event, the only right app_api
  // has on the audit. The function writes one row per session_id, also for parallel first requests.
  async recordLogin(userId: string, sessionId: string): Promise<void> {
    await this.inTransaction(async (client) => {
      await client.query(
        "select set_config('app.user_id', $1, true), set_config('app.actor_kind', 'user', true)",
        [userId],
      );
      await client.query("select app.audit_event('login', jsonb_build_object('session_id', $1::text))", [sessionId]);
    });
  }

  private async inTransaction(work: (client: PoolClient) => Promise<void>): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await work(client);
      await client.query('commit');
      client.release();
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      client.release(error instanceof Error ? error : true);
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
