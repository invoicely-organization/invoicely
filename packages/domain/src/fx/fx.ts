import type { FxRateSource } from '@invoicely/shared';

// A rate as it was published: units of the currency for one euro ("1.0733"), with its date and where it comes from.
export interface PublishedRate {
  readonly currency: string;
  // 'YYYY-MM-DD': the day the rate is of.
  readonly date: string;
  // A decimal as text with a point, as published.
  readonly rate: string;
  readonly source: FxRateSource;
}

// The rate of `currency` for the day `date`, among the published ones: the last one of that day or before it, so a day
// the ECB does not publish on (a Saturday, a Sunday, a holiday) takes the rate before it (ЗДДС чл. 26, ал. 6: the last
// rate published at the moment the tax becomes due). A date after `today` (the day in Sofia) has no rate yet: one is
// published for it later. Null also when nothing is published for the currency up to the date; the euro has no rate.
export function rateOn(
  published: readonly PublishedRate[],
  ask: { readonly currency: string; readonly date: string; readonly today: string },
): PublishedRate | null {
  if (ask.date > ask.today) return null;
  let last: PublishedRate | null = null;
  for (const rate of published) {
    if (rate.currency !== ask.currency || rate.date > ask.date) continue;
    if (last === null || rate.date > last.date) last = rate;
  }
  return last;
}
