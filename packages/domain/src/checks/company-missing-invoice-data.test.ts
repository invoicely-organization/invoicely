// INV-84: the first check, `company.missing-invoice-data`, as a pure function of @invoicely/domain/checks (ADR-010
// "Проверката е код, който връща находки"; ADR-002 §2 "checks"). No database, no network.
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - packages/domain/src/checks/index.ts exports `companyMissingInvoiceData`, a Check (ADR-010):
//     { code: 'company.missing-invoice-data', run(input): FindingDraft[] }
//   and package.json of @invoicely/domain exports "./checks".
// - input: { companyId, period: null, company: { name, eik, street, city, postalCode, country, vatNumber,
//   vatRegisteredFrom } } — the camelCase fields of the company in the api (e2e/support/companies.ts); an empty field is
//   null or ''. A check on the level of the company has an empty period (Agent notes).
// - a FindingDraft: { checkCode, fingerprint, severity, source, entityType, entityId, period, details }, with
//   details.missingFields the missing fields as the field names above, in the order of the task's table:
//   name, eik, street, city, postalCode, country, vatNumber. The words on the card ("град, пощенски код") are made by
//   the web from this list (texts.ts, ADR-001 §14) and are checked in the browser (e2e/scenarios/inv84-*.spec.ts).
import { describe, expect, test } from 'vitest';
import { companyMissingInvoiceData } from './index.ts';

// Made-up data: Фирма Б ООД of the E2E seeds, ЕИК 204561239 (valid check digit, e2e/support/companies.ts).
const COMPANY_ID = '0193a2c4-9001-7a1b-8c9d-0e1f2a3b4c31';
const FULL = {
  name: 'Фирма Б ООД',
  eik: '204561239',
  street: 'бул. „Примерен“',
  city: 'Пловдив',
  postalCode: '4000',
  country: 'BG',
  vatNumber: null as string | null,
  vatRegisteredFrom: null as string | null,
};
type Company = typeof FULL;

function run(company: Partial<Company>) {
  return companyMissingInvoiceData.run({ companyId: COMPANY_ID, period: null, company: { ...FULL, ...company } });
}

describe('company.missing-invoice-data', () => {
  test('the check code is company.missing-invoice-data', () => {
    expect(companyMissingInvoiceData.code).toBe('company.missing-invoice-data'); // task "Какво правим" т. 3
  });

  test('К1: no city and no postal code, the rest filled: one warning from a rule, key = the company id, missing city and postal code', () => {
    const drafts = run({ city: null, postalCode: '' });
    expect(drafts).toHaveLength(1); // К1: one finding
    const d = drafts[0];
    expect(d?.checkCode).toBe('company.missing-invoice-data'); // Agent notes
    expect(d?.fingerprint).toBe(COMPANY_ID); // Agent notes: "ключ: id на фирмата"
    expect(d?.severity).toBe('warning'); // К1 "Предупреждение"; Agent notes "тежест предупреждение"
    expect(d?.source).toBe('rule'); // Agent notes "източник rule"
    expect(d?.entityType).toBe('company');
    expect(d?.entityId).toBe(COMPANY_ID);
    expect(d?.period).toBeNull(); // Agent notes: "Проверка на ниво фирма е с празен период"
    expect(d?.details).toEqual({ missingFields: ['city', 'postalCode'] }); // К1 "град, пощенски код", table order
  });

  test('К1: every field of the table is reported in the order of the table', () => {
    const drafts = run({ name: '', eik: '', street: '', city: '', postalCode: '', country: '', vatNumber: null, vatRegisteredFrom: '2024-03-01' });
    // Table "Полетата, които гледа проверката": Име, ЕИК, Улица, Град, Пощенски код, Държава, ДДС номер.
    expect(drafts[0]?.details).toEqual({ missingFields: ['name', 'eik', 'street', 'city', 'postalCode', 'country', 'vatNumber'] });
  });

  test('К2: "ДДС регистрация от" 01.03.2024 without a VAT number: the finding names only the VAT number', () => {
    const drafts = run({ vatRegisteredFrom: '2024-03-01', vatNumber: null });
    expect(drafts).toHaveLength(1); // К2 "Липсва ДДС номер"
    expect(drafts[0]?.details).toEqual({ missingFields: ['vatNumber'] }); // К2
    expect(drafts[0]?.fingerprint).toBe(COMPANY_ID);
  });

  test('К2: no VAT registration and no VAT number: no finding', () => {
    expect(run({ vatRegisteredFrom: null, vatNumber: null })).toEqual([]); // К2 "няма тази находка"
  });

  test('К2: VAT registration with the VAT number BG204561239: no finding', () => {
    expect(run({ vatRegisteredFrom: '2024-03-01', vatNumber: 'BG204561239' })).toEqual([]); // table: "ДДС номер няма"
  });

  test('К3: only the postal code missing after the city is filled: same key, missing only the postal code', () => {
    const drafts = run({ postalCode: null });
    expect(drafts[0]?.fingerprint).toBe(COMPANY_ID); // К3: "същата находка" needs the same key (ADR-010 правило 1)
    expect(drafts[0]?.details).toEqual({ missingFields: ['postalCode'] }); // К3 "пощенски код"
  });

  test('К4: all data filled: no finding', () => {
    expect(run({})).toEqual([]); // К4: "предупреждението изчезва"
  });

  test('К6: the phone is not one of the fields: the key does not depend on it', () => {
    // К6 / S11: a change of the phone gives the same key, so a dismissed finding stays dismissed.
    const a = run({ city: null });
    const b = companyMissingInvoiceData.run({ companyId: COMPANY_ID, period: null, company: { ...FULL, city: null, phone: '+359 32 000 001' } as Company });
    expect(b[0]?.fingerprint).toBe(a[0]?.fingerprint); // ADR-010: "Дати, суми и текст не влизат"
  });

  test('К7: the city deleted again: the finding names the city', () => {
    const drafts = run({ city: '' });
    expect(drafts[0]?.details).toEqual({ missingFields: ['city'] }); // К7 / S-08 step 4 "Липсват данни за фактура: град"
    expect(drafts[0]?.fingerprint).toBe(COMPANY_ID);
  });

  test('the check is pure: the same input gives the same output and the input is not changed', () => {
    const company = { ...FULL, city: null };
    const copy = structuredClone(company);
    const a = companyMissingInvoiceData.run({ companyId: COMPANY_ID, period: null, company });
    const b = companyMissingInvoiceData.run({ companyId: COMPANY_ID, period: null, company });
    expect(a).toEqual(b);
    expect(company).toEqual(copy);
  });
});
