// The rule of a sales document: a snapshot and an action in, a refusal or the changes out. The world is the one of the
// prototype on 16.12.2026: „Фючър Екс ЕООД“ (registered for VAT) with its invoices 101–110 without 108, and its
// counterparties Алфа Софт ООД (България), Nordwind Logistik GmbH (Германия), Acme Corp. (САЩ) and Иван Георгиев (a
// person). The treatments are the rows of the table of the spec; the sums are worked out by hand.
import type { CounterpartyType } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { decide, type DocumentRate, type DocumentSnapshot, type DocumentTreatment, type DraftLine, type SnapshotDocument, type TakenNumber } from './index.ts';

const TODAY = '2026-12-16';

const ALL: readonly CounterpartyType[] = ['bg_company', 'eu_company', 'non_eu_company', 'person'];
const treatment = (code: string, title: string, rateBp: number | null, counterpartyTypes: readonly CounterpartyType[], requiresVatNumber = false): DocumentTreatment => ({
  id: `id-${code}`,
  code,
  title,
  rateBp,
  counterpartyTypes,
  requiresVatNumber,
});
const S20 = treatment('sale_standard_20', '20%', 2000, ALL);
const S9 = treatment('sale_reduced_9', '9%', 900, ALL);
const ICD = treatment('sale_icd_goods', 'Вътреобщностна доставка на стоки', 0, ['eu_company'], true);
const EXPORT = treatment('sale_export_goods', 'Износ на стоки извън ЕС', 0, ['non_eu_company']);
const EU_SERVICES = treatment('sale_eu_services', 'Услуга за фирма от ЕС', null, ['eu_company'], true);
const NON_EU_SERVICES = treatment('sale_non_eu_services', 'Услуга извън ЕС', null, ['non_eu_company']);
const REGISTERED = [S20, S9, ICD, EXPORT, EU_SERVICES, NON_EU_SERVICES];

interface Party {
  readonly id: string;
  readonly type: CounterpartyType;
  readonly name: string;
  readonly street: string | null;
  readonly city: string | null;
  readonly vatNumber: string | null;
}
const ALFA: Party = { id: 'alfa', type: 'bg_company', name: 'Алфа Софт ООД', street: 'бул. Витоша 15', city: 'София', vatNumber: 'BG201234567' };
const NORDWIND: Party = { id: 'nordwind', type: 'eu_company', name: 'Nordwind Logistik GmbH', street: 'Hafenstraße 8', city: 'Hamburg', vatNumber: 'DE811234567' };
const ACME: Party = { id: 'acme', type: 'non_eu_company', name: 'Acme Corp.', street: '500 Market St', city: 'San Francisco', vatNumber: null };

// The company as the snapshot carries it: the data an invoice asks of its issuer.
type Issuer = Readonly<Record<'name' | 'eik' | 'vatNumber' | 'vatRegisteredFrom' | 'street' | 'city' | 'postalCode' | 'country', string | null>>;
const FUTUREX: Issuer = {
  name: 'Фючър Екс ЕООД',
  eik: '205123456',
  vatNumber: 'BG205123456',
  vatRegisteredFrom: '2020-01-01',
  street: 'ул. Шипка 6',
  city: 'София',
  postalCode: '1504',
  country: 'BG',
};

// The invoices 101–110 of „Фючър Екс“ without 108, issued from October to 15.12.2026.
const issued = (number: number, issueDate: string): TakenNumber => ({ number: String(number).padStart(10, '0'), issueDate, issued: true });
const SEQUENCE: readonly TakenNumber[] = [
  issued(101, '2026-10-05'),
  issued(102, '2026-10-19'),
  issued(103, '2026-11-02'),
  issued(104, '2026-11-10'),
  issued(105, '2026-11-18'),
  issued(106, '2026-11-25'),
  issued(107, '2026-12-01'),
  issued(109, '2026-12-08'),
  issued(110, '2026-12-15'),
];

