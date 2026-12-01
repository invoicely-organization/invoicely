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

// A read-only transaction across the companies of a workspace (ADR-002 §5 "Четене през фирми: само таблото"): only
// Database.withWorkspaceReadTx creates it; it sets app.user_id and no app.company_id, so RLS shows only the companies
// the user has an access to. Only module dashboard asks for it.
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
