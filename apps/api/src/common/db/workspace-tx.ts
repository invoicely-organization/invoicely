import { randomBytes } from 'node:crypto';
import type { PoolClient, QueryResultRow } from 'pg';
import { CompanyTx } from './company-tx.js';

// A transaction on the level of a workspace (ADR-002 §5 "WorkspaceTx"): the registration, the members, the invitations.
// Only Database.withWorkspaceTx creates it; it has set app.user_id (and app.workspace_id when the workspace is known),
// app.actor_kind and app.request_id, so RLS and the audit trigger see who acts. A repository takes it as its first
// argument and runs its queries through it.
export class WorkspaceTx {
  // The constructor is not exported through common/db: only withWorkspaceTx makes one.
  constructor(
    private readonly client: PoolClient,
    readonly userId: string,
    readonly workspaceId: string | null,
  ) {}

  async query<R extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<R[]> {
    const result = await this.client.query<R>(text, [...values]);
    return result.rows;
  }

  // The creation of a company (ADR-002 §5): from here on the transaction is in the context of the new company
  // (app.company_id), so its rows and their audit carry it. The answer is the same transaction as the CompanyTx of
  // the new company, for the services that write the rows of one company (the chart, the periods).
  async enterCompany(companyId: string): Promise<CompanyTx> {
    await this.client.query("select set_config('app.company_id', $1, true)", [companyId]);
    return new CompanyTx(this.client, this.userId, companyId);
  }
}

export interface WorkspaceTxContext {
  readonly userId: string;
  // Empty for the registration: the workspace does not exist yet.
  readonly workspaceId?: string | null;
  readonly requestId?: string | null;
}

// A UUID v7 (ADR-003 §1: "генериран от приложението"): 48 bits of Unix milliseconds, the version 7, the variant 10 and
// random bits, so new rows are ordered by time.
export function uuidV7(now: number = Date.now()): string {
  const bytes = randomBytes(16);
  let ms = BigInt(now);
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = Number(ms & 0xffn);
    ms >>= 8n;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
