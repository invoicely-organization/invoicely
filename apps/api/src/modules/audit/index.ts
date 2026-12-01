// audit (L0): owns audit_log (written by a trigger); queue audit.partitions; uses nothing.
// Why: ADR-011 Модули и собственост на данните. So far (INV-84) the handler of audit.partitions: the monthly parts of
// the audit log 3 months ahead (ADR-003 §19). Import it only through this file.
export { AuditModule } from './audit.module.js';
