// audit_log has a spare part (audit_log_default) for a row whose month has no part yet; the handler of audit.partitions
// keeps the monthly parts 3 months ahead and moves such rows to the parts of their months.
export { AuditModule } from './audit.module.js';
