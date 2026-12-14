import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { assertCompanyRole, COMPANY_ROLE_SQL, type CompanyAccessDemand, pendingCompanyAccess } from './company-access.js';
import { CompanyTx, type CompanyTxContext, SystemCompanyTx, SystemTx, WorkspaceReadTx } from './company-tx.js';
import { WorkspaceTx, type WorkspaceTxContext } from './workspace-tx.js';

const PING_TIMEOUT_MS = 5000;

// The workspace of the company of a CompanyTx goes into app.workspace_id, for the audit of the rows written in it.
const WORKSPACE_OF_COMPANY_SQL =
  "set_config('app.workspace_id', coalesce((select c.workspace_id::text from app.companies c where c.id = $1::uuid), ''), true)";

// The client of the api to the database, as the role app_api (DATABASE_URL), through the session pooler of Supabase
// (ADR-013 "Връзката към базата"): the readiness check, the login in the audit and the transaction of a workspace
// (withWorkspaceTx, INV-80), the transaction of a company (withCompanyTx) and the read across the companies
// (withWorkspaceReadTx, INV-82), and the transactions of the background jobs (withSystemCompanyTx, withSystemTx, INV-84).
export class Database implements OnModuleDestroy {
  private readonly logger = new Logger(Database.name);
  private readonly pool: Pool;

  // `poolMin` (DATABASE_POOL_MIN of common/config, INV-221 т. 6): the connections the pool keeps open after a pause, so
  // the next request does not pay for a new one; the others close after 30 s without work.
  constructor(connectionString: string, poolMin: number) {
    this.pool = new Pool({
      connectionString,
      application_name: 'invoicely-api',
      max: 5,
      min: poolMin,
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

  // ADR-002 §5: one transaction for one scenario on the level of a workspace, with the settings RLS and the audit read
  // (`true`: they hold only until the end of the transaction, so they never leak to another request through the pool).
  async withWorkspaceTx<T>(context: WorkspaceTxContext, work: (tx: WorkspaceTx) => Promise<T>): Promise<T> {
    const workspaceId = context.workspaceId ?? null;
    return this.inTransaction(async (client) => {
      await client.query(
        `select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true),
                set_config('app.actor_kind', 'user', true), set_config('app.request_id', $3, true)`,
        [context.userId, workspaceId ?? '', context.requestId ?? ''],
      );
      await this.readPendingAccess(client);
      return work(new WorkspaceTx(client, context.userId, workspaceId));
    });
  }

  // ADR-002 §5: the transaction of one company. RLS shows only this company, and only with an access of the user. The
  // workspace of the company goes into app.workspace_id too, so the audit of every row written here carries it, as the
  // creation of a company does in its WorkspaceTx (ADR-003 §19 `workspace_id`; INV-92 К16, S-18). Without an access
  // RLS gives no company and the setting stays empty.
  async withCompanyTx<T>(context: CompanyTxContext, work: (tx: CompanyTx) => Promise<T>): Promise<T> {
    return this.inTransaction(async (client) => {
      await client.query(
        `select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true),
                set_config('app.actor_kind', 'user', true), set_config('app.request_id', $3, true)`,
        [context.userId, context.companyId, context.requestId ?? ''],
      );
      // INV-221 т. 7: the role of the user is read here, with the setting of the workspace, in the transaction of the
      // work: a route under /companies/{companyId} goes to the database once. Without the access the work never starts.
      const demand = pendingCompanyAccess();
      if (demand !== null && demand.companyId === context.companyId && demand.userId === context.userId) {
        const result = await client.query<{ role: string | null }>(
          `select ${WORKSPACE_OF_COMPANY_SQL}, (${COMPANY_ROLE_SQL}) as role`,
          [context.companyId, context.userId],
        );
        assertCompanyRole(demand, result.rows[0]?.role ?? null);
      } else {
        await client.query(`select ${WORKSPACE_OF_COMPANY_SQL}`, [context.companyId]);
        await this.readPendingAccess(client);
      }
      return work(new CompanyTx(client, context.userId, context.companyId));
    });
  }

  // ADR-0005: the read across the companies of a workspace, for the list of the companies only; read only, without
  // app.company_id.
  async withWorkspaceReadTx<T>(
    context: { readonly userId: string; readonly workspaceId: string },
    work: (tx: WorkspaceReadTx) => Promise<T>,
  ): Promise<T> {
    return this.inTransaction(async (client) => {
      await client.query('set transaction read only');
      await client.query(
        "select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true), set_config('app.actor_kind', 'user', true)",
        [context.userId, context.workspaceId],
      );
      await this.readPendingAccess(client);
      return work(new WorkspaceReadTx(client, context.userId, context.workspaceId));
    });
  }

  // ADR-002 §5: the transaction of a background job on one company. No user acts: the audit writes "system".
  async withSystemCompanyTx<T>(companyId: string, work: (tx: SystemCompanyTx) => Promise<T>): Promise<T> {
    return this.inTransaction(async (client) => {
      await client.query(
        "select set_config('app.user_id', '', true), set_config('app.company_id', $1, true), set_config('app.actor_kind', 'system', true)",
        [companyId],
      );
      return work(new SystemCompanyTx(client, companyId));
    });
  }

  // The transaction of a background job that works on no company.
  async withSystemTx<T>(work: (tx: SystemTx) => Promise<T>): Promise<T> {
    return this.inTransaction(async (client) => {
      await client.query(
        "select set_config('app.user_id', '', true), set_config('app.company_id', '', true), set_config('app.actor_kind', 'system', true)",
      );
      return work(new SystemTx(client));
    });
  }

  // The access of a request under /companies/{companyId} whose guard asked for it and no transaction has read yet
  // (CompanyAccessInterceptor): a request refused before its work (a wrong body, a missing Idempotency-Key) or a route
  // without a transaction of its own. 403 without the access, as in the transaction of the work.
  async assertCompanyAccess(demand: CompanyAccessDemand): Promise<void> {
    await this.inTransaction(async (client) => {
      await client.query("select set_config('app.user_id', $1, true), set_config('app.actor_kind', 'user', true)", [demand.userId]);
      await this.readAccess(client, demand);
    });
  }

  // A transaction of the user that is not the one of the company of the address still reads the access the request
  // asks for before its work, so no route under /companies/{companyId} works without it.
  private async readPendingAccess(client: PoolClient): Promise<void> {
    const demand = pendingCompanyAccess();
    if (demand !== null) await this.readAccess(client, demand);
  }

  private async readAccess(client: PoolClient, demand: CompanyAccessDemand): Promise<void> {
    const result = await client.query<{ role: string }>(COMPANY_ROLE_SQL, [demand.companyId, demand.userId]);
    assertCompanyRole(demand, result.rows[0]?.role ?? null);
  }

  private async inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await work(client);
      await client.query('commit');
      client.release();
      return result;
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
