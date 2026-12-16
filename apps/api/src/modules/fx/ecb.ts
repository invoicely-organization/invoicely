import type { PublishedRate } from '@invoicely/domain/fx';

// The euro foreign exchange reference rates of the European Central Bank, as its page describes them
// (https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html, read
// 16.12.2026): units of each currency for one euro, updated at around 16:00 CET on every working day (the
// concertation is at around 14:10 CET), not on the closing days of TARGET. The same XML is served for the last day,
// for the last 90 days and for the whole history since 1999; a day without rates (a weekend, a holiday) is simply not
// in the files.
const ECB_FILES = 'https://www.ecb.europa.eu/stats/eurofxref';
// The last working days, about 70 KB: enough for an api that slept less than three months.
export const ECB_LAST_90_DAYS_URL = `${ECB_FILES}/eurofxref-hist-90d.xml`;
// Every day since 1999, about 8 MB: for an empty table and for a longer sleep.
export const ECB_HISTORY_URL = `${ECB_FILES}/eurofxref-hist.xml`;
export const ECB_TIMEOUT_MS = 20_000;

// <Cube time="2026-12-15"> opens a day and <Cube currency="USD" rate="1.0733"/> is a rate of it; the file of the day
// writes the attributes in single quotes, the files of the history in double ones.
const CUBE = /<Cube\s+time=(["'])(\d{4}-\d{2}-\d{2})\1\s*>|<Cube\s+currency=(["'])([A-Z]{3})\3\s+rate=(["'])([^"']*)\5\s*\/>/g;
// A rate fits numeric(18,6) as it is published: it is refused, never rounded.
const RATE = /^\d{1,12}(\.\d{1,6})?$/;

// The rates of a file of the ECB for the days from `since` on ('YYYY-MM-DD'), as published. A text with no day in it is
// not the file (the page of an error): it is refused, so a broken answer is never read as "nothing new".
export function ecbRatesOf(xml: string, since: string): PublishedRate[] {
  const rates: PublishedRate[] = [];
  let date: string | null = null;
  let days = 0;
  for (const [, , day, , currency, , rate] of xml.matchAll(CUBE)) {
    if (day !== undefined) {
      date = day;
      days += 1;
    } else if (date === null || currency === undefined || rate === undefined || !RATE.test(rate) || !/[1-9]/.test(rate)) {
      throw new Error(`The file of the ECB has a rate that cannot be read (${currency ?? '?'} on ${date ?? '?'})`);
    } else if (date >= since) {
      rates.push({ currency, date, rate, source: 'ecb' });
    }
  }
  if (days === 0) throw new Error('The answer of the ECB is not a file of reference rates');
  return rates;
}

// The text of a file of the ECB; an answer other than 200 and a silence longer than the limit are errors.
export async function fetchEcbFile(url: string): Promise<string> {
  const response = await fetch(url, { headers: { accept: 'text/xml' }, signal: AbortSignal.timeout(ECB_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The ECB answered ${String(response.status)} for ${url}`);
  return response.text();
}
