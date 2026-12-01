import type { CompanyTx } from '../db/index.js';

// The read-only queries of common/jobs on its table operations (ADR-011 infrastructure; ADR-003 §19), for the modules.

// Whether the company of the transaction has an operation queued or running (ADR-004 S12 т. 5: such a company is not
// moved; INV-87 К10). The policy of the table shows it only in a transaction of the company, with an access to it.
export async function hasActiveOperation(tx: CompanyTx): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from app.operations where company_id = $1 and status in ('queued', 'running')) as found`,
    [tx.companyId],
  );
  return rows[0]?.found === true;
}
