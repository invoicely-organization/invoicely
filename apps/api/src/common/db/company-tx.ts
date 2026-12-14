import type { PoolClient, QueryResultRow } from 'pg';

// A transaction bound to one company (ADR-002 §5 "CompanyTx"): only Database.withCompanyTx creates it; it has set
// app.company_id, app.user_id, app.actor_kind and app.request_id, so RLS shows only this company and the audit trigger
// sees who acts. A repository of a company's table takes it as its first argument and filters by `companyId`.
export class CompanyTx {
  // The constructor is not exported through common/db: only withCompanyTx makes one.
  constructor(
    private readonly client: PoolClient,
    readonly userId: string,
    readonly companyId: string,
  ) {}

  async query<R extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<R[]> {
    const result = await this.client.query<R>(text, [...values]);
    return result.rows;
  }
}

export interface CompanyTxContext {
  readonly userId: string;
  readonly companyId: string;
  readonly requestId?: string | null;
}

// A read-only transaction across the companies of a workspace (ADR-0005, the one read across companies): only
// Database.withWorkspaceReadTx creates it; it sets app.user_id and no app.company_id, so RLS shows only the companies
// the user has an access to. Only the list of the companies of module companies asks for it.
export class WorkspaceReadTx {
  constructor(
    private readonly client: PoolClient,
    readonly userId: string,
    readonly workspaceId: string,
  ) {}

  async query<R extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<R[]> {
    const result = await this.client.query<R>(text, [...values]);
    return result.rows;
  }
}

// The transaction of a background job on one company (ADR-002 §5: "Нощните задачи вървят по една на фирма"): only
// Database.withSystemCompanyTx creates it. It has set app.company_id and app.actor_kind = 'system' and no app.user_id,
// so RLS shows only this company (the policies of the system, the initial migration) and the audit says the system acted.
export class SystemCompanyTx {
  constructor(
    private readonly client: PoolClient,
    readonly companyId: string,
  ) {}

  async query<R extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<R[]> {
    const result = await this.client.query<R>(text, [...values]);
    return result.rows;
  }
}

// The transaction of a background job that works on no company (the parts of the audit, the old idempotency keys): only
// Database.withSystemTx creates it. It sets app.actor_kind = 'system' and nothing else, so RLS shows it no row of a
// company; it works through the functions of the database made for these jobs.
export class SystemTx {
  constructor(private readonly client: PoolClient) {}

  async query<R extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<R[]> {
    const result = await this.client.query<R>(text, [...values]);
    return result.rows;
  }
}
