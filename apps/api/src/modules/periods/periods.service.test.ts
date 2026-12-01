// INV-83: what PeriodsService writes for a company (К2, К3, К4, К7) and the method ensureNextMonth it gives to
// tasks.refresh (ADR-005 §1; the nightly call itself is INV-86). The transaction is made up: it remembers the rows of
// every insert, so the test reads what would be written. The same against the database: e2e/scenarios/inv83-start.spec.ts.
import { describe, expect, test } from 'vitest';
import { Clock } from '../../common/clock/index.js';
import type { CompanyTx, Database } from '../../common/db/index.js';
import { PeriodsService } from './periods.service.js';

interface Written {
  periods: string[];
  years: unknown[][];
  deletes: string[];
}

function service(now: string) {
  const written: Written = { periods: [], years: [], deletes: [] };
  const tx = {
    userId: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
    companyId: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e10',
    query: (text: string, values: unknown[]) => {
      if (/insert into app\.periods/.test(text)) {
        const kinds = values[1] as string[];
        const months = values[2] as string[];
        written.periods.push(...months.map((m, i) => `${m} ${kinds[i] ?? ''}`));
      } else if (/insert into app\.fiscal_years/.test(text)) {
        written.years.push(values.slice(4));
      } else if (/^delete from app\.(\w+)/.test(text)) {
        written.deletes.push(/^delete from app\.(\w+)/.exec(text)?.[1] ?? '');
      }
      return Promise.resolve([]);
    },
  } as unknown as CompanyTx;
  const clock = new Clock(true);
  clock.set(new Date(now));
  return { periods: new PeriodsService({} as Database, clock), tx, written };
}

const TODAY = '2026-11-30T08:00:00.000Z'; // "днес е 30.11.2026", 10:00 in Sofia

describe('PeriodsService', () => {
  test('К2, К3: start 01.09.2026 on 30.11.2026 writes 09.2026 to 12.2026 of both kinds and the year 2026 from 01.01.2026', async () => {
    const { periods, tx, written } = service(TODAY);
    await periods.createForCompany(tx, '2026-09-01', '2026-01-01');
    expect(written.periods).toEqual([
      '2026-09 accounting', '2026-09 vat', '2026-10 accounting', '2026-10 vat',
      '2026-11 accounting', '2026-11 vat', '2026-12 accounting', '2026-12 vat',
    ]); // К2
    expect(written.years).toEqual([[2026, '2026-01-01', '2026-12-31']]); // К3: year, start, end
  });

  test('К4: with the fiscal year start 15.03.2026 (from "Регистрирана на", firstFiscalYear) and the start 15.03.2026 the year is written from 15.03.2026, the first month 03.2026', async () => {
    const { periods, tx, written } = service(TODAY);
    await periods.createForCompany(tx, '2026-03-15', '2026-03-15');
    expect(written.periods[0]).toBe('2026-03 accounting'); // К4
    expect(written.years).toEqual([[2026, '2026-03-15', '2026-12-31']]); // К4
  });

  test('К7: a new start date removes the months and the year, then writes them from 01.07.2026', async () => {
    const { periods, tx, written } = service(TODAY);
    await periods.recreateForCompany(tx, '2026-07-01', '2026-01-01');
    expect(written.deletes).toEqual(['periods', 'fiscal_years']); // К7: "създадена наново"
    expect(written.periods[0]).toBe('2026-07 accounting'); // К7: "месеците започват от 07.2026"
    expect(written.years).toEqual([[2026, '2026-01-01', '2026-12-31']]);
  });

  test('ensureNextMonth: on 30.11.2026 the rows of 12.2026; on 01.12.2026 at 00:30 in Sofia those of 01.2027', async () => {
    const november = service(TODAY);
    await november.periods.ensureNextMonth(november.tx);
    expect(november.written.periods).toEqual(['2026-12 accounting', '2026-12 vat']); // ADR-005 §1 "следващия месец"
    const december = service('2026-11-30T22:30:00.000Z');
    await december.periods.ensureNextMonth(december.tx);
    expect(december.written.periods).toEqual(['2027-01 accounting', '2027-01 vat']); // by the day in Bulgaria
  });
});