const line = (changes: Partial<DraftLine> = {}): DraftLine => ({
  productId: null,
  description: 'Консултация',
  unitCode: 'HUR',
  quantity: '2',
  unitPrice: '50',
  vatTreatmentId: S20.id,
  saveAsProduct: true,
  ...changes,
});
const BLANK: DraftLine = { productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: S20.id, saveAsProduct: true };

const draft = (changes: Partial<SnapshotDocument> = {}): SnapshotDocument => ({
  kind: 'invoice',
  status: 'draft',
  number: '0000000111',
  counterpartyId: ALFA.id,
  issueDate: TODAY,
  taxEventDate: TODAY,
  dueDate: '2026-12-30',
  currency: 'EUR',
  paymentMethod: 'bank_transfer',
  orderReference: null,
  bankAccountId: null,
  note: null,
  lines: [line()],
  ...changes,
});

type Snapshot = DocumentSnapshot<Party, Issuer>;
const snapshot = (changes: Partial<Snapshot> = {}): Snapshot => ({
  document: draft(),
  counterparty: ALFA,
  issuer: FUTUREX,
  treatments: REGISTERED,
  sequence: SEQUENCE,
  rate: null,
  today: TODAY,
  ...changes,
});

describe('a new draft', () => {
  const blank = snapshot({ document: null, counterparty: null });

  test('has the largest number of the sequence plus one, today as its two dates, the payment by bank in 14 days and one empty line at 20%', () => {
    expect(decide(blank, { type: 'newDraft', kind: 'invoice', bankAccountId: 'account' })).toEqual({
      ok: true,
      draft: {
        kind: 'invoice',
        number: '0000000111',
        counterpartyId: null,
        issueDate: '2026-12-16',
        taxEventDate: '2026-12-16',
        dueDate: '2026-12-30',
        currency: 'EUR',
        paymentMethod: 'bank_transfer',
        orderReference: null,
        bankAccountId: 'account',
        note: null,
        lines: [BLANK],
      },
      sums: {
        lines: [{ ...BLANK, rateBp: 2000, netCents: 0 }],
        byTreatment: [{ vatTreatmentId: S20.id, rateBp: 2000, netCents: 0, vatCents: 0 }],
        netCents: 0,
        vatCents: 0,
        grossCents: 0,
        rate: null,
        euro: { lines: [{ netEurCents: 0 }], byTreatment: [{ vatTreatmentId: S20.id, netEurCents: 0, vatEurCents: 0 }], netEurCents: 0, vatEurCents: 0, grossEurCents: 0 },
      },
    });
  });

  test('counts the drafts too and never takes a gap: with a draft 111 it is 112, not 108', () => {
    const withDraft = snapshot({ document: null, sequence: [...SEQUENCE, { number: '0000000111', issueDate: TODAY, issued: false }] });
    const answer = decide(withDraft, { type: 'newDraft', kind: 'invoice', bankAccountId: null });
    expect(answer.ok && answer.draft.number).toBe('0000000112');
  });

  test('is the first number in an empty sequence', () => {
    const answer = decide(snapshot({ document: null, sequence: [] }), { type: 'newDraft', kind: 'invoice', bankAccountId: null });
    expect(answer.ok && answer.draft.number).toBe('0000000001');
  });

  test('a due date over the end of the month and of the year: 14 days after 20.12.2026 is 3.1.2027', () => {
    const answer = decide(snapshot({ document: null, today: '2026-12-20' }), { type: 'newDraft', kind: 'invoice', bankAccountId: null });
    expect(answer.ok && answer.draft.dueDate).toBe('2027-01-03');
  });
});

// The draft of the snapshot as a change sends it, with some fields typed anew.
const fieldsOf = (document: SnapshotDocument, changes: Partial<Omit<SnapshotDocument, 'number'>> & { readonly number?: string | null } = {}) => {
  const { number, counterpartyId, issueDate, taxEventDate, dueDate, currency, paymentMethod, orderReference, bankAccountId, note, lines } = { ...document, ...changes };
  return { number, counterpartyId, issueDate, taxEventDate, dueDate, currency, paymentMethod, orderReference, bankAccountId, note, lines };
};

