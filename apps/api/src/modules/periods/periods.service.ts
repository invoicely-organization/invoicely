import { Injectable } from '@nestjs/common';
import { PERIOD_KINDS, type PeriodList } from '@invoicely/shared';
import { companyPeriods, firstFiscalYear, sofiaDate } from '@invoicely/domain/calendar';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import * as repository from './periods.repository.js';

// The scenarios of module periods; the only writer of periods and fiscal_years (ADR-011). It never reads the table
// companies: the dates come in as arguments (ADR-005 §1).
@Injectable()
export class PeriodsService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // The months of a new company, from the month of `startDate` to the month after the current one, one row per kind,
  // all open, and the fiscal year of the start date from `fiscalYearStart` (ADR-005 §1: `createForCompany(tx,
  // startDate, fiscalYearStart)`; ADR-003 §3). The year, its start and its end are the rule of domain (firstFiscalYear):
  // `fiscalYearStart` is in the year of the start date, so the rule gives it back as the start. In the transaction that
  // creates the company.
  async createForCompany(tx: CompanyTx, startDate: string, fiscalYearStart: string): Promise<void> {
    const at = this.clock.now();
    await this.insertMonths(tx, companyPeriods(startDate, sofiaDate(at)), at);
    await repository.insertFiscalYear(tx, { id: uuidV7(at.getTime()), ...firstFiscalYear(startDate, fiscalYearStart), at });
  }

  // The start date changed while the company has no records: its months and its fiscal year are made again, in the
  // transaction of the change (ADR-005 §1). The caller has checked that the company has no records.
  async recreateForCompany(tx: CompanyTx, startDate: string, fiscalYearStart: string): Promise<void> {
    await repository.deleteAll(tx);
    await this.createForCompany(tx, startDate, fiscalYearStart);
  }

  // The rows of the month after the current one, when they are missing (ADR-005 §1: every night, from tasks.refresh,
  // in the transaction of the system).
  async ensureNextMonth(tx: CompanyTx | SystemCompanyTx): Promise<void> {
    const at = this.clock.now();
    const today = sofiaDate(at);
    await this.insertMonths(tx, companyPeriods(today, today).slice(-1), at);
  }

  // GET /companies/{companyId}/periods: the months by month and kind, and the fiscal years; the guard checked the access.
  async list(user: AuthUser, companyId: string): Promise<PeriodList> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => ({
      items: await repository.listPeriods(tx),
      nextCursor: null,
      fiscalYears: await repository.listFiscalYears(tx),
    }));
  }

  private async insertMonths(tx: CompanyTx | SystemCompanyTx, months: readonly string[], at: Date): Promise<void> {
    const rows = months.flatMap((period) => PERIOD_KINDS.map((kind) => ({ id: uuidV7(at.getTime()), kind, period })));
    await repository.insertPeriods(tx, rows, at);
  }
}
