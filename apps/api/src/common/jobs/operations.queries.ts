import type { CompanyTx } from '../db/index.js';
import { COMPANY_REFRESH } from './jobs.js';

// The read-only queries of common/jobs on its table operations (ADR-011 infrastructure; ADR-003 §19), for the modules.

// Whether the company of the transaction has an operation queued or running (ADR-004 S12 т. 5: such a company is not
// moved; INV-87 К10). The policy of the table shows it only in a transaction of the company, with an access to it.
// The refresh of the deadlines and the tasks (tasks.refresh, INV-86) does not count: it is no import, batch or export
// ("операция в ход (импорт, пакет, експорт)", ADR-004 S12 т. 5), the system sends it after every change of the company
// and every night, and it reads the company anew each time, so a move in its middle loses nothing.
export async function hasActiveOperation(tx: CompanyTx): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from app.operations
        where company_id = $1 and status in ('queued', 'running') and kind <> $2) as found`,
    [tx.companyId, COMPANY_REFRESH],
  );
  return rows[0]?.found === true;
}
