// audit (L0): owns audit_log (written by a trigger); queue audit.partitions; uses nothing.
// The handler of audit.partitions keeps the monthly parts of the audit log 3 months ahead. audit_log has a spare part
// (audit_log_default, the initial migration) for a row whose month has no part; the handler moves its rows to the parts of their months. Import it only through this file.
export { AuditModule } from './audit.module.js';