describe('a change of the counterparty', () => {
  test('to a company of the EU moves the untouched lines to the service for a company of the EU, not to 20%', () => {
    const before = snapshot({ document: draft({ counterpartyId: null, lines: [BLANK] }), counterparty: null });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft({ lines: [BLANK] }), { counterpartyId: NORDWIND.id }), counterparty: NORDWIND });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([EU_SERVICES.id]);
    expect(answer.ok && answer.draft.counterpartyId).toBe(NORDWIND.id);
  });

  test('moves a written line whose VAT is not for the new counterparty, and leaves one whose VAT is', () => {
    const lines = [line({ vatTreatmentId: ICD.id }), line({ vatTreatmentId: S9.id })];
    const before = snapshot({ document: draft({ counterpartyId: NORDWIND.id, lines }), counterparty: NORDWIND });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft({ lines }), { counterpartyId: ACME.id }), counterparty: ACME });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([NON_EU_SERVICES.id, S9.id]);
  });

  test('a change of anything else leaves the VAT of the lines as it is typed, also when it is not for the counterparty', () => {
    const lines = [line({ vatTreatmentId: ICD.id })];
    const answer = decide(snapshot({ document: draft({ lines }) }), { type: 'change', fields: fieldsOf(draft({ lines }), { note: 'Благодарим!' }), counterparty: ALFA });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([ICD.id]);
    expect(answer.ok && answer.draft.note).toBe('Благодарим!');
  });
});

describe('a change of the number', () => {
  const change = (number: string | null, issueDate = TODAY) =>
    decide(snapshot(), { type: 'change', fields: fieldsOf(draft(), { number, issueDate }), counterparty: ALFA });

  test('no number sent keeps the number of the draft', () => {
    const answer = change(null);
    expect(answer.ok && answer.draft.number).toBe('0000000111');
    expect(answer.ok && answer.warnings).toEqual([]);
  });

  test('forward is free: 0000004311 is taken as it is', () => {
    const answer = change('0000004311');
    expect(answer.ok && answer.draft.number).toBe('0000004311');
    expect(answer.ok && answer.warnings).toEqual([]);
  });

  test('back into the gap 108 with a date between 107 and 109 is taken with a warning', () => {
    const answer = change('0000000108', '2026-12-05');
    expect(answer.ok && answer.draft.number).toBe('0000000108');
    expect(answer.ok && answer.warnings).toEqual([{ code: 'NUMBER_FILLS_GAP', message: 'Номер 0000000108 е пропуснат. Фактурата ще го запълни.' }]);
  });

  test('back into the gap 108 with today as its date is refused on the field of the number', () => {
    expect(change('0000000108')).toEqual({
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'Има грешки във формата',
      fields: [{ path: 'number', code: 'NUMBER_DATE_OUT_OF_ORDER', message: 'Номер 0000000109 е от 08.12.2026. Датата на издаване не може да е след нея.' }],
    });
  });

  test('a number of another document and a text that is not ten digits are refused', () => {
    const taken = change('0000000107');
    expect(!taken.ok && taken.fields).toEqual([{ path: 'number', code: 'NUMBER_TAKEN', message: 'Номер 0000000107 вече е на друг документ' }]);
    const short = change('112');
    expect(!short.ok && short.fields).toEqual([{ path: 'number', code: 'NUMBER_INVALID', message: 'Номерът е десет цифри' }]);
  });
});

