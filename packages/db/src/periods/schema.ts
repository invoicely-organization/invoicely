// The reference tables of module periods (ADR-011): deadline_rules and holidays. Columns: ADR-006 §2 (the common
// columns of a reference table) and ADR-003 §4 (their own columns). The rows are in packages/db/reference/*.json and come
// in by numbered seed migrations (ADR-006 §4); the constraints, the EXCLUDE, the trigger, the grants and the read-only
// policy are in migrations/0003_reference_framework.sql. periods, submissions and fiscal_years come with their task.
import { DEADLINE_APPLIES_TO } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, date, jsonb, text } from 'drizzle-orm/pg-core';
import { app, oneOf, referenceColumns } from '../app-schema.js';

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
