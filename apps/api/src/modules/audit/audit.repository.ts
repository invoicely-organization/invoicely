import type { SystemTx } from '../../common/db/index.js';

// The queries of module audit (ADR-011). The audit log is written by its trigger and by app.audit_event; the api has
// no right on the table. The parts of the log come through the function of the initial migration.

// Creates the monthly parts of audit_log that are missing, from the current month to `monthsAhead` months ahead
// (ADR-003 §19), and returns how many it made.
export async function createPartitions(tx: SystemTx, monthsAhead: number): Promise<number> {
  const rows = await tx.query<{ created: number }>('select app.audit_create_partitions($1) as created', [monthsAhead]);
  return rows[0]?.created ?? 0;
}
