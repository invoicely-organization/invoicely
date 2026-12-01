// INV-83 К8, the api half: PATCH of the start date of a company with records answers 422 START_DATE_LOCKED and changes
// nothing (ADR-005 §1; ADR-002 §9). M1 has no table of records (documents, journal entries and settlements come with
// M2, M3 and M6), so the record is made up here, as the Agent notes of the task say: CompanyRecords answers "yes". The
// database is a made-up transaction that answers the row of the company and remembers every write.
import { describe, expect, test } from 'vitest';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import type { Database } from '../../common/db/index.js';
import type { Jobs } from '../../common/jobs/index.js';
import { AppError } from '../../common/errors/index.js';
import type { ViesClient } from '../../common/registry/index.js';
import type { ChartService } from '../chart/index.js';
import type { PeriodsService } from '../periods/index.js';
import type { WorkspacesService } from '../workspaces/index.js';
import type { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';

const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e10';
const USER = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01' } as AuthUser;

const ROW = {
  id: COMPANY_ID,
  workspaceId: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02',
  eik: '203456783',
  name: 'Фирма А ЕООД',
  vatNumber: null,
  vatRegisteredFrom: null,
  street: null,
  streetNo: null,
  city: null,
  postalCode: null,
  region: null,
  country: 'BG',
  phone: null,
  email: null,
  startDate: '2026-09-01',
  registeredOn: null,
  version: 1,
  updatedAt: new Date('2026-11-30T08:00:00.000Z'),
  updatedById: USER.id,
  updatedByName: 'Мария Тестова',
};

function service(hasRecords: boolean) {
  const writes: string[] = [];
  const recreated: string[] = [];
  const tx = {
    userId: USER.id,
    companyId: COMPANY_ID,
    query: (text: string) => {
      if (/^\s*update /i.test(text)) {
        writes.push(text);
        return Promise.resolve([{ id: COMPANY_ID }]);
      }
      if (text.includes('from app.companies c')) return Promise.resolve([ROW]);
      return Promise.resolve([{ role: 'accountant' }]);
    },
  };
  const db = { withCompanyTx: (_context: unknown, work: (t: typeof tx) => unknown) => Promise.resolve(work(tx)) };
  const clock = new Clock(true);
  clock.set(new Date('2026-11-30T08:00:00.000Z')); // "днес е 30.11.2026"
  const periods = {
    recreateForCompany: (_tx: unknown, startDate: string) => {
      recreated.push(startDate);
      return Promise.resolve();
    },
  };
  const companies = new CompaniesService(
    db as unknown as Database,
    clock,
    {} as WorkspacesService,
    {} as ViesClient,
    {} as ChartService,
    periods as unknown as PeriodsService,
    { exist: () => Promise.resolve(hasRecords) } as unknown as CompanyRecords,
    // INV-84: the checks after a save are sent through common/jobs; here nothing is sent.
    { enqueueChecks: () => Promise.resolve() } as unknown as Jobs,
  );
  return { companies, writes, recreated };
}

describe('PATCH /companies/{companyId} with a new start date', () => {
  test('К8: a company with a record answers 422 START_DATE_LOCKED; nothing is written and the months stay', async () => {
    const { companies, writes, recreated } = service(true);
    const error: unknown = await companies
      .update(USER, COMPANY_ID, { fields: { startDate: '2026-07-01' }, version: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'START_DATE_LOCKED',
      status: 422,
      message: 'Фирмата има записи. Датата на старт е заключена.',
    }); // К8; ADR-002 §9
    expect(writes).toEqual([]);
    expect(recreated).toEqual([]);
  });

  test('К8: a company with a record says so (startDateLocked) and still takes a change of another field', async () => {
    const { companies, writes, recreated } = service(true);
    expect((await companies.get(USER, COMPANY_ID)).startDateLocked).toBe(true);
    const saved = await companies.update(USER, COMPANY_ID, { fields: { phone: '+359 2 000 0000' }, version: 1 });
    expect(saved.startDateLocked).toBe(true);
    expect(writes).toHaveLength(1);
    expect(recreated).toEqual([]);
    // The same start date sent again is not a change of it.
    await expect(companies.update(USER, COMPANY_ID, { fields: { startDate: '2026-09-01' }, version: 1 })).resolves.toBeDefined();
  });

  test('К7: without records the start date is taken and the months and the year are made again from it', async () => {
    const { companies, writes, recreated } = service(false);
    const saved = await companies.update(USER, COMPANY_ID, { fields: { startDate: '2026-07-01' }, version: 1 });
    expect(saved.startDateLocked).toBe(false);
    expect(writes).toHaveLength(1);
    expect(recreated).toEqual(['2026-07-01']);
  });

  test('К9: a start date against the limits is 400 VALIDATION_FAILED with the text of the screen, and nothing is written', async () => {
    const { companies, writes } = service(false);
    for (const [startDate, message] of [
      ['2027-01-01', 'Датата на старт може да е най-късно до края на следващия месец'],
      ['2025-12-01', 'Датата на старт може да е най-рано 01.01.2026'],
    ] as const) {
      const error: unknown = await companies
        .update(USER, COMPANY_ID, { fields: { startDate }, version: 1 })
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400, details: { fields: [{ path: 'startDate', message }] } });
    }
    expect(writes).toEqual([]);
  });
});
