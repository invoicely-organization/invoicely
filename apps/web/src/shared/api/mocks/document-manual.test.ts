// INV-133 К8 (the mock of POST /documents/manual and its variants) and К9 (its answers pass the zod schema of the
// route; errors in the format of ADR-002 §8). The schema is tested in packages/shared/src/api/document-upload.test.ts.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mock is in `mocks/document-manual.mocks.ts` (INV-106: `<resource>.mocks.ts`; the task calls it
//   `mocks/document-manual.ts`), listed in handlers.ts under the resource `document-manual`.
// - The file exports `documentManualVariants`: variant name -> MSW handlers put in front of the common list (as
//   `mockServer.use(...variant)`), with the names 'description-too-short' and 'date-in-future'.
// - The field errors come as 400 VALIDATION_FAILED with `details.fields` [{ path, code, message }] (ADR-001 §11).
import { getResponse, type HttpHandler } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import { documentManualVariants } from './document-manual.mocks';
import { handlers } from './handlers';

const MANUAL_PATH = '/companies/{companyId}/documents/manual'; // "Какво правим": POST /documents/manual
const COMPANY_ID = '0193e7c3-5e6f-7a81-9b8c-9d0e1f2a3b41'; // a made-up company (UUID v7)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The texts of the task's table of codes.
const MSG_DESCRIPTION_SHORT = 'Опиши разхода с поне 10 знака';
const MSG_DATE_IN_FUTURE = 'Датата не може да е в бъдещето';

// The example of the table of fields: "Материали от магазин, платени с картата на фирмата", 27,93 €, card.
const MANUAL_EXAMPLE = {
  issueDate: '2026-11-28',
  grossCents: 2793,
  currency: 'EUR',
  description: 'Материали от магазин, платени с картата на фирмата',
  paymentMethod: 'card',
};

type Body = Record<string, unknown>;

function isRecord(value: unknown): value is Body {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): Body {
  if (!isRecord(value)) throw new Error(`not an object: ${JSON.stringify(value)}`);
  return value;
}

function route(): ApiRoute {
  const found = routes.find((r) => r.method === 'POST' && r.path === MANUAL_PATH);
  if (found === undefined) throw new Error(`no POST ${MANUAL_PATH} in the registry`);
  return found;
}

function variant(name: string): readonly HttpHandler[] {
  const found = Object.entries(documentManualVariants).find(([n]) => n === name)?.[1];
  if (found === undefined) throw new Error(`mocks/document-manual has no variant "${name}"`);
  return found;
}

async function createManual(body: unknown, extra: readonly HttpHandler[] = []): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1/companies/${COMPANY_ID}/documents/manual`, apiBaseUrl).href;
  const req = new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }, // "Трите POST маршрута ..."
    body: JSON.stringify(body),
  });
  const res = await getResponse([...extra, ...handlers], req);
  if (res === undefined) throw new Error(`no mock answers POST ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

function fieldsOf(body: unknown): unknown[] {
  const fields = asRecord(asRecord(asRecord(body)['error'])['details'])['fields'];
  if (!Array.isArray(fields)) throw new Error(`no details.fields in ${JSON.stringify(body)}`);
  return fields;
}