describe('a change of the lines', () => {
  test('gives the sums: three lines of 3 × 0,33 € at 20% are 2,97 € and 0,59 € of VAT, not 0,60 €', () => {
    const lines = [1, 2, 3].map(() => line({ quantity: '3', unitPrice: '0.33' }));
    const answer = decide(snapshot(), { type: 'change', fields: fieldsOf(draft(), { lines }), counterparty: ALFA });
    expect(answer.ok && answer.sums).toMatchObject({
      netCents: 297,
      vatCents: 59,
      grossCents: 356,
      byTreatment: [{ vatTreatmentId: S20.id, rateBp: 2000, netCents: 297, vatCents: 59 }],
    });
    expect(answer.ok && answer.sums.lines.map((l) => [l.netCents, l.rateBp])).toEqual([
      [99, 2000],
      [99, 2000],
      [99, 2000],
    ]);
  });

  test('a line without a price counts as nothing', () => {
    const answer = decide(snapshot(), { type: 'change', fields: fieldsOf(draft(), { lines: [line(), BLANK] }), counterparty: ALFA });
    expect(answer.ok && [answer.sums.netCents, answer.sums.vatCents, answer.sums.grossCents]).toEqual([10_000, 2_000, 12_000]);
  });

  test('a VAT the document may not carry on its date is refused on the field of its line', () => {
    const answer = decide(snapshot(), { type: 'change', fields: fieldsOf(draft(), { lines: [line(), line({ vatTreatmentId: 'id-self_supply_goods' })] }), counterparty: ALFA });
    expect(!answer.ok && answer.fields).toEqual([{ path: 'lines.1.vatTreatmentId', code: 'NOT_ALLOWED', message: 'Това ДДС третиране не е за фактура на тази дата' }]);
  });

  test('an issued document is not changed', () => {
    const answer = decide(snapshot({ document: draft({ status: 'issued', number: '0000000110' }) }), { type: 'change', fields: fieldsOf(draft()), counterparty: ALFA });
    expect(answer).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Фактурата вече е издадена с № 0000000110' });
  });
});

