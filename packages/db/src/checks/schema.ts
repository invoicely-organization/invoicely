// The table of module checks (ADR-011): `findings` (ADR-003 §17; the rules are in ADR-010). RLS, the grants, the foreign
// key to the company and the audit trigger are in the SQL migrations.
import { FINDING_SEVERITIES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, oneOf } from '../app-schema.js';

// The life of a finding (ADR-010 "Лог и затваряне"): open, resolved by a person, dismissed with a reason, or closed by
// the check itself when the problem is gone. Kept here, not in packages/shared, until a "Договор" task puts the
// findings into the contract (as COMPANY_ACCESS_ROLES of module workspaces).
export const FINDING_STATUSES = ['open', 'resolved', 'dismissed', 'auto_closed'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

// Where a finding comes from: a deterministic rule or the AI (ADR-010 "AI находките").
export const FINDING_SOURCES = ['rule', 'ai'] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

// "Находка" (Речник): the stored result of a check on one record, with a severity and a life cycle. A finding is never
// deleted. The stable key is (company_id, check_code, fingerprint): one open finding per key, so two parallel runs of
// the checks cannot make two (ADR-003 §18). created_by is empty for a finding the checks made (the system) and set for
// one a person's action made. company_id points to app.companies (module companies); the foreign key is in the
// migration, so this schema does not import the tables of another module.
export const findings = app.table(
  'findings',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
    companyId: uuid('company_id').notNull(),
    checkCode: text('check_code').notNull(),
    fingerprint: text('fingerprint').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    // 'YYYY-MM'; empty for a check on the level of the company.
    period: text('period'),
    severity: text('severity', { enum: FINDING_SEVERITIES }).notNull(),
    source: text('source', { enum: FINDING_SOURCES }).notNull(),
    message: text('message').notNull(),
    details: jsonb('details').notNull().default({}),
    status: text('status', { enum: FINDING_STATUSES }).notNull().default('open'),
    // Who resolved or dismissed it, and when; empty for an open finding and for one the check closed itself.
    resolvedBy: uuid('resolved_by'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    // "Отхвърлянето иска причина" (ADR-010): the answer to "Защо е наред?".
    dismissReason: text('dismiss_reason'),
    // The extraction an AI finding comes from (source = ai; M3).
    aiExtractionId: uuid('ai_extraction_id'),
  },
  (t) => [
    uniqueIndex('findings_company_id_check_code_fingerprint_key')
      .on(t.companyId, t.checkCode, t.fingerprint)
      .where(sql`status = 'open'`),
    // ADR-003 "Индекси": findings (company_id, status, severity).
    index('findings_company_id_status_severity_idx').on(t.companyId, t.status, t.severity),
    check('findings_severity_check', oneOf(t.severity, FINDING_SEVERITIES)),
    check('findings_source_check', oneOf(t.source, FINDING_SOURCES)),
    check('findings_status_check', oneOf(t.status, FINDING_STATUSES)),
    check('findings_period_check', sql`${sql.identifier(t.period.name)} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    // An AI finding is never blocking or critical (ADR-010 "AI находките").
    check(
      'findings_ai_severity_check',
      sql`${sql.identifier(t.source.name)} <> 'ai' or ${sql.identifier(t.severity.name)} in ('warning', 'info')`,
    ),
    // A dismissed finding has its reason, and who dismissed it when.
    check(
      'findings_dismissed_check',
      sql`${sql.identifier(t.status.name)} <> 'dismissed' or (coalesce(length(btrim(${sql.identifier(t.dismissReason.name)})), 0) > 0 and ${sql.identifier(t.resolvedBy.name)} is not null and ${sql.identifier(t.resolvedAt.name)} is not null)`,
    ),
  ],
);