describe('К8: the mock of POST /documents/manual', () => {
  test('К8: the valid expense answers 201 with documentId', async () => {
    const { status, body } = await createManual(MANUAL_EXAMPLE);
    expect(status).toBe(201); // К8
    expect(String(asRecord(body)['documentId'])).toMatch(UUID); // К8 "с documentId"
  });

  test('К8: the variant description-too-short answers 400 VALIDATION_FAILED with DESCRIPTION_TOO_SHORT on description', async () => {
    const { status, body } = await createManual({ ...MANUAL_EXAMPLE, description: 'Кафе' }, variant('description-too-short'));
    expect(status).toBe(400); // the table of codes
    expect(asRecord(asRecord(body)['error'])['code']).toBe('VALIDATION_FAILED'); // "Грешките по поле идват като 400 VALIDATION_FAILED"
    expect(fieldsOf(body)).toContainEqual({ path: 'description', code: 'DESCRIPTION_TOO_SHORT', message: MSG_DESCRIPTION_SHORT }); // К8
  });

  test('К8: the variant date-in-future answers 400 VALIDATION_FAILED with DATE_IN_FUTURE on issueDate', async () => {
    const { status, body } = await createManual({ ...MANUAL_EXAMPLE, issueDate: '2026-12-02' }, variant('date-in-future'));
    expect(status).toBe(400);
    expect(asRecord(asRecord(body)['error'])['code']).toBe('VALIDATION_FAILED');
    expect(fieldsOf(body)).toContainEqual({ path: 'issueDate', code: 'DATE_IN_FUTURE', message: MSG_DATE_IN_FUTURE }); // К8
  });
});

describe('an empty required field of POST /documents/manual', () => {
  // "Празно задължително поле дава съществуващия код с „Задължително поле“": the code REQUIRED of INV-116.
  const REQUIRED = { path: 'grossCents', code: 'REQUIRED', message: 'Задължително поле' };

  test.each([
    ['missing', Object.fromEntries(Object.entries(MANUAL_EXAMPLE).filter(([k]) => k !== 'grossCents'))],
    ['null', { ...MANUAL_EXAMPLE, grossCents: null }],
  ])('a %s grossCents answers 400 VALIDATION_FAILED with REQUIRED and „Задължително поле“', async (_name, body) => {
    const answer = await createManual(body);
    expect(answer.status).toBe(400);
    expect(fieldsOf(answer.body)).toEqual([REQUIRED]);
    expect(responseIssues(route(), answer.status, answer.body)).toEqual([]);
  });

  test.each([[null], ['']])('an empty optional fileId (%j) is not an error: 201', async (fileId) => {
    const answer = await createManual({ ...MANUAL_EXAMPLE, fileId });
    expect(answer.status).toBe(201);
  });

  test('a wrong optional fileId is refused with the code of the check, not REQUIRED', async () => {
    const answer = await createManual({ ...MANUAL_EXAMPLE, fileId: 'faktura-telekom.pdf' });
    expect(answer.status).toBe(400);
    const fields = fieldsOf(answer.body).map((f) => asRecord(f));
    expect(fields.map((f) => f['path'])).toEqual(['fileId']);
    expect(fields[0]?.['code']).not.toBe('REQUIRED');
  });

  test('the date after today in Sofia answers DATE_IN_FUTURE without a variant', async () => {
    const answer = await createManual({ ...MANUAL_EXAMPLE, issueDate: '2999-01-01' });
    expect(answer.status).toBe(400);
    expect(fieldsOf(answer.body)).toEqual([{ path: 'issueDate', code: 'DATE_IN_FUTURE', message: MSG_DATE_IN_FUTURE }]);
  });

  test('a description of spaces only answers REQUIRED on description', async () => {
    const answer = await createManual({ ...MANUAL_EXAMPLE, description: '   ' });
    expect(answer.status).toBe(400);
    expect(fieldsOf(answer.body)).toEqual([{ path: 'description', code: 'REQUIRED', message: 'Задължително поле' }]);
  });
});

describe('К9: every answer of mocks/document-manual passes the schema of its route', () => {
  test('К9: the valid expense', async () => {
    const answer = await createManual(MANUAL_EXAMPLE);
    expect(responseIssues(route(), answer.status, answer.body)).toEqual([]); // К9
  });

  test.each([
    ['description-too-short', { ...MANUAL_EXAMPLE, description: 'Кафе' }],
    ['date-in-future', { ...MANUAL_EXAMPLE, issueDate: '2026-12-02' }],
  ])('К9: the variant %s, in the error format of ADR-002 §8', async (name, body) => {
    const answer = await createManual(body, variant(name));
    expect(responseIssues(route(), answer.status, answer.body)).toEqual([]); // К9
  });
});
