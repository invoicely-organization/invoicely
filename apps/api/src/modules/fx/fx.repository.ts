import type { PublishedRate } from '@invoicely/domain/fx';
import type { CompanyTx, SystemCompanyTx, SystemTx } from '../../common/db/index.js';
import type { TableSpan } from './freshness.js';

// The queries of module fx on its table fx_rates, private to the module. The table is of no company: every transaction
// of the api reads it, only one of the system writes it (the policies of its migration).

type ReadTx = CompanyTx | SystemCompanyTx | SystemTx;

// The rates of the ECB are the only ones read and written today.
const SOURCE = 'ecb';

// How far back from a date its rate is looked for. The ECB misses a few days in a row at most (Easter: Friday to
// Monday), so a currency with no rate in two weeks is one the ECB stopped publishing (the rouble since 2.3.2022): it
// has no rate, not its last one from years ago.
const LOOK_BACK_DAYS = 14;

// The first and the last day the table has rates for; both null for an empty table.
export async function findSpan(tx: ReadTx): Promise<TableSpan> {
  const rows = await tx.query<TableSpan>(
    'select min(rate_date)::text as earliest, max(rate_date)::text as latest from app.fx_rates where source = $1',
    [SOURCE],
  );
  return rows[0] ?? { earliest: null, latest: null };
}

// The rates of `currency` of the two weeks up to `date`: which of them the date takes is the rule's (rateOn of
// packages/domain). The rate is numeric(18,6) as text: "1.073300".
export async function findRatesUpTo(tx: ReadTx, currency: string, date: string): Promise<PublishedRate[]> {
  return tx.query<PublishedRate>(
    `select currency, rate_date::text as date, rate::text as rate, source
       from app.fx_rates
      where source = $1 and currency = $2 and rate_date <= $3::date and rate_date > $3::date - $4::int
      order by rate_date desc`,
    [SOURCE, currency, date, LOOK_BACK_DAYS],
  );
}

// Writes the rates the table does not have yet; how many it wrote. A rate that is there stays as it is: a published
// rate is never changed, so loading the same file twice adds nothing.
export async function insertRates(tx: SystemTx, rates: readonly PublishedRate[], at: Date): Promise<number> {
  if (rates.length === 0) return 0;
  const rows = await tx.query<{ currency: string }>(
    `insert into app.fx_rates (currency, rate_date, rate, source, created_at)
     select r.currency, r.date, r.rate, r.source, $2
       from jsonb_to_recordset($1::jsonb) as r(currency text, date date, rate numeric(18,6), source text)
     on conflict do nothing
     returning currency`,
    [JSON.stringify(rates), at],
  );
  return rows.length;
}
