import { type FxRateSource, LEV } from '@invoicely/shared';

// A rate as it was published: units of the currency for one euro ("1.0733"), with its date and where it comes from.
export interface PublishedRate {
  readonly currency: string;
  // 'YYYY-MM-DD': the day the rate is of.
  readonly date: string;
  // A decimal as text with a point, as published.
  readonly rate: string;
  readonly source: FxRateSource;
}

// The rate of the lev to the euro: fixed at 1,95583 leva for one euro, the rate of the currency board and of the change
// to the euro. It is the same on every date and is never looked up among the rates of the ECB (ADR-0006).
export const LEV_PER_EURO = '1.95583';

// The first day the euro is the currency of Bulgaria (ЗВЕРБ чл. 4 and § 60). Before it the
// tax base in another currency was its value in leva (ЗДДС чл. 26, ал. 6 until 31.12.2025), and from it the documents
// state the base and the VAT in euro (ЗДДС чл. 114, ал. 5).
export const EURO_SINCE = '2026-01-01';

// The rate of `currency` for the day `date`, among the published ones: the last one of that day or before it, so a day
// the ECB does not publish on (a Saturday, a Sunday, a holiday) takes the rate before it (ЗДДС чл. 26, ал. 6: the last
// rate published at the moment the tax becomes due). A date after `today` (the day in Sofia) has no rate yet: one is
// published for it later. Null also when nothing is published for the currency up to the date; the euro has no rate.
// The lev has its fixed rate on any date.
export function rateOn(
  published: readonly PublishedRate[],
  ask: { readonly currency: string; readonly date: string; readonly today: string },
): PublishedRate | null {
  if (ask.currency === LEV) return { currency: LEV, date: ask.date, rate: LEV_PER_EURO, source: 'fixed' };
  if (ask.date > ask.today) return null;
  let last: PublishedRate | null = null;
  for (const rate of published) {
    if (rate.currency !== ask.currency || rate.date > ask.date) continue;
    if (last === null || rate.date > last.date) last = rate;
  }
  return last;
}