describe('what remains before „Издай“', () => {
  const remaining = (changes: Partial<Snapshot>) => {
    const answer = decide(snapshot(changes), { type: 'remaining' });
    return answer.ok ? answer.problems : answer;
  };

  test('nothing for a draft with a counterparty, a written line and the data of the company', () => {
    expect(remaining({})).toEqual([]);
  });

  test('a draft as it is made: no counterparty and an empty line', () => {
    expect(remaining({ document: draft({ counterpartyId: null, lines: [BLANK] }), counterparty: null })).toEqual([
      { field: 'counterparty', text: 'Избери контрагент.' },
      { field: 'line-0', text: 'Ред 1: какво се продава?' },
      { field: 'line-0', text: 'Ред 1: липсва цена.' },
    ]);
  });

  test('no lines', () => {
    expect(remaining({ document: draft({ lines: [] }) })).toEqual([{ field: 'lines', text: 'Добави поне един ред.' }]);
  });

  test('a line without a description, a line without a price and a line with a quantity of zero, each by its place', () => {
    const lines = [line(), line({ description: '  ' }), line({ unitPrice: null }), line({ quantity: '0.0' })];
    expect(remaining({ document: draft({ lines }) })).toEqual([
      { field: 'line-1', text: 'Ред 2: какво се продава?' },
      { field: 'line-2', text: 'Ред 3: липсва цена.' },
      { field: 'line-3', text: 'Ред 4: количеството е над нула.' },
    ]);
  });

  test('a price of zero is a price', () => {
    expect(remaining({ document: draft({ lines: [line({ unitPrice: '0' })] }) })).toEqual([]);
  });

  test('an intra-community supply to a counterparty without a VAT number', () => {
    const lines = [line({ vatTreatmentId: ICD.id })];
    expect(remaining({ document: draft({ counterpartyId: NORDWIND.id, lines }), counterparty: { ...NORDWIND, vatNumber: null } })).toEqual([
      { field: 'line-0', text: 'Ред 1: „Вътреобщностна доставка на стоки“ иска ДДС номер на контрагента.' },
    ]);
  });

  test('a treatment that is not for the kind of the counterparty', () => {
    const lines = [line({ vatTreatmentId: EXPORT.id })];
    expect(remaining({ document: draft({ lines }) })).toEqual([{ field: 'line-0', text: 'Ред 1: „Износ на стоки извън ЕС“ не е за този вид контрагент.' }]);
  });

  test('a treatment the document may not carry on its date', () => {
    const lines = [line({ vatTreatmentId: 'id-of-last-year' })];
    expect(remaining({ document: draft({ lines }) })).toEqual([{ field: 'line-0', text: 'Ред 1: това ДДС не е за фактура на тази дата.' }]);
  });

  test('a counterparty without an address', () => {
    expect(remaining({ counterparty: { ...ALFA, street: null, city: ' ' } })).toEqual([
      { field: 'counterparty', text: 'На контрагента липсват данни за фактура: улица, град.' },
    ]);
  });

  test('the company lacks data the document carries', () => {
    expect(remaining({ issuer: { ...FUTUREX, postalCode: null, vatNumber: null } })).toEqual([
      { field: 'issuer', text: 'На фирмата липсват данни за фактура: пощенски код, ДДС номер.' },
    ]);
  });

  test('a date of issue in the future, a tax event after it and a due date before it', () => {
    expect(remaining({ document: draft({ issueDate: '2026-12-17', taxEventDate: '2026-12-18', dueDate: '2026-12-16' }) })).toEqual([
      { field: 'issueDate', text: 'Датата на издаване не може да е в бъдещето.' },
      { field: 'taxEventDate', text: 'Датата на данъчното събитие не може да е след датата на издаване. При аванс въведи датата на плащането.' },
      { field: 'dueDate', text: 'Срокът за плащане не може да е преди датата на издаване.' },
    ]);
  });

  test('a date before the one of the issued number under it; the date of a draft under it does not count', () => {
    const early = draft({ issueDate: '2026-12-14', taxEventDate: '2026-12-14' });
    expect(remaining({ document: early })).toEqual([{ field: 'issueDate', text: 'Номер 0000000110 е от 15.12.2026. Датата на издаване не може да е преди нея.' }]);
    const afterDraft = draft({ number: '0000000112', issueDate: '2026-12-15', taxEventDate: '2026-12-15' });
    expect(remaining({ document: afterDraft, sequence: [...SEQUENCE, { number: '0000000111', issueDate: TODAY, issued: false }] })).toEqual([]);
  });

  test('a draft more than 5 days after its tax event carries the warning of a late invoice, and nothing remains because of it', () => {
    expect(decide(snapshot({ document: draft({ taxEventDate: '2026-12-10' }) }), { type: 'remaining' })).toMatchObject({
      ok: true,
      problems: [],
      warnings: [{ code: 'LATE_INVOICE', message: 'Фактурата се издава 6 дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)' }],
    });
    expect(decide(snapshot({ document: draft({ taxEventDate: '2026-12-11' }) }), { type: 'remaining' })).toMatchObject({ ok: true, problems: [], warnings: [] });
  });

  test('an issued document has nothing remaining to ask about', () => {
    expect(remaining({ document: draft({ status: 'issued' }) })).toMatchObject({ ok: false, code: 'ALREADY_ISSUED' });
  });
});

