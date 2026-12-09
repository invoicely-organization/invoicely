// INV-162 "API: поредиците и началният номер": helpers for its tests. The texts are those of the task and of the
// contract of INV-160 it names (packages/shared/src/api/sequences.ts).
//
// Contract these tests assume (INV-160; ADR-009 §1, §2, §4, §5; ADR-003 §8):
// - GET /api/v1/companies/{companyId}/sequences -> 200 { items, nextCursor: null }: invoice, protocol_117, sales_report.
// - PATCH /api/v1/companies/{companyId}/sequences/{kind} with { startNumber, version } -> 200 with the sequence.
// - Tables app.number_sequences (company_id, kind, last_number, width, start_number_set_at, version) and
//   app.issued_numbers (company_id, sequence_id, number, document_id, origin, status, void_reason, voided_by,
//   voided_at), as the table of the task names them; a number is a whole number in the database.
// - The version of a sequence: the contract's versions start at 1 (`versionSchema`), and the mocks of INV-160 the screen
//   of INV-161 is built on answer 1 for a sequence with no start number; so does the api (the task's К1 and К2 say 0,
//   which the schema of the contract refuses).
// - InvoicingService.takeNumber(tx, kind) and invoicingQueries.getSequence, lastIssued take the CompanyTx of the caller.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { expect } from '@playwright/test';
import type * as ClockFile from '../../apps/api/src/common/clock/clock.ts';
import type * as DatabaseFile from '../../apps/api/src/common/db/database.ts';
import type * as InvoicingQueriesFile from '../../apps/api/src/modules/invoicing/invoicing.queries.ts';
import type * as InvoicingServiceFile from '../../apps/api/src/modules/invoicing/invoicing.service.ts';
import { call, type Answer } from './companies';
import { expectContract } from './counterparties';
import { query } from './db';
import { dbUrl, repoRoot } from './env';

// The texts of the task (К3, К4, К7) and of the contract of INV-160 (К5).
export const SEQ = {
  alreadySet: (date: string): string => `Началният номер вече е зададен на ${date} и не се сменя`, // К3
  tooLow: (number: string): string => `Началният номер трябва да е по-голям от ${number}`, // К4
  required: 'Първо задай началния номер на поредицата', // К7
  invalid: 'Номерът е от 1 до 10 цифри и е по-голям от 0', // К5 (INV-160)
} as const;

export const KINDS = ['invoice', 'protocol_117', 'sales_report'] as const; // К1: "в този ред"
export type Kind = (typeof KINDS)[number];

// A sequence with no start number and nothing known (К1).
export const UNSET = { startNumberSetAt: null, lastNumber: null, lastIssueDate: null, nextNumber: null, suggestedStartNumber: '0000000001' } as const;

export interface SequenceAnswer {
  kind: string;
  startNumberSetAt: string | null;
  lastNumber: string | null;
  // INV-226 К18: the date of issue of the document of the last number; null when there is none or it is from elsewhere.
  lastIssueDate: string | null;
  nextNumber: string | null;
  suggestedStartNumber: string | null;
  version: number;
}

export const sequencesPath = (companyId: string): string => `/companies/${companyId}/sequences`;

export function getSequences(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', sequencesPath(companyId));
}

export function patchStartNumber(token: string, companyId: string, kind: string, body: unknown): Promise<Answer> {
  return call(token, 'PATCH', `${sequencesPath(companyId)}/${kind}`, body);
}

export function sequencesOf(a: Answer): SequenceAnswer[] {
  return (a.body as { items?: SequenceAnswer[] } | null)?.items ?? [];
}

// The sequence `kind` of the company as GET /sequences answers it now.
export async function sequenceOf(token: string, companyId: string, kind: Kind): Promise<SequenceAnswer> {
  const found = sequencesOf(await getSequences(token, companyId)).find((s) => s.kind === kind);
  if (found === undefined) throw new Error(`GET /sequences has no ${kind}`);
  return found;
}

