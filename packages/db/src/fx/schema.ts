// The table of module fx: fx_rates, the published rates of exchange. It is of no company: every company reads the
// same rates, so the isolation by company (ADR-0005) does not apply to it. RLS and the grants are in the SQL migration.
import { FX_RATE_SOURCES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, date, numeric, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { app, oneOf } from '../app-schema.js';

// A rate as its source published it: units of the currency for one euro on one day ("1.073300" USD on 15.12.2026), never
// changed after. The ECB publishes on working days only: a day without a row takes the last row before it (rateOn of
// packages/domain). `created_at` is when the job of module fx wrote the row.
export const fxRates = app.table(
  'fx_rates',
  {
    currency: text('currency').notNull(),
    rateDate: date('rate_date', { mode: 'string' }).notNull(),
    rate: numeric('rate', { precision: 18, scale: 6 }).notNull(),
    source: text('source', { enum: FX_RATE_SOURCES }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'fx_rates_pkey', columns: [t.source, t.currency, t.rateDate] }),
    check('fx_rates_currency_check', sql`${sql.identifier(t.currency.name)} ~ '^[A-Z]{3}$'`),
    check('fx_rates_rate_check', sql`${sql.identifier(t.rate.name)} > 0`),
    check('fx_rates_source_check', oneOf(t.source, FX_RATE_SOURCES)),
  ],
);
