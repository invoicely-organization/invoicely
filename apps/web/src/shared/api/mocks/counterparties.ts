import {
  COUNTERPARTY_MESSAGES,
  type Counterparty,
  type NewCounterparty,
  compareCounterpartyNames,
  counterpartiesQuerySchema,
  counterpartyAfterChanges,
  counterpartyIdTypeOf,
  counterpartyMatches,
  createCounterpartySchema,
  fieldErrorsOf,
  updateCounterpartySchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { errorAnswer, validationFailed, withoutKey } from './common';

// The mocks of the counterparties of a company (INV-132): GET and POST /counterparties, GET and PATCH
// /counterparties/{counterpartyId} and POST .../vies-check. The four counterparties are the made-up data of the task
// (ЕИК with the right check digit); the ids are made up. The mocks keep no state: a created or changed counterparty is
// answered, not stored. The rules are those of the contract (the schemas, `counterpartyAfterChanges`,
// `counterpartyIdTypeOf`, `counterpartyMatches`), so the mock and the api answer alike.

const COUNTERPARTIES: readonly Counterparty[] = [
  {
    id: '0193d132-0001-7a00-8000-000000000001',
    type: 'bg_company',
    idType: 10,
    name: 'Клиент Едно ООД',
    nameLatin: 'Klient Edno OOD',
    eik: '999000113',
    vatNumber: 'BG999000113',
    registrationNumber: null,
    country: 'BG',
    street: 'ул. Тестова',
    streetNumber: '5',
    city: 'София',
    postalCode: '1000',
    region: null,
    ibans: ['BG75FINV91501012345678'],
    relatedPartyFrom: null,
    relatedPartyTo: null,
    lastViesCheck: null,
    version: 1,
  },
  {
    id: '0193d132-0002-7a00-8000-000000000002',
    type: 'bg_company',
    idType: 10,
    name: 'Клиент Две ЕООД',
    nameLatin: null,
    eik: '999000120',
    vatNumber: null,
    registrationNumber: null,
    country: 'BG',
    street: null,
    streetNumber: null,
    city: null,
    postalCode: null,
    region: null,
    ibans: [],
    relatedPartyFrom: null,
    relatedPartyTo: null,
    lastViesCheck: null,
    version: 1,
  },
  {
    id: '0193d132-0003-7a00-8000-000000000003',
    type: 'eu_company',
    idType: 11,
    name: 'Kunde GmbH',
    nameLatin: null,
    eik: null,
    vatNumber: 'DE999000138',
    registrationNumber: null,
    country: 'DE',
    street: 'Teststraße',
    streetNumber: '1',
    city: 'Berlin',
    postalCode: '10115',
    region: null,
    ibans: [],
    relatedPartyFrom: null,
    relatedPartyTo: null,
    lastViesCheck: null,
    version: 1,
  },
  {
    id: '0193d132-0004-7a00-8000-000000000004',
    type: 'person',
    idType: 15,
    name: 'Иван Тестов',
    nameLatin: null,
    eik: null,
    vatNumber: null,
    registrationNumber: null,
    country: 'BG',
    street: 'ул. Тестова',
    streetNumber: '9',
    city: 'Пловдив',
    postalCode: '4000',
    region: null,
    ibans: [],
    relatedPartyFrom: null,
    relatedPartyTo: null,
    lastViesCheck: null,
    version: 1,
  },
];

// The id of a new counterparty in the mock.
const NEW_COUNTERPARTY_ID = '0193d132-00ff-7a00-8000-0000000000ff';

// "Now" of the mock: 01.12.2026, 10:05 in Sofia (INV-138 К10 "Валиден във VIES на 01.12.2026, 10:05").
const CHECKED_AT = '2026-12-01T08:05:00Z';

// The colleague who changed the counterparty meanwhile (INV-138 К11 "променен от Мария Тестова в 14:05").
const CHANGED_BY = { id: '0193d132-0100-7a00-8000-000000000100', name: 'Мария Тестова' };
const CHANGED_AT = '2026-12-01T12:05:00Z';

// What the made-up VIES knows: the name for each valid VAT number; any other number is not valid.
const VIES_NAMES: Readonly<Record<string, string>> = {
  BG999000113: 'Клиент Едно ООД',
  DE999000138: 'Kunde GmbH',
};

function invalid(schema: z.ZodType, error: z.ZodError, input: unknown) {
  return validationFailed(fieldErrorsOf(schema, error.issues, input));
}

async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function notFound() {
  return errorAnswer(404, 'NOT_FOUND', COUNTERPARTY_MESSAGES.notFound);
}

function find(id: unknown): Counterparty | undefined {
  return COUNTERPARTIES.find((c) => c.id === String(id));
}

// Another counterparty of the company with the same ЕИК or VAT number: 409 COUNTERPARTY_EXISTS with its id.
function existing(c: Pick<NewCounterparty, 'eik' | 'vatNumber'>, exceptId: string | null) {
  const same = COUNTERPARTIES.find(
    (o) =>
      o.id !== exceptId &&
      ((c.eik !== null && o.eik === c.eik) || (c.vatNumber !== null && o.vatNumber === c.vatNumber)),
  );
  return same === undefined
    ? null
    : errorAnswer(409, 'COUNTERPARTY_EXISTS', COUNTERPARTY_MESSAGES.exists, { existingId: same.id });
}

function saved(id: string, c: NewCounterparty, version: number, lastViesCheck: Counterparty['lastViesCheck']): Counterparty {
  return { id, ...c, idType: counterpartyIdTypeOf(c), lastViesCheck, version };
}

export const counterpartiesHandlers = [
  http.get('*/api/v1/companies/:companyId/counterparties', ({ request }) => {
    const input = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = counterpartiesQuerySchema.safeParse(input);
    if (!parsed.success) return invalid(counterpartiesQuerySchema, parsed.error, input);
    const items = COUNTERPARTIES.filter((c) => counterpartyMatches(c, parsed.data.q ?? '')).toSorted(
      compareCounterpartyNames,
    );
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.post('*/api/v1/companies/:companyId/counterparties', async ({ request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const input = await jsonBody(request);
    const parsed = createCounterpartySchema.safeParse(input);
    if (!parsed.success) return invalid(createCounterpartySchema, parsed.error, input);
    return existing(parsed.data, null) ?? HttpResponse.json(saved(NEW_COUNTERPARTY_ID, parsed.data, 1, null), { status: 201 });
  }),

  http.get('*/api/v1/companies/:companyId/counterparties/:counterpartyId', ({ params }) => {
    const found = find(params['counterpartyId']);
    return found === undefined ? notFound() : HttpResponse.json(found);
  }),

  http.patch('*/api/v1/companies/:companyId/counterparties/:counterpartyId', async ({ params, request }) => {
    const input = await jsonBody(request);
    const parsed = updateCounterpartySchema.safeParse(input);
    if (!parsed.success) return invalid(updateCounterpartySchema, parsed.error, input);
    const found = find(params['counterpartyId']);
    if (found === undefined) return notFound();
    if (parsed.data.version !== found.version) {
      return errorAnswer(409, 'VERSION_CONFLICT', COUNTERPARTY_MESSAGES.versionConflict, {
        current: found,
        changedBy: CHANGED_BY,
        changedAt: CHANGED_AT,
      });
    }
    // The rules between the fields, on the counterparty after the change (as the api does, INV-143).
    const after = counterpartyAfterChanges(found, parsed.data);
    const checked = createCounterpartySchema.safeParse(after);
    if (!checked.success) return invalid(createCounterpartySchema, checked.error, after);
    const keptCheck = checked.data.vatNumber === found.vatNumber ? found.lastViesCheck : null;
    return existing(checked.data, found.id) ?? HttpResponse.json(saved(found.id, checked.data, found.version + 1, keptCheck));
  }),

  http.post('*/api/v1/companies/:companyId/counterparties/:counterpartyId/vies-check', ({ params, request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const found = find(params['counterpartyId']);
    if (found === undefined) return notFound();
    if (found.vatNumber === null) return errorAnswer(422, 'VAT_NUMBER_MISSING', COUNTERPARTY_MESSAGES.vatNumberMissing);
    const returnedName = VIES_NAMES[found.vatNumber] ?? null;
    return HttpResponse.json(
      { valid: returnedName !== null, checkedAt: CHECKED_AT, vatNumber: found.vatNumber, returnedName },
      { status: 201 },
    );
  }),
];
