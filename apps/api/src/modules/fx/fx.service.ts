import { Injectable } from '@nestjs/common';
import { type PublishedRate, rateOn } from '@invoicely/domain/fx';
import { EURO } from '@invoicely/shared';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx } from '../../common/db/index.js';
import { jobLog, safeErrorText } from '../../common/jobs/index.js';
import { ECB_HISTORY_URL, ECB_LAST_90_DAYS_URL, ecbRatesOf, fetchEcbFile } from './ecb.js';
import * as repository from './fx.repository.js';

// The first day rates are kept for: since 1.1.2026 the sums of a document are in euro by the rate of the ECB (ЗДДС
// чл. 26, ал. 6); before it they were in lev by the rate of the БНБ, which Invoicely never kept.
export const FX_RATES_SINCE = '2026-01-01';

// How long after a load the table counts as holding everything the ECB has published. The ECB publishes once a
// working day, at around 16:00 CET, and lets its files be cached for 5 minutes.
const FRESH_MS = 10 * 60 * 1000;

// The rates of exchange: the rate of a currency for a date, and the loading of what the ECB has published.
//
// The table is filled by `load`, which the job fx.rates runs (by the clock on a working day, and at the first login of
// a day: FxJobs). `load` never assumes it ran the day before: it reads the last day the table has and takes every day
// the ECB published after it, so an api that slept for days or weeks (the free plan) catches up in one run.
//
// A rate is given only when the table is known to hold everything published up to the date asked: it has a later
// rate, or it was loaded in the last minutes. Otherwise the answer waits for a load first, so a document never takes
// an old rate because the api has just woken up and the job has not run yet.
@Injectable()
export class FxService {
  // When this process last loaded with success, in ms; null before the first load.
  private loadedAt: number | null = null;
  private loading: Promise<number> | null = null;

  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // The rate of `currency` for the day `date`: the last one the ECB published on that day or before it (rateOn of
  // packages/domain). Null for the euro, for a day after today in Sofia, for a currency the ECB does not publish, and
  // when the rates could not be loaded now (the ECB does not answer): the document then says the rate is missing
  // rather than take a wrong one.
  async rateOn(tx: CompanyTx | SystemCompanyTx, currency: string, date: string): Promise<PublishedRate | null> {
    const today = sofiaDate(this.clock.now());
    if (currency === EURO || date > today) return null;
    const latest = await repository.findLatestDate(tx);
    if ((latest === null || latest < date) && !this.loadedLately()) {
      try {
        await this.load();
      } catch (error) {
        jobLog.error({ event: 'fx.load-failed', scope: 'server', error: safeErrorText(error) });
        return null;
      }
    }
    return rateOn(await repository.findRatesUpTo(tx, currency, date), { currency, date, today });
  }

  // Loads what the ECB has published and the table does not have; how many rates it wrote. One load at a time: a
  // second caller waits for the one that runs. Running it twice adds nothing.
  load(): Promise<number> {
    this.loading ??= this.loadMissing().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async loadMissing(): Promise<number> {
    const latest = await this.db.withSystemTx((tx) => repository.findLatestDate(tx));
    // The table has every day up to `from`; an empty one starts at the first day rates are kept for.
    const from = latest ?? FX_RATES_SINCE;
    const recent = ecbRatesOf(await fetchEcbFile(ECB_LAST_90_DAYS_URL), '');
    // The file of the last 90 days is enough when it reaches back to `from`; else the whole history is read.
    const published = recent.some((rate) => rate.date <= from) ? recent : ecbRatesOf(await fetchEcbFile(ECB_HISTORY_URL), from);
    const missing = published.filter((rate) => rate.date >= FX_RATES_SINCE && (latest === null || rate.date > latest));
    const at = this.clock.now();
    const written = await this.db.withSystemTx((tx) => repository.insertRates(tx, missing, at));
    this.loadedAt = at.getTime();
    return written;
  }

  private loadedLately(): boolean {
    return this.loadedAt !== null && this.clock.now().getTime() - this.loadedAt < FRESH_MS;
  }
}