// Sets the start number with the version GET /sequences gives (200, by the schema of the contract), the answer.
export async function setStartNumber(token: string, companyId: string, kind: Kind, startNumber: string): Promise<SequenceAnswer> {
  const { version } = await sequenceOf(token, companyId, kind);
  const r = await patchStartNumber(token, companyId, kind, { startNumber, version });
  if (r.status !== 200) throw new Error(`setting the start number: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  expectContract('setSequenceStartNumber', r);
  return r.body as SequenceAnswer;
}

// INV-163: the addition "начални номера" of the seed „Кантора Продажби“, готова (the doc "Регресионни сценарии (E2E):
// M2", „Данните“): "фактури 0000000150, протоколи 0000000029, отчети 0000000001". Set through the api on the company
// of the seed (Фирма А ЕООД of `kantoraProdazhbi`), so the scenarios of the issuing start from these numbers.
export const SEED_START_NUMBERS: Readonly<Record<Kind, string>> = { invoice: '150', protocol_117: '29', sales_report: '1' };

export async function seedStartNumbers(token: string, companyId: string): Promise<void> {
  for (const kind of KINDS) await setStartNumber(token, companyId, kind, SEED_START_NUMBERS[kind]);
}

// "2026-11-30T08:00:00Z" -> "30.11.2026", the day in Bulgaria (the date in the message of К3).
export function bgDay(moment: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(moment));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')}.${part('month')}.${part('year')}`;
}

// The database ------------------------------------------------------------------------------------------------------

export interface SequenceRow {
  id: string;
  companyId: string;
  kind: string;
  lastNumber: number;
  width: number;
  startNumberSetAt: Date | null;
  version: number;
}

export function sequenceRowsOf(companyId: string): Promise<SequenceRow[]> {
  return query<SequenceRow>(
    `select id::text as id, company_id::text as "companyId", kind, last_number::float8 as "lastNumber", width,
            start_number_set_at as "startNumberSetAt", version
       from app.number_sequences where company_id = $1 order by kind`,
    [companyId],
  );
}

// A number the sequence knows from elsewhere (К4: "ред с origin external, сложен от теста"), as the upload of an
// outgoing document of M3 leaves it: the row of the sequence without a start number, and the number in issued_numbers.
// Returns the ids of the two rows.
export async function seedExternalNumber(companyId: string, userId: string, kind: Kind, number: number): Promise<{ sequenceId: string; issuedId: string }> {
  const sequence = await query<{ id: string }>(
    `insert into app.number_sequences (id, created_by, company_id, kind)
     values (app.uuid_v7(), $1, $2, $3)
     on conflict (company_id, kind) do update set kind = excluded.kind returning id::text as id`,
    [userId, companyId, kind],
  );
  const sequenceId = sequence[0]?.id ?? '';
  const issued = await query<{ id: string }>(
    `insert into app.issued_numbers (id, created_by, company_id, sequence_id, number, origin, status)
     values (app.uuid_v7(), $1, $2, $3, $4, 'external', 'issued') returning id::text as id`,
    [userId, companyId, sequenceId, number],
  );
  return { sequenceId, issuedId: issued[0]?.id ?? '' };
}

export async function issuedNumbersOf(companyId: string): Promise<number[]> {
  const rows = await query<{ number: number }>('select number::float8 as number from app.issued_numbers where company_id = $1 order by number', [companyId]);
  return rows.map((r) => r.number);
}

// A file of the api the stack runs: the build of the code of the PR (tools/e2e/stack.mjs builds it into
// apps/api/.e2e-api-<run>). The classes of Nest are loaded from there, as the api itself loads them: Playwright does
// not read their decorators from the source.
export function apiBuild<T>(file: string): T {
  const dir = join(repoRoot(), 'apps/api', `.e2e-api-${process.env.E2E_RUN_ID ?? ''}`);
  return createRequire(join(repoRoot(), 'apps/api/package.json'))(join(dir, file)) as T;
}

// The service of module invoicing as the issuing of INV-167 will hold it. `takeNumber` works in the CompanyTx it is
// given, so the Database of the service opens no connection here.
export function invoicingService(): InvoicingServiceFile.InvoicingService {
  const { InvoicingService } = apiBuild<typeof InvoicingServiceFile>('modules/invoicing/invoicing.service.js');
  const { Database } = apiBuild<typeof DatabaseFile>('common/db/database.js');
  const { Clock } = apiBuild<typeof ClockFile>('common/clock/clock.js');
  return new InvoicingService(new Database(dbUrl(), 0), new Clock(false));
}

// The queries of module invoicing from the build too: since INV-226 they read the dates of issue through module
// documents, whose Nest classes Playwright cannot load from the source.
export function invoicingQueries(): typeof InvoicingQueriesFile {
  return apiBuild<typeof InvoicingQueriesFile>('modules/invoicing/invoicing.queries.js');
}

// What a refused takeNumber throws: the AppError of the api (code, status, message).
export async function expectAppError(work: Promise<unknown>, expected: { code: string; status: number; message: string }): Promise<void> {
  await expect(work).rejects.toMatchObject(expected);
}
