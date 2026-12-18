import { Injectable } from '@nestjs/common';
import { type PublishedRate, rateOn } from '@invoicely/domain/fx';
import { EURO, LEV } from '@invoicely/shared';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx } from '../../common/db/index.js';
import { jobLog, safeErrorText } from '../../common/jobs/index.js';
import { ECB_HISTORY_URL, ECB_LAST_90_DAYS_URL, ecbRatesOf, fetchEcbFile } from './ecb.js';
import { type LoadMemory, knowsRatesUpTo, shouldLoad } from './freshness.js';
import * as repository from './fx.repository.js';

// The first day rates are kept for: since 1.1.2026 the sums of a document are in euro by the rate of the ECB (ЗДДС
// чл. 26, ал. 6); before it they were in lev by the rate of the БНБ, which Invoicely never kept.
export const FX_RATES_SINCE = '2026-01-01';

// How long a request waits for a load it started or joined. A load that takes longer goes on by itself and the request
// answers without a rate; the next one finds what it loaded.
const LOAD_WAIT_MS = 5_000;

// The rates of exchange: the rate of a currency for a date, and the loading of what the ECB has published.
//
// The table is filled by `load`, which the job fx.rates runs (by the clock on a working day, and at the first login of
// a day: FxJobs). `load` never assumes it ran the day before: it reads the last day the table has and takes every day
// the ECB published after it, so an api that slept for days or weeks (the free plan) catches up in one run.
//
// A rate is given only when the table is known to hold everything published up to the date asked: it has a later
// rate, or it was loaded in the last minutes (knowsRatesUpTo). A request that needs a rate calls `refresh` first,
// outside its transaction: it loads when the table is not known to reach the date, so a document never takes an old
// rate because the api has just woken up and the job has not run yet. `rateOn` only reads: inside a transaction, which
// may hold the lock of a sequence, nothing waits for the ECB. A load that failed is remembered for a while, so the
// requests do not each wait for an ECB that is down: they say the rate is missing.
@Injectable()
export class FxService {
  // The last load of this process that succeeded and the last one that failed, in ms.
  private memory: LoadMemory = { loadedAt: null, failedAt: null };
  private loading: Promise<number> | null = null;

  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // Before the transaction of a request that needs the rate of `currency` for the day `date`: loads what the ECB has
  // published when the table is not known to reach that day. It never fails and never waits long: without a load the
  // rate is missing (`rateOn` gives null) and the document says so.
  async refresh(currency: string, date: string): Promise<void> {
    if (currency === EURO || currency === LEV || date > sofiaDate(this.clock.now())) return;
    const latest = await this.db.withSystemTx((tx) => repository.findLatestDate(tx));
    if (!shouldLoad(date, latest, this.memory, this.clock.now().getTime())) return;
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LOAD_WAIT_MS);
    });
    // A failed load is logged and remembered by `load`.
    await Promise.race([this.load().then(noop, noop), waited]);
    clearTimeout(timer);
  }

  // The rate of `currency` for the day `date`: the last one the ECB published on that day or before it (rateOn of
  // packages/domain). Null for the euro, for a day after today in Sofia, for a currency the ECB does not publish, and
  // while the table is not known to hold everything published up to that day (nobody called `refresh`, or the ECB
  // does not answer): the document then says the rate is missing rather than take a wrong one. It only reads. The lev
  // is never looked up: its rate is the fixed one on any date.
  async rateOn(tx: CompanyTx | SystemCompanyTx, currency: string, date: string): Promise<PublishedRate | null> {
    const today = sofiaDate(this.clock.now());
    if (currency === LEV) return rateOn([], { currency, date, today });
    if (currency === EURO || date > today) return null;
    const latest = await repository.findLatestDate(tx);
    if (!knowsRatesUpTo(date, latest, this.memory, this.clock.now().getTime())) return null;
    return rateOn(await repository.findRatesUpTo(tx, currency, date), { currency, date, today });
  }

  // Loads what the ECB has published and the table does not have; how many rates it wrote. One load at a time: a
  // second caller waits for the one that runs. Running it twice adds nothing.
  load(): Promise<number> {
    this.loading ??= this.loadMissing()
      .catch((error: unknown) => {
        this.memory = { ...this.memory, failedAt: this.clock.now().getTime() };
        jobLog.error({ event: 'fx.load-failed', scope: 'server', error: safeErrorText(error) });
        throw error;
      })
      .finally(() => {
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
    this.memory = { loadedAt: at.getTime(), failedAt: null };
    return written;
  }
}

function noop(): void {
  // The answer of a load is not the caller's.
}
