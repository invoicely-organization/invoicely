// The reference tables of module periods (ADR-011): deadline_rules and holidays. Columns: ADR-006 §2 (the common
// columns of a reference table) and ADR-003 §4 (their own columns). The rows are in packages/db/reference/*.json and come
// in by numbered seed migrations (ADR-006 §4); the constraints, the EXCLUDE, the trigger, the grants and the read-only
// policy are in migrations/0003_reference_framework.sql. periods and fiscal_years (INV-83; ADR-003 §3, §14; ADR-005 §1) are
// the months and the fiscal years of a company; their foreign keys, RLS, grants and audit triggers are in the SQL
// migrations. submissions comes with its task.
import { DEADLINE_APPLIES_TO, FISCAL_YEAR_STATUSES, PERIOD_KINDS } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, date, integer, jsonb, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { app, oneOf, referenceColumns, rowColumns } from '../app-schema.js';

// A legal deadline as a formula (ADR-006 §1): "ДДС до 14-о число на следващия месец". `formula` is read by
// @invoicely/domain/calendar (dueDate), which also checks its shape.
export const deadlineRules = app.table(
  'deadline_rules',
  {
    ...referenceColumns(),
    title: text('title').notNull(),
    formula: jsonb('formula').notNull(),
    appliesTo: text('applies_to', { enum: DEADLINE_APPLIES_TO }).notNull(),
  },
  (t) => [
    check('deadline_rules_applies_to_check', oneOf(t.appliesTo, DEADLINE_APPLIES_TO)),
    check('deadline_rules_formula_check', sql`jsonb_typeof(${sql.identifier(t.formula.name)}) = 'object'`),
  ],
);

// The official non-working days (КТ чл. 154, ал. 1 and 2, and the decisions of the Council of Ministers). The code of a
// holiday is its date ('2026-12-28'); valid_from is 1 January of its year (INV-81).
export const holidays = app.table(
  'holidays',
  {
    ...referenceColumns(),
    date: date('date', { mode: 'string' }).notNull(),
    title: text('title').notNull(),
  },
  (t) => [
    check('holidays_code_check', sql`${sql.identifier(t.code.name)} = to_char(${sql.identifier(t.date.name)}, 'YYYY-MM-DD')`),
  ],
);

// One row for a company, a kind and a month (ADR-003 §14, §18; ADR-005 §1): the accounting month and the VAT month are
// locked separately. The rows go from the month of the start date to the month after the current one; a month is open
// while locked_at is empty.
export const periods = app.table(
  'periods',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    kind: text('kind', { enum: PERIOD_KINDS }).notNull(),
    // The month as text 'YYYY-MM' (ADR-003 §1).
    period: text('period').notNull(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: uuid('locked_by'),
  },
  (t) => [
    unique('periods_company_id_kind_period_key').on(t.companyId, t.kind, t.period),
    check('periods_kind_check', oneOf(t.kind, PERIOD_KINDS)),
    check('periods_period_check', sql`${sql.identifier(t.period.name)} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

// The fiscal year (ADR-003 §3): the calendar year; the first one of a new company starts on "Регистрирана на".
export const fiscalYears = app.table(
  'fiscal_years',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    year: integer('year').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    status: text('status', { enum: FISCAL_YEAR_STATUSES }).notNull().default('open'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by'),
  },
  (t) => [
    unique('fiscal_years_company_id_year_key').on(t.companyId, t.year),
    check('fiscal_years_status_check', oneOf(t.status, FISCAL_YEAR_STATUSES)),
    check(
      'fiscal_years_dates_check',
      sql`${sql.identifier(t.startDate.name)} <= ${sql.identifier(t.endDate.name)} and extract(year from ${sql.identifier(t.startDate.name)}) = ${sql.identifier(t.year.name)} and extract(year from ${sql.identifier(t.endDate.name)}) = ${sql.identifier(t.year.name)}`,
    ),
  ],
);