describe('„Издай“', () => {
  test('is refused while something remains, with what remains', () => {
    expect(decide(snapshot({ document: draft({ counterpartyId: null }), counterparty: null }), { type: 'issue' })).toEqual({
      ok: false,
      code: 'NOT_READY_TO_ISSUE',
      message: 'Документът още не може да се издаде',
      problems: [{ field: 'counterparty', text: 'Избери контрагент.' }],
    });
  });

  test('gives the snapshots of the two sides as they are now, the sums and the months', () => {
    const answer = decide(snapshot(), { type: 'issue' });
    expect(answer).toMatchObject({
      ok: true,
      counterpartySnapshot: ALFA,
      issuerSnapshot: FUTUREX,
      sums: { netCents: 10_000, vatCents: 2_000, grossCents: 12_000 },
      vatPeriod: '2026-12',
      accountingPeriod: '2026-12',
      warnings: [],
    });
  });

  test('a document with two treatments has the base and the VAT of each', () => {
    const lines = [line({ quantity: '1', unitPrice: '100' }), line({ quantity: '1', unitPrice: '50', vatTreatmentId: S9.id })];
    const answer = decide(snapshot({ document: draft({ lines }) }), { type: 'issue' });
    expect(answer.ok && answer.sums).toMatchObject({
      byTreatment: [
        { vatTreatmentId: S20.id, netCents: 10_000, vatCents: 2_000 },
        { vatTreatmentId: S9.id, netCents: 5_000, vatCents: 450 },
      ],
      netCents: 15_000,
      vatCents: 2_450,
      grossCents: 17_450,
    });
  });

  test('keeps as products the lines typed with no product, without the declined ones, one for each name', () => {
    const lines = [
      line({ description: ' Консултация ' }),
      line({ description: 'Хостинг', unitCode: 'MON', productId: 'product-hosting' }),
      line({ description: 'Еднократна настройка', unitCode: 'H87', saveAsProduct: false }),
      line({ description: 'консултация', unitCode: 'DAY' }),
      line({ description: 'Сървър', unitCode: 'H87' }),
    ];
    const answer = decide(snapshot({ document: draft({ lines }) }), { type: 'issue' });
    expect(answer.ok && answer.products).toEqual([
      { lines: [0, 3], name: 'Консултация', unitCode: 'HUR', kind: 'service' },
      { lines: [4], name: 'Сървър', unitCode: 'H87', kind: 'goods' },
    ]);
  });

  test('a line sold as a service abroad is a service whatever its unit, and an exported one goods', () => {
    const lines = [line({ description: 'Design', unitCode: 'H87', vatTreatmentId: NON_EU_SERVICES.id }), line({ description: 'Crate', unitCode: 'DAY', vatTreatmentId: EXPORT.id })];
    const answer = decide(snapshot({ document: draft({ counterpartyId: ACME.id, lines }), counterparty: ACME }), { type: 'issue' });
    expect(answer.ok && answer.products.map((p) => p.kind)).toEqual(['service', 'goods']);
  });

  test('more than 5 days after the tax event warns and does not stop; the VAT month is the one of the tax event', () => {
    const late = draft({ taxEventDate: '2026-11-30' });
    const answer = decide(snapshot({ document: late }), { type: 'issue' });
    expect(answer).toMatchObject({
      ok: true,
      vatPeriod: '2026-11',
      accountingPeriod: '2026-11',
      warnings: [{ code: 'LATE_INVOICE', message: 'Фактурата се издава 16 дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)' }],
    });
  });

  test('an issued document is not issued again', () => {
    expect(decide(snapshot({ document: draft({ status: 'issued' }) }), { type: 'issue' })).toMatchObject({ ok: false, code: 'ALREADY_ISSUED' });
  });
});

describe('a document in another currency (ADR-0006)', () => {
  // „Integration work“ for Acme Corp.: 40 hours × 70 USD, a service outside the EU, with its tax event on 18.11.2026.
  // The ECB published 1.0968 USD for a euro that day, so by hand: 2 800 / 1.0968 = 2 552,8811, 2 552,88 €.
  const USD_18_11: DocumentRate = { rate: '1.0968', date: '2026-11-18', source: 'ecb' };
  const work = line({ description: 'Integration work', quantity: '40', unitPrice: '70', vatTreatmentId: NON_EU_SERVICES.id });
  const inDollars = draft({ counterpartyId: ACME.id, currency: 'USD', issueDate: '2026-11-18', taxEventDate: '2026-11-18', dueDate: null, number: '0000000105', lines: [work] });
  const acme = (changes: Partial<Snapshot> = {}): Snapshot => snapshot({ document: inDollars, counterparty: ACME, sequence: [], rate: USD_18_11, ...changes });

  test('a change to dollars keeps the currency and gives the sums in dollars and in euro by the rate of the snapshot', () => {
    const answer = decide(acme({ document: draft({ ...inDollars, currency: 'EUR' }), rate: USD_18_11 }), { type: 'change', fields: fieldsOf(inDollars), counterparty: ACME });
    expect(answer.ok && answer.draft.currency).toBe('USD');
    expect(answer.ok && answer.sums).toMatchObject({
      netCents: 280_000,
      vatCents: 0,
      grossCents: 280_000,
      rate: USD_18_11,
      euro: { byTreatment: [{ vatTreatmentId: NON_EU_SERVICES.id, netEurCents: 255_288, vatEurCents: 0 }], netEurCents: 255_288, vatEurCents: 0, grossEurCents: 255_288 },
    });
  });

  test('the base and the VAT of each treatment go into euro by themselves: 100,00 USD at 20% are 91,17 € and 18,23 €, 109,40 € in all', () => {
    // By hand: 100 / 1.0968 = 91,1743; 20 / 1.0968 = 18,2349.
    const answer = decide(acme({ document: draft({ ...inDollars, lines: [line({ quantity: '1', unitPrice: '100' })] }) }), { type: 'issue' });
    expect(answer.ok && answer.sums.euro).toMatchObject({ netEurCents: 9_117, vatEurCents: 1_823, grossEurCents: 10_940 });
  });

  test('a document in euro has its sums as its sums in euro and no rate, whatever rate the snapshot carries', () => {
    const answer = decide(snapshot({ rate: USD_18_11 }), { type: 'issue' });
    expect(answer.ok && answer.sums).toMatchObject({ grossCents: 12_000, rate: null, euro: { netEurCents: 10_000, vatEurCents: 2_000, grossEurCents: 12_000 } });
  });

  test('„Издай“ gives the rate the document keeps and its sums in euro', () => {
    const answer = decide(acme(), { type: 'issue' });
    expect(answer).toMatchObject({ ok: true, sums: { grossCents: 280_000, rate: USD_18_11, euro: { lines: [{ netEurCents: 255_288 }], grossEurCents: 255_288 } } });
  });

  test('nothing remains for a document in dollars with a rate, and what remains comes with its sums in euro', () => {
    expect(decide(acme(), { type: 'remaining' })).toMatchObject({ ok: true, problems: [], sums: { rate: USD_18_11, euro: { grossEurCents: 255_288 } } });
  });

  test('without a rate for the date of the tax event it is saved with no sums in euro', () => {
    const answer = decide(acme({ rate: null }), { type: 'change', fields: fieldsOf(inDollars), counterparty: ACME });
    expect(answer.ok && answer.sums).toMatchObject({ grossCents: 280_000, rate: null, euro: null });
  });

  test('without a rate it is not issued, and „Остава“ says the rate of the ECB for that date is not there', () => {
    const problem = { field: 'currency', text: 'Няма курс на ЕЦБ за USD към 18.11.2026. Опитай пак след малко.' };
    expect(decide(acme({ rate: null }), { type: 'remaining' })).toMatchObject({ ok: true, problems: [problem], sums: { euro: null } });
    expect(decide(acme({ rate: null }), { type: 'issue' })).toEqual({ ok: false, code: 'NOT_READY_TO_ISSUE', message: 'Документът още не може да се издаде', problems: [problem] });
  });

  test('a tax event in the future has no rate yet, and „Остава“ says so', () => {
    const later = draft({ ...inDollars, issueDate: TODAY, taxEventDate: '2026-12-18' });
    const answer = decide(acme({ document: later, rate: null }), { type: 'remaining' });
    expect(answer.ok && answer.problems).toContainEqual({ field: 'currency', text: 'ЕЦБ още няма курс за USD за 18.12.2026: данъчното събитие е в бъдещето.' });
  });

  test('a document in euro asks for no rate', () => {
    expect(decide(snapshot({ rate: null }), { type: 'remaining' })).toMatchObject({ ok: true, problems: [] });
  });
});

describe('„Изтрий“', () => {
  test('removes a draft, whatever is written in it', () => {
    expect(decide(snapshot({ document: draft({ counterpartyId: null, lines: [] }), counterparty: null }), { type: 'remove' })).toEqual({ ok: true });
  });

  test('an issued document and a void one are never removed', () => {
    expect(decide(snapshot({ document: draft({ status: 'issued' }) }), { type: 'remove' })).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Фактурата вече е издадена с № 0000000111' });
    expect(decide(snapshot({ document: draft({ status: 'void' }) }), { type: 'remove' })).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Документът е анулиран и не се променя' });
  });
});
