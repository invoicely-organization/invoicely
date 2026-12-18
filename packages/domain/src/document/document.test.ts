// The rule of a sales document: a snapshot and an action in, a refusal or the changes out. The world is the one of the
// prototype on 16.12.2026: „Фючър Екс ЕООД“ (registered for VAT) with its invoices 101–110 without 108, and its
// counterparties Алфа Софт ООД (България), Nordwind Logistik GmbH (Германия), Acme Corp. (САЩ) and Иван Георгиев (a
// person). The treatments are the rows of the table of the spec; the sums are worked out by hand.
import type { BasisKind, CounterpartyType } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { decide, replacementRefusal, type DocumentRate, type DocumentSnapshot, type DocumentTreatment, type DraftLine, type SnapshotDocument, type TakenNumber } from './index.ts';

const TODAY = '2026-12-16';

const ALL: readonly CounterpartyType[] = ['bg_company', 'eu_company', 'non_eu_company', 'person'];
const treatment = (
  code: string,
  title: string,
  rateBp: number | null,
  counterpartyTypes: readonly CounterpartyType[],
  requiresVatNumber = false,
  basisKind: BasisKind | null = null,
  legalBasis: string | null = null,
): DocumentTreatment => ({ id: `id-${code}`, code, title, rateBp, counterpartyTypes, requiresVatNumber, basisKind, legalBasis });
const S20 = treatment('sale_standard_20', '20%', 2000, ALL);
const S9 = treatment('sale_reduced_9', '9%', 900, ALL);
const ICD = treatment('sale_icd_goods', 'Вътреобщностна доставка на стоки', 0, ['eu_company'], true, 'zero', 'чл. 53, ал. 1 във вр. с чл. 7 ЗДДС');
const EXPORT = treatment('sale_export_goods', 'Износ на стоки', 0, ALL, false, 'zero', 'чл. 28 ЗДДС');
const EU_SERVICES = treatment('sale_eu_services', 'Услуга за фирма от ЕС', null, ['eu_company'], true, 'abroad', 'чл. 21, ал. 2 ЗДДС, обратно начисляване');
const NON_EU_SERVICES = treatment('sale_non_eu_services', 'Услуга извън ЕС', null, ['non_eu_company'], false, 'abroad', 'чл. 21, ал. 2 ЗДДС');
const HEALTH = treatment('sale_exempt_health', 'Освободена: здравни услуги', null, ALL, false, 'exempt', 'чл. 39 ЗДДС');
const OTHER_EXEMPT = treatment('sale_other_exempt', 'Освободена: друго основание', null, ALL, false, 'exempt');
const REGISTERED = [S20, S9, ICD, EXPORT, EU_SERVICES, NON_EU_SERVICES, HEALTH, OTHER_EXEMPT];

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
  id: 'draft',
  kind: 'invoice',
  status: 'draft',
  fillsGap: false,
  number: '0000000111',
  counterpartyId: ALFA.id,
  issueDate: TODAY,
  taxEventDate: TODAY,
  dueDate: '2026-12-30',
  currency: 'EUR',
  paymentMethod: 'bank_transfer',
  orderReference: null,
  bankAccountId: 'account-eur',
  note: null,
  freeLegalBasis: null,
  reason: null,
  rateBasis: 'tax_event_date',
  correctsDocumentId: null,
  basedOnDocumentId: null,
  replacesDocumentId: null,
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
  invoiceRate: null,
  corrected: null,
  notes: [],
  replacements: [],
  invoices: [],
  correctedNotes: [],
  outdatedTreatments: [],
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
        freeLegalBasis: null,
        reason: null,
        rateBasis: 'tax_event_date',
        correctsDocumentId: null,
        basedOnDocumentId: null,
        replacesDocumentId: null,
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

  test('of a company without a bank account is paid in cash', () => {
    const answer = decide(snapshot({ document: null }), { type: 'newDraft', kind: 'invoice', bankAccountId: null });
    expect(answer.draft).toMatchObject({ paymentMethod: 'cash', bankAccountId: null });
  });

  test('a due date over the end of the month and of the year: 14 days after 20.12.2026 is 3.1.2027', () => {
    const answer = decide(snapshot({ document: null, today: '2026-12-20' }), { type: 'newDraft', kind: 'invoice', bankAccountId: null });
    expect(answer.ok && answer.draft.dueDate).toBe('2027-01-03');
  });
});

// The draft of the snapshot as a change sends it, with some fields typed anew.
const fieldsOf = (document: SnapshotDocument, changes: Partial<Omit<SnapshotDocument, 'number'>> & { readonly number?: string | null } = {}) => {
  const { number, counterpartyId, issueDate, taxEventDate, dueDate, currency, paymentMethod, orderReference, bankAccountId, note, freeLegalBasis, reason, rateBasis, lines } = { ...document, ...changes };
  return { number, counterpartyId, issueDate, taxEventDate, dueDate, currency, paymentMethod, orderReference, bankAccountId, note, freeLegalBasis, reason, rateBasis, lines };
};

describe('a new proforma', () => {
  // The proformas of „Фючър Екс“: 20 of 1.11.2026 and 21 of 11.12.2026.
  const PROFORMAS: readonly TakenNumber[] = [issued(20, '2026-11-01'), issued(21, '2026-12-11')];

  test('has the next number of the sequence of the proformas and is paid in 7 days', () => {
    const answer = decide(snapshot({ document: null, counterparty: null, sequence: PROFORMAS }), { type: 'newDraft', kind: 'proforma', bankAccountId: null });
    expect(answer.draft).toMatchObject({ kind: 'proforma', number: '0000000022', issueDate: '2026-12-16', dueDate: '2026-12-23' });
  });

  test('is the first number in an empty sequence of proformas, whatever the invoices', () => {
    const answer = decide(snapshot({ document: null, counterparty: null, sequence: [] }), { type: 'newDraft', kind: 'proforma', bankAccountId: null });
    expect(answer.draft.number).toBe('0000000001');
  });
});

describe('the basis the person writes', () => {
  test('is kept while a line is „Друго основание…“ and dropped when no line is', () => {
    const before = snapshot();
    const free = decide(before, { type: 'change', fields: fieldsOf(draft({ lines: [line({ vatTreatmentId: OTHER_EXEMPT.id })], freeLegalBasis: 'чл. 43 ЗДДС' })), counterparty: ALFA });
    expect(free.ok && free.draft.freeLegalBasis).toBe('чл. 43 ЗДДС');
    const listed = decide(before, { type: 'change', fields: fieldsOf(draft({ lines: [line({ vatTreatmentId: HEALTH.id })], freeLegalBasis: 'чл. 43 ЗДДС' })), counterparty: ALFA });
    expect(listed.ok && listed.draft.freeLegalBasis).toBeNull();
  });
});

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

  // „Освободен наем на жилище“ is only for a person (ЗДДС чл. 45, ал. 4): the flat let to Иван Георгиев, then the
  // counterparty becomes „Алфа Софт“.
  const RENT = treatment('sale_exempt_housing_rent', 'Освободена: наем на жилище на физическо лице', null, ['person']);
  const IVAN: Party = { id: 'ivan', type: 'person', name: 'Иван Георгиев', street: 'ул. Раковски 12', city: 'Пловдив', vatNumber: null };
  const WITH_RENT = [...REGISTERED, RENT];

  test('says which written lines took another VAT, from what to what: the rent let to a person is at 20% for a company', () => {
    const lines = [line(), line({ description: 'Наем на жилище', unitCode: 'MON', quantity: '1', unitPrice: '400', vatTreatmentId: RENT.id })];
    const before = snapshot({ document: draft({ counterpartyId: IVAN.id, lines }), counterparty: IVAN, treatments: WITH_RENT });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft({ lines }), { counterpartyId: ALFA.id }), counterparty: ALFA });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([S20.id, S20.id]);
    expect(answer.ok && answer.vatChanges).toEqual([{ line: 1, from: RENT, to: S20 }]);
    // 100,00 € and 400,00 € at 20%: the VAT of the document is 100,00 € now, not 20,00 €.
    expect(answer.ok && answer.sums.vatCents).toBe(10000);
  });

  test('says nothing of a line with nothing written in it: it follows the counterparty', () => {
    const lines = [{ ...BLANK, vatTreatmentId: RENT.id }];
    const before = snapshot({ document: draft({ counterpartyId: IVAN.id, lines }), counterparty: IVAN, treatments: WITH_RENT });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft({ lines }), { counterpartyId: ALFA.id }), counterparty: ALFA });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([S20.id]);
    expect(answer.ok && answer.vatChanges).toEqual([]);
  });

  test('says nothing when every written line keeps its VAT', () => {
    const before = snapshot({ document: draft({ counterpartyId: IVAN.id }), counterparty: IVAN, treatments: WITH_RENT });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft(), { counterpartyId: ALFA.id }), counterparty: ALFA });
    expect(answer.ok && answer.vatChanges).toEqual([]);
  });

  test('a written line with a VAT the document may not carry on its date is refused on its field, not moved', () => {
    const lines = [line({ vatTreatmentId: 'id-of-another-date' })];
    const before = snapshot({ document: draft({ counterpartyId: IVAN.id, lines }), counterparty: IVAN });
    const answer = decide(before, { type: 'change', fields: fieldsOf(draft({ lines }), { counterpartyId: ALFA.id }), counterparty: ALFA });
    expect(answer).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', fields: [{ path: 'lines.0.vatTreatmentId', code: 'NOT_ALLOWED' }] });
  });

  test('a change of anything else leaves the VAT of the lines as it is typed, also when it is not for the counterparty', () => {
    const lines = [line({ vatTreatmentId: ICD.id })];
    const answer = decide(snapshot({ document: draft({ lines }) }), { type: 'change', fields: fieldsOf(draft({ lines }), { note: 'Благодарим!' }), counterparty: ALFA });
    expect(answer.ok && answer.draft.lines.map((l) => l.vatTreatmentId)).toEqual([ICD.id]);
    expect(answer.ok && answer.draft.note).toBe('Благодарим!');
    expect(answer.ok && answer.vatChanges).toEqual([]);
  });
});

describe('a change of the number', () => {
  const change = (number: string | null, issueDate = TODAY, more: { fillGap?: boolean; sequence?: readonly TakenNumber[] } = {}) =>
    decide(snapshot(more.sequence === undefined ? {} : { sequence: more.sequence }), {
      type: 'change',
      fields: fieldsOf(draft(), { number, issueDate }),
      counterparty: ALFA,
      fillGap: more.fillGap ?? false,
    });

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

  test('forward is free whatever the dates: 115 of 1.12.2026 is taken though the issued 110 is of 15.12.2026; „Остава“ speaks of the date', () => {
    const answer = change('0000000115', '2026-12-01');
    expect(answer.ok && answer.draft.number).toBe('0000000115');
  });

  test('back into the gap 108 with a date between 107 and 109 the person is warned first: the draft keeps its number and the answer says 108 is a gap', () => {
    const answer = change('0000000108', '2026-12-05');
    expect(answer.ok && answer.draft.number).toBe('0000000111');
    expect(answer.ok && answer.draft.issueDate).toBe('2026-12-05');
    expect(answer.ok && answer.warnings).toEqual([{ code: 'NUMBER_FILLS_GAP', message: 'Номер 0000000108 е пропуснат. Документът ще го запълни.' }]);
  });

  test('after the person confirms, the gap 108 is taken', () => {
    const answer = change('0000000108', '2026-12-05', { fillGap: true });
    expect(answer.ok && answer.draft.number).toBe('0000000108');
    expect(answer.ok && answer.warnings).toEqual([]);
  });

  test('a confirmation changes nothing for a number that is refused', () => {
    expect(change('0000000108', TODAY, { fillGap: true })).toMatchObject({ ok: false, fields: [{ path: 'number', code: 'NUMBER_DATE_OUT_OF_ORDER' }] });
  });

  test('the date of a draft next to the gap does not count: with 109 still a draft of 1.12.2026, 108 of 12.12.2026 is between the issued 107 and 110', () => {
    const sequence = SEQUENCE.map((other) => (other.number === '0000000109' ? { ...other, issueDate: '2026-12-01', issued: false } : other));
    expect(change('0000000108', '2026-12-12', { fillGap: true, sequence })).toMatchObject({ ok: true, draft: { number: '0000000108' } });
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
    expect(!answer.ok && answer.fields).toEqual([{ path: 'lines.1.vatTreatmentId', code: 'NOT_ALLOWED', message: 'Това ДДС не важи за фирмата на тази дата (по датата и по регистрацията ѝ по ДДС). Избери друго' }]);
  });

  test('an issued document is not changed', () => {
    const answer = decide(snapshot({ document: draft({ status: 'issued', number: '0000000110' }) }), { type: 'change', fields: fieldsOf(draft()), counterparty: ALFA });
    expect(answer).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Документът вече е издаден с № 0000000110' });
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
    const lines = [line({ vatTreatmentId: ICD.id })];
    expect(remaining({ document: draft({ lines }) })).toEqual([{ field: 'line-0', text: 'Ред 1: „Вътреобщностна доставка на стоки“ не е за този вид контрагент.' }]);
  });

  test('an export of goods is for every counterparty: the goods leave the EU, wherever the client is (ЗДДС чл. 28, т. 1)', () => {
    for (const counterparty of [ALFA, NORDWIND, ACME]) {
      expect(remaining({ document: draft({ counterpartyId: counterparty.id, lines: [line({ vatTreatmentId: EXPORT.id })] }), counterparty }), counterparty.name).toEqual([]);
    }
  });

  test('lines without VAT with two bases: the document has one basis for all of them', () => {
    const lines = [line({ vatTreatmentId: HEALTH.id }), line({ vatTreatmentId: EXPORT.id }), line()];
    expect(remaining({ document: draft({ lines }) })).toEqual([
      {
        field: 'basis',
        text: 'Редовете без ДДС са с различни основания: „Освободена: здравни услуги“, „Износ на стоки“. Документът има едно основание за неначисляване на ДДС за всички тях: избери едно.',
      },
    ]);
  });

  test('lines at 20% and lines without VAT with one basis: nothing remains', () => {
    expect(remaining({ document: draft({ lines: [line(), line({ vatTreatmentId: HEALTH.id }), line({ vatTreatmentId: HEALTH.id })] }) })).toEqual([]);
  });

  test('„Друго основание…“ without a text: the basis is printed on the document', () => {
    const lines = [line({ vatTreatmentId: OTHER_EXEMPT.id })];
    expect(remaining({ document: draft({ lines, freeLegalBasis: '  ' }) })).toEqual([
      { field: 'basis', text: 'Напиши основанието за неначисляване на ДДС: законът иска то да е на документа (ЗДДС чл. 114, ал. 1, т. 12).' },
    ]);
    expect(remaining({ document: draft({ lines, freeLegalBasis: 'чл. 43 ЗДДС' }) })).toEqual([]);
  });

  test('„По банка“ without a bank account: the client does not know where to pay; in cash nothing remains', () => {
    expect(remaining({ document: draft({ bankAccountId: null }) })).toEqual([
      { field: 'bankAccountId', text: 'Плащане „По банка“ без банкова сметка: добави сметка в „Фирмата → Банкови сметки“ или избери „В брой“.' },
    ]);
    expect(remaining({ document: draft({ bankAccountId: null, paymentMethod: 'cash' }) })).toEqual([]);
  });

  test('a treatment the document may not carry on its date', () => {
    const lines = [line({ vatTreatmentId: 'id-of-last-year' })];
    expect(remaining({ document: draft({ lines }) })).toEqual([{ field: 'line-0', text: 'Ред 1: това ДДС не важи за фирмата на тази дата (по датата и по регистрацията ѝ по ДДС). Избери друго.' }]);
  });

  test('a counterparty without an address', () => {
    expect(remaining({ counterparty: { ...ALFA, street: null, city: ' ' } })).toEqual([
      { field: 'counterparty', text: 'На контрагента липсват данни за документа: улица, град.' },
    ]);
  });

  test('the company lacks data the document carries', () => {
    expect(remaining({ issuer: { ...FUTUREX, postalCode: null, vatNumber: null } })).toEqual([
      { field: 'issuer', text: 'На фирмата липсват данни за документа: пощенски код, ДДС номер.' },
    ]);
  });

  test('the company has a VAT number and no date of its registration: it is told, not taken as registered', () => {
    expect(remaining({ issuer: { ...FUTUREX, vatRegisteredFrom: null } })).toEqual([
      {
        field: 'issuer',
        text: 'Фирмата има ДДС номер, но няма дата „ДДС регистрация от“, затова документът е без ДДС. Попълни датата от акта за регистрация във „Фирмата → Данни“.',
      },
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

  test('after „Анулирай номера“ on 108 today, the draft 109 of 5.12.2026 beside it has nothing remaining: a void number that fills a gap is not in the order of the dates', () => {
    const sequence = [...SEQUENCE.filter((other) => other.number !== '0000000109'), { number: '0000000108', issueDate: TODAY, issued: false }];
    const beside = draft({ number: '0000000109', issueDate: '2026-12-05', taxEventDate: '2026-12-05' });
    expect(remaining({ document: beside, sequence })).toEqual([]);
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
    const kindOf = (sold: DraftLine) => {
      const answer = decide(snapshot({ document: draft({ counterpartyId: ACME.id, lines: [sold] }), counterparty: ACME }), { type: 'issue' });
      return answer.ok && answer.products.map((p) => p.kind);
    };
    expect(kindOf(line({ description: 'Design', unitCode: 'H87', vatTreatmentId: NON_EU_SERVICES.id }))).toEqual(['service']);
    expect(kindOf(line({ description: 'Crate', unitCode: 'DAY', vatTreatmentId: EXPORT.id }))).toEqual(['goods']);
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
    expect(decide(snapshot({ document: draft({ status: 'issued' }) }), { type: 'remove' })).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Документът вече е издаден с № 0000000111' });
    expect(decide(snapshot({ document: draft({ status: 'void' }) }), { type: 'remove' })).toEqual({ ok: false, code: 'ALREADY_ISSUED', message: 'Документът е анулиран и не се променя' });
  });
});

// Invoice 0000000101 of 3.11.2026 to „Алфа Софт“ for the support of November, paid in cash, as it is after „Издай“.
const SUPPORT = line({ productId: 'support', description: 'Абонаментна поддръжка, ноември', unitCode: 'MON', quantity: '1', unitPrice: '450' });
const INVOICE_101 = draft({ id: 'invoice-101', status: 'issued', number: '0000000101', issueDate: '2026-11-03', taxEventDate: '2026-11-03', dueDate: '2026-11-17', paymentMethod: 'cash', bankAccountId: 'account', orderReference: 'PO-1', note: 'Благодарим!', lines: [SUPPORT] });

describe('„КИ“ and „ДИ“: a note to an invoice', () => {
  test('a credit note is a draft with the next number of the sequence of the invoices, of today, to the invoice, with its counterparty, its payment and its lines', () => {
    expect(decide(snapshot({ document: INVOICE_101 }), { type: 'note', kind: 'credit_note' })).toEqual({
      ok: true,
      draft: {
        kind: 'credit_note',
        number: '0000000111',
        counterpartyId: ALFA.id,
        issueDate: '2026-12-16',
        taxEventDate: '2026-12-16',
        dueDate: '2026-12-30',
        currency: 'EUR',
        paymentMethod: 'cash',
        orderReference: null,
        bankAccountId: 'account',
        note: null,
        freeLegalBasis: null,
        reason: null,
        rateBasis: 'invoice',
        correctsDocumentId: 'invoice-101',
        basedOnDocumentId: null,
        replacesDocumentId: null,
        lines: [SUPPORT],
      },
      sums: { lines: [{ ...SUPPORT, rateBp: 2000, netCents: 45000 }], byTreatment: [{ vatTreatmentId: S20.id, rateBp: 2000, netCents: 45000, vatCents: 9000 }], netCents: 45000, vatCents: 9000, grossCents: 54000, rate: null, euro: expect.objectContaining({ netEurCents: 45000, vatEurCents: 9000, grossEurCents: 54000 }) },
    });
  });

  test('a debit note has one empty line, with the VAT of the first line of the invoice', () => {
    const toNordwind = { ...INVOICE_101, counterpartyId: NORDWIND.id, lines: [line({ vatTreatmentId: ICD.id })] };
    const answer = decide(snapshot({ document: toNordwind, counterparty: NORDWIND }), { type: 'note', kind: 'debit_note' });
    expect(answer).toMatchObject({ ok: true, draft: { kind: 'debit_note', correctsDocumentId: 'invoice-101', counterpartyId: NORDWIND.id, lines: [{ ...BLANK, vatTreatmentId: ICD.id }] }, sums: { grossCents: 0 } });
  });

  test('is made only to an issued invoice: not to a draft, a void invoice, a proforma or another note', () => {
    const note = (document: SnapshotDocument) => decide(snapshot({ document }), { type: 'note', kind: 'credit_note' });
    expect(note({ ...INVOICE_101, status: 'draft' })).toEqual({ ok: false, code: 'NOT_ISSUED', message: 'Известие се прави само към издадена фактура' });
    expect(note({ ...INVOICE_101, status: 'void' })).toEqual({ ok: false, code: 'DOCUMENT_VOID', message: 'Известие се прави само към издадена фактура' });
    expect(note({ ...INVOICE_101, kind: 'proforma' })).toMatchObject({ ok: false, code: 'NOT_AN_INVOICE' });
    expect(note({ ...INVOICE_101, kind: 'credit_note' })).toMatchObject({ ok: false, code: 'NOT_AN_INVOICE' });
    expect(decide(snapshot({ document: null }), { type: 'note', kind: 'debit_note' })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});

// The credit note 0000000111 to invoice 101, as a draft.
const CREDIT_111 = draft({ id: 'credit-111', kind: 'credit_note', correctsDocumentId: 'invoice-101', reason: 'Отстъпка за прекъсване на услугата', lines: [line({ unitPrice: '50', quantity: '1' })] });
const TO_101 = { kind: 'invoice', status: 'issued', number: '0000000101' } as const;

describe('a draft of a note', () => {
  test('is not issued without its reason', () => {
    const noReason = snapshot({ document: { ...CREDIT_111, reason: '  ' }, corrected: TO_101 });
    expect(decide(noReason, { type: 'remaining' })).toMatchObject({ ok: true, problems: [{ field: 'reason', text: 'Напиши основанието за известието.' }] });
    expect(decide(noReason, { type: 'issue' })).toMatchObject({ ok: false, code: 'NOT_READY_TO_ISSUE', problems: [{ field: 'reason' }] });
  });

  test('with its reason is issued', () => {
    const ready = snapshot({ document: CREDIT_111, corrected: TO_101 });
    expect(decide(ready, { type: 'remaining' })).toMatchObject({ ok: true, problems: [] });
    expect(decide(ready, { type: 'issue' })).toMatchObject({ ok: true, sums: { netCents: 5000, vatCents: 1000, grossCents: 6000 } });
  });

  test('is not issued to an invoice that was made void meanwhile', () => {
    const answer = decide(snapshot({ document: CREDIT_111, corrected: { ...TO_101, status: 'void' } }), { type: 'remaining' });
    expect(answer).toMatchObject({ ok: true, problems: [{ field: 'corrected', text: 'Фактура № 0000000101 е анулирана: към нея не се издава известие.' }] });
  });

  test('keeps the counterparty of its invoice: another one is refused on its field', () => {
    const answer = decide(snapshot({ document: CREDIT_111, corrected: TO_101 }), { type: 'change', fields: fieldsOf(CREDIT_111, { counterpartyId: NORDWIND.id }), counterparty: NORDWIND });
    expect(answer).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', fields: [{ path: 'counterpartyId', code: 'NOTE_COUNTERPARTY_FIXED', message: 'Контрагентът на известието е този на фактурата му' }] });
  });

  test('a change keeps its reason and the invoice it is to', () => {
    const answer = decide(snapshot({ document: CREDIT_111, corrected: TO_101 }), { type: 'change', fields: fieldsOf(CREDIT_111, { reason: 'Върната стока' }), counterparty: ALFA });
    expect(answer).toMatchObject({ ok: true, draft: { kind: 'credit_note', reason: 'Върната стока', correctsDocumentId: 'invoice-101' } });
  });

  test('an invoice has no reason: one sent with a change is not kept', () => {
    const answer = decide(snapshot(), { type: 'change', fields: fieldsOf(draft(), { reason: 'Нещо' }), counterparty: ALFA });
    expect(answer).toMatchObject({ ok: true, draft: { reason: null } });
  });
});

// Proforma 0000000020 of 1.11.2026 to „Алфа Софт“ for the support of November, issued.
const PROFORMA_20 = draft({ id: 'proforma-20', kind: 'proforma', status: 'issued', number: '0000000020', issueDate: '2026-11-01', taxEventDate: '2026-11-01', dueDate: '2026-11-08', note: 'Авансово плащане 50 %.', lines: [SUPPORT] });

describe('a proforma', () => {
  test('issued long after its date carries no warning of a late invoice: it is not a tax document', () => {
    const old = snapshot({ document: { ...PROFORMA_20, status: 'draft', issueDate: TODAY, dueDate: null }, sequence: [] });
    expect(decide(old, { type: 'remaining' })).toMatchObject({ ok: true, problems: [], warnings: [] });
  });
});

describe('„Издай“ of a proforma', () => {
  test('gives no month of the VAT and no month of the accounting: it is not in the sales journal and is not posted', () => {
    const answer = decide(snapshot({ document: { ...PROFORMA_20, status: 'draft', issueDate: TODAY, dueDate: null }, sequence: [] }), { type: 'issue' });
    expect(answer).toMatchObject({ ok: true, vatPeriod: null, accountingPeriod: null });
  });
});

describe('„Фактура по нея“: an invoice by a proforma', () => {
  test('is a draft of an invoice with the next number of the invoices, of today, tied to the proforma, with its counterparty and its lines', () => {
    expect(decide(snapshot({ document: PROFORMA_20 }), { type: 'invoiceByProforma' })).toMatchObject({
      ok: true,
      draft: {
        kind: 'invoice',
        number: '0000000111',
        counterpartyId: ALFA.id,
        issueDate: '2026-12-16',
        taxEventDate: '2026-12-16',
        dueDate: '2026-12-30',
        note: null,
        reason: null,
        correctsDocumentId: null,
        basedOnDocumentId: 'proforma-20',
        replacesDocumentId: null,
        lines: [SUPPORT],
      },
      sums: { netCents: 45000, vatCents: 9000, grossCents: 54000 },
    });
  });

  test('is made only by an issued proforma', () => {
    const by = (document: SnapshotDocument) => decide(snapshot({ document }), { type: 'invoiceByProforma' });
    expect(by({ ...PROFORMA_20, status: 'draft' })).toEqual({ ok: false, code: 'NOT_ISSUED', message: 'Фактура се прави само по издадена проформа' });
    expect(by({ ...PROFORMA_20, status: 'void' })).toMatchObject({ ok: false, code: 'DOCUMENT_VOID' });
    expect(by(INVOICE_101)).toMatchObject({ ok: false, code: 'NOT_A_PROFORMA' });
  });
});

describe('„Анулирай“', () => {
  test('an issued document is made void with its reason, without the spaces around it', () => {
    expect(decide(snapshot({ document: INVOICE_101 }), { type: 'void', reason: '  Грешен контрагент ' })).toEqual({ ok: true, voidReason: 'Грешен контрагент' });
  });

  test('is refused without a reason', () => {
    expect(decide(snapshot({ document: INVOICE_101 }), { type: 'void', reason: '   ' })).toEqual({
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'Има грешки във формата',
      fields: [{ path: 'reason', code: 'REQUIRED', message: 'Напиши причината за анулирането' }],
    });
  });

  test('a draft is not made void, and a void document is not made void again', () => {
    expect(decide(snapshot(), { type: 'void', reason: 'Грешка' })).toEqual({ ok: false, code: 'NOT_ISSUED', message: 'Чернова не се анулира: изтрий я' });
    expect(decide(snapshot({ document: { ...INVOICE_101, status: 'void' } }), { type: 'void', reason: 'Грешка' })).toEqual({ ok: false, code: 'DOCUMENT_VOID', message: 'Документът вече е анулиран' });
  });

  test('an invoice with an issued note is not made void before the note, and says which note', () => {
    const withNote = snapshot({ document: INVOICE_101, notes: [{ kind: 'credit_note', status: 'issued', number: '0000000111' }] });
    expect(decide(withNote, { type: 'void', reason: 'Грешка' })).toEqual({
      ok: false,
      code: 'HAS_ISSUED_NOTE',
      message: 'Към фактурата има издадено кредитно известие № 0000000111. Анулирай първо него.',
    });
  });

  test('after its note is made void, and with a note that is still a draft, the invoice is made void', () => {
    const notes = [
      { kind: 'credit_note', status: 'void', number: '0000000111' },
      { kind: 'debit_note', status: 'draft', number: '0000000112' },
    ] as const;
    expect(decide(snapshot({ document: INVOICE_101, notes }), { type: 'void', reason: 'Грешка' })).toEqual({ ok: true, voidReason: 'Грешка' });
  });

  test('an issued note and an issued proforma are made void', () => {
    expect(decide(snapshot({ document: { ...CREDIT_111, status: 'issued' }, corrected: TO_101 }), { type: 'void', reason: 'Грешна сума' })).toMatchObject({ ok: true });
    expect(decide(snapshot({ document: PROFORMA_20 }), { type: 'void', reason: 'Отказана' })).toMatchObject({ ok: true });
  });
});

describe('„Нов документ на негово място“', () => {
  // Invoice 0000000106 to „Алфа Софт“, made void for a wrong counterparty.
  const VOID_106 = { ...INVOICE_101, id: 'invoice-106', status: 'void', number: '0000000106', basedOnDocumentId: 'proforma-20' } as const;

  test('is a draft of the same kind with the next number, of today, with the same content, tied to the void one', () => {
    expect(decide(snapshot({ document: VOID_106 }), { type: 'replacement' })).toMatchObject({
      ok: true,
      draft: {
        kind: 'invoice',
        number: '0000000111',
        counterpartyId: ALFA.id,
        issueDate: '2026-12-16',
        taxEventDate: '2026-12-16',
        dueDate: '2026-12-30',
        paymentMethod: 'cash',
        orderReference: 'PO-1',
        bankAccountId: 'account',
        note: 'Благодарим!',
        basedOnDocumentId: 'proforma-20',
        replacesDocumentId: 'invoice-106',
        lines: [SUPPORT],
      },
      sums: { grossCents: 54000 },
    });
  });

  test('in the place of a void note is a note to the same invoice, with its reason', () => {
    const answer = decide(snapshot({ document: { ...CREDIT_111, status: 'void' }, corrected: TO_101 }), { type: 'replacement' });
    expect(answer).toMatchObject({ ok: true, draft: { kind: 'credit_note', reason: 'Отстъпка за прекъсване на услугата', correctsDocumentId: 'invoice-101', replacesDocumentId: 'credit-111' } });
  });

  test('is made only in the place of a void document', () => {
    expect(decide(snapshot({ document: INVOICE_101 }), { type: 'replacement' })).toEqual({ ok: false, code: 'NOT_VOID', message: 'Нов документ се прави само на мястото на анулиран' });
    expect(decide(snapshot(), { type: 'replacement' })).toMatchObject({ ok: false, code: 'NOT_VOID' });
  });

  test('not a second time: a draft made in its place already is named, and so is an issued one', () => {
    const drafted = [{ kind: 'invoice', status: 'draft', number: '0000000112' }] as const;
    expect(decide(snapshot({ document: VOID_106, replacements: drafted }), { type: 'replacement' })).toEqual({
      ok: false,
      code: 'ALREADY_REPLACED',
      message: 'На мястото на този документ вече има чернова № 0000000112',
    });
    const issuedOne = [{ kind: 'invoice', status: 'issued', number: '0000000112' }] as const;
    expect(decide(snapshot({ document: VOID_106, replacements: issuedOne }), { type: 'replacement' })).toMatchObject({
      ok: false,
      code: 'ALREADY_REPLACED',
      message: 'На мястото на този документ вече е издаден № 0000000112',
    });
  });

  test('again after the one made in its place was itself made void', () => {
    const voided = [{ kind: 'invoice', status: 'void', number: '0000000112' }] as const;
    expect(decide(snapshot({ document: VOID_106, replacements: voided }), { type: 'replacement' })).toMatchObject({ ok: true, draft: { replacesDocumentId: 'invoice-106' } });
  });

  test('whether „Нов документ на негово място“ is offered is the same rule', () => {
    expect(replacementRefusal({ status: 'void', fillsGap: false }, [])).toBeNull();
    expect(replacementRefusal({ status: 'void', fillsGap: false }, [{ kind: 'invoice', status: 'draft', number: '0000000112' }])?.code).toBe('ALREADY_REPLACED');
    expect(replacementRefusal({ status: 'void', fillsGap: true }, [])?.code).toBe('FILLS_GAP');
    expect(replacementRefusal({ status: 'issued', fillsGap: false }, [])?.code).toBe('NOT_VOID');
  });

  test('not in the place of a void document that fills a gap: nothing was ever issued with its number', () => {
    const filler = draft({ status: 'void', number: '0000000108', counterpartyId: null, lines: [], fillsGap: true });
    expect(decide(snapshot({ document: filler, counterparty: null }), { type: 'replacement' })).toEqual({ ok: false, code: 'FILLS_GAP', message: 'Този документ запълва пропуск в номерацията: на негово място няма нов' });
  });
});

describe('a document made from one in another currency', () => {
  // Invoice 104 to Acme Corp. in dollars, of 18.11.2026, issued with the 1.0968 the ECB published that day: 2 800 USD
  // are 2 552,88 € (2 800 / 1.0968 = 2 552,8811). A note to it documents a change of the base of that supply, so it
  // takes the rate of the invoice (ЗДДС чл. 115, ал. 1 and чл. 26, ал. 6), and a credit note for the whole sum gives
  // back the euro of the invoice to the cent. The person may choose the rate for the date of the note instead: made on
  // 16.12.2026 that is the 1.0733 of 15.12.2026, the last one published, and by hand 2 800 / 1.0733 = 2 608,7767,
  // 2 608,78 €.
  const USD_18_11: DocumentRate = { rate: '1.0968', date: '2026-11-18', source: 'ecb' };
  const USD_15_12: DocumentRate = { rate: '1.0733', date: '2026-12-15', source: 'ecb' };
  const work = line({ description: 'Integration work', quantity: '40', unitPrice: '70', vatTreatmentId: NON_EU_SERVICES.id });
  const INVOICE_104 = draft({ id: 'invoice-104', status: 'issued', number: '0000000104', counterpartyId: ACME.id, currency: 'USD', issueDate: '2026-11-18', taxEventDate: '2026-11-18', lines: [work] });
  const from = (document: SnapshotDocument) => snapshot({ document, counterparty: ACME, rate: USD_15_12, invoiceRate: USD_18_11 });
  const TO_104 = { kind: 'invoice', status: 'issued', number: '0000000104' } as const;
  const NOTE_111 = draft({ ...INVOICE_104, id: 'note', kind: 'credit_note', status: 'draft', number: '0000000111', issueDate: TODAY, taxEventDate: TODAY, reason: 'Отстъпка', rateBasis: 'invoice', correctsDocumentId: 'invoice-104' });
  const ofNote = (document: SnapshotDocument = NOTE_111, changes: Partial<Snapshot> = {}) => snapshot({ document, counterparty: ACME, corrected: TO_104, rate: USD_15_12, invoiceRate: USD_18_11, ...changes });

  test('a credit note to an invoice in dollars is in dollars and starts with the rate of its invoice: for the whole sum its euro are the ones of the invoice', () => {
    const answer = decide(from(INVOICE_104), { type: 'note', kind: 'credit_note' });
    expect(answer).toMatchObject({
      ok: true,
      draft: { kind: 'credit_note', currency: 'USD', taxEventDate: '2026-12-16', rateBasis: 'invoice' },
      sums: { grossCents: 280_000, rate: USD_18_11, euro: { netEurCents: 255_288, vatEurCents: 0, grossEurCents: 255_288 } },
    });
  });

  test('a debit note starts with the rate of its invoice too', () => {
    expect(decide(from(INVOICE_104), { type: 'note', kind: 'debit_note' })).toMatchObject({ ok: true, draft: { kind: 'debit_note', rateBasis: 'invoice' }, sums: { rate: USD_18_11 } });
  });

  test('a note with the rate of its invoice is saved and issued with it, whatever its own date', () => {
    const changed = decide(ofNote(), { type: 'change', fields: fieldsOf(NOTE_111, { reason: 'Върната стока' }), counterparty: ACME });
    expect(changed).toMatchObject({ ok: true, draft: { rateBasis: 'invoice' }, sums: { rate: USD_18_11, euro: { grossEurCents: 255_288 } } });
    expect(decide(ofNote(), { type: 'remaining' })).toMatchObject({ ok: true, problems: [], sums: { rate: USD_18_11, euro: { grossEurCents: 255_288 } } });
    expect(decide(ofNote(), { type: 'issue' })).toMatchObject({ ok: true, sums: { rate: USD_18_11, euro: { netEurCents: 255_288, vatEurCents: 0, grossEurCents: 255_288 } } });
  });

  test('the choice „за датата на известието“ gives the rate of the ECB for the tax event of the note', () => {
    const changed = decide(ofNote(), { type: 'change', fields: fieldsOf(NOTE_111, { rateBasis: 'tax_event_date' }), counterparty: ACME });
    expect(changed).toMatchObject({ ok: true, draft: { rateBasis: 'tax_event_date' }, sums: { rate: USD_15_12, euro: { netEurCents: 260_878, vatEurCents: 0, grossEurCents: 260_878 } } });
    const ownDate = ofNote({ ...NOTE_111, rateBasis: 'tax_event_date' });
    expect(decide(ownDate, { type: 'issue' })).toMatchObject({ ok: true, sums: { rate: USD_15_12, euro: { grossEurCents: 260_878 } } });
  });

  test('with the rate of its invoice a note waits for no rate of its own date; with the one of its date it does', () => {
    expect(decide(ofNote(NOTE_111, { rate: null }), { type: 'remaining' })).toMatchObject({ ok: true, problems: [] });
    expect(decide(ofNote({ ...NOTE_111, rateBasis: 'tax_event_date' }, { rate: null }), { type: 'remaining' })).toMatchObject({
      ok: true,
      problems: [{ field: 'currency', text: 'Няма курс на ЕЦБ за USD към 16.12.2026. Опитай пак след малко.' }],
    });
  });

  test('only a note takes the rate of an invoice: an invoice keeps the rate of its own date whatever a change sends', () => {
    const invoice = draft({ ...INVOICE_104, status: 'draft' });
    const answer = decide(snapshot({ document: invoice, counterparty: ACME, rate: USD_15_12, invoiceRate: USD_18_11 }), { type: 'change', fields: fieldsOf(invoice, { rateBasis: 'invoice' }), counterparty: ACME });
    expect(answer).toMatchObject({ ok: true, draft: { rateBasis: 'tax_event_date' }, sums: { rate: USD_15_12 } });
  });

  test('a new note in the place of a void one starts with the rate of the invoice again', () => {
    const answer = decide(ofNote({ ...NOTE_111, status: 'void', rateBasis: 'tax_event_date' }), { type: 'replacement' });
    expect(answer).toMatchObject({ ok: true, draft: { kind: 'credit_note', rateBasis: 'invoice' }, sums: { rate: USD_18_11, euro: { grossEurCents: 255_288 } } });
  });

  test('a note keeps the currency of its invoice: another one is refused on its field', () => {
    const note = draft({ ...INVOICE_104, id: 'note', kind: 'credit_note', status: 'draft', number: '0000000111', issueDate: TODAY, taxEventDate: TODAY, reason: 'Отстъпка', correctsDocumentId: 'invoice-104' });
    const corrected = { id: 'invoice-104', kind: 'invoice', status: 'issued', number: '0000000104' } as const;
    const answer = decide(snapshot({ document: note, counterparty: ACME, corrected, rate: USD_15_12 }), { type: 'change', fields: fieldsOf(note, { currency: 'EUR' }), counterparty: ACME });
    expect(answer).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', fields: [{ path: 'currency', code: 'NOTE_CURRENCY_FIXED', message: 'Известието е във валутата на фактурата си' }] });
    const same = decide(snapshot({ document: note, counterparty: ACME, corrected, rate: USD_15_12 }), { type: 'change', fields: fieldsOf(note, { reason: 'Върната стока' }), counterparty: ACME });
    expect(same).toMatchObject({ ok: true, draft: { currency: 'USD' } });
  });

  test('an invoice by a proforma in dollars and a new document in the place of a void one in dollars are in dollars', () => {
    const proforma = draft({ ...INVOICE_104, id: 'proforma', kind: 'proforma', number: '0000000022' });
    expect(decide(from(proforma), { type: 'invoiceByProforma' })).toMatchObject({ ok: true, draft: { kind: 'invoice', currency: 'USD' } });
    expect(decide(from({ ...INVOICE_104, status: 'void' }), { type: 'replacement' })).toMatchObject({ ok: true, draft: { kind: 'invoice', currency: 'USD' } });
  });
});

describe('what is left of an invoice for its credit notes (ЗДДС чл. 115)', () => {
  // Invoice 101 is 450 € of support at 20 %. Credit note 111 took 300 € of it, debit note 112 added 100 €.
  const sums = (netCents: number, vatTreatmentId = S20.id) => ({ currency: 'EUR', grossCents: Math.round(netCents * 1.2), byTreatment: [{ vatTreatmentId, netCents }] }) as const;
  const CREDIT = { kind: 'credit_note', status: 'issued', number: '0000000111', sums: sums(30_000) } as const;
  const DEBIT = { kind: 'debit_note', status: 'issued', number: '0000000112', sums: sums(10_000) } as const;

  test('a second credit note starts with what is left of each treatment, not with the lines of the invoice', () => {
    const answer = decide(snapshot({ document: INVOICE_101, notes: [CREDIT] }), { type: 'note', kind: 'credit_note' });
    expect(answer).toMatchObject({ ok: true, draft: { kind: 'credit_note', lines: [{ description: 'Остатък по фактура № 0000000101', quantity: '1', unitPrice: '150.00', vatTreatmentId: S20.id, saveAsProduct: false }] }, sums: { netCents: 15_000 } });
  });

  test('a debit note raises what is left; a void or a draft note does not count', () => {
    const notes = [CREDIT, DEBIT, { ...CREDIT, status: 'void', number: '0000000113' }, { ...CREDIT, status: 'draft', number: '0000000114' }] as const;
    expect(decide(snapshot({ document: INVOICE_101, notes }), { type: 'note', kind: 'credit_note' })).toMatchObject({ ok: true, sums: { netCents: 25_000 } });
  });

  test('no credit note is made to an invoice credited in full, and the text says which notes took it', () => {
    const full = { ...CREDIT, sums: sums(45_000) };
    expect(decide(snapshot({ document: INVOICE_101, notes: [full] }), { type: 'note', kind: 'credit_note' })).toEqual({
      ok: false,
      code: 'FULLY_CREDITED',
      message: 'Фактура № 0000000101 е кредитирана изцяло с кредитни известия № 0000000111: по нея не остава какво да се намали. Ако някое известие е грешно, анулирай го.',
    });
    expect(decide(snapshot({ document: INVOICE_101, notes: [full] }), { type: 'note', kind: 'debit_note' })).toMatchObject({ ok: true });
  });

  test('a credit note for more than is left is not issued, and says by how much, what is left and which note took the rest', () => {
    const corrected = { ...TO_101, sums: sums(45_000) };
    const over = snapshot({ document: { ...CREDIT_111, lines: [line({ quantity: '1', unitPrice: '200' })] }, corrected, correctedNotes: [CREDIT] });
    const text = 'Кредитното известие намалява данъчната основа с 200,00 EUR, а по фактура № 0000000101 остават 150,00 EUR: вече има КИ № 0000000111 за 300,00 EUR. Намали сумата или анулирай предишното известие.';
    expect(decide(over, { type: 'remaining' })).toMatchObject({ ok: true, problems: [{ field: 'corrected', text }] });
    expect(decide(over, { type: 'issue' })).toMatchObject({ ok: false, code: 'NOT_READY_TO_ISSUE', problems: [{ field: 'corrected', text }] });
    const fits = snapshot({ document: { ...CREDIT_111, lines: [line({ quantity: '1', unitPrice: '150' })] }, corrected, correctedNotes: [CREDIT] });
    expect(decide(fits, { type: 'issue' })).toMatchObject({ ok: true });
  });

  test('the base of each treatment is checked by itself: 9 % left does not cover more than is left of 20 %', () => {
    const corrected = { ...TO_101, sums: { currency: 'EUR', grossCents: 0, byTreatment: [{ vatTreatmentId: S20.id, netCents: 10_000 }, { vatTreatmentId: S9.id, netCents: 50_000 }] } } as const;
    const note = { ...CREDIT_111, lines: [line({ quantity: '1', unitPrice: '120' })] };
    expect(decide(snapshot({ document: note, corrected }), { type: 'remaining' })).toMatchObject({
      ok: true,
      problems: [{ field: 'corrected', text: '„20%“: кредитното известие намалява данъчната основа с 120,00 EUR, а по фактура № 0000000101 остават 100,00 EUR. Намали сумата.' }],
    });
  });

  test('a debit note is not made void while the credit notes would then take more than the invoice', () => {
    const corrected = { ...TO_101, sums: sums(45_000) };
    const debit = { ...CREDIT_111, kind: 'debit_note', status: 'issued', number: '0000000112' } as const;
    const credits = [{ ...CREDIT, sums: sums(50_000) }];
    expect(decide(snapshot({ document: debit, corrected, correctedNotes: credits }), { type: 'void', reason: 'Грешка' })).toEqual({
      ok: false,
      code: 'HAS_ISSUED_NOTE',
      message: 'Без дебитно известие № 0000000112 кредитните известия към фактура № 0000000101 ще я намалят под нула. Анулирай първо кредитно известие № 0000000111.',
    });
    expect(decide(snapshot({ document: debit, corrected, correctedNotes: [CREDIT] }), { type: 'void', reason: 'Грешка' })).toEqual({ ok: true, voidReason: 'Грешка' });
  });
});

describe('what is left of a proforma for the invoices by it (ЗДДС чл. 25, ал. 7)', () => {
  // Proforma 20 is 450 € of support at 20 %: an advance invoice 105 carried 200 € of it.
  const invoice = (netCents: number, status: 'issued' | 'draft' | 'void' = 'issued', currency: 'EUR' | 'USD' = 'EUR') =>
    ({ kind: 'invoice', status, number: '0000000105', sums: { currency, grossCents: netCents * 1.2, byTreatment: [{ vatTreatmentId: S20.id, netCents }] } }) as const;

  test('after an advance the next invoice starts with the rest', () => {
    expect(decide(snapshot({ document: PROFORMA_20, invoices: [invoice(20_000)] }), { type: 'invoiceByProforma' })).toMatchObject({
      ok: true,
      draft: { basedOnDocumentId: 'proforma-20', lines: [{ description: 'Остатък по проформа № 0000000020', unitPrice: '250.00', vatTreatmentId: S20.id }] },
      sums: { netCents: 25_000 },
    });
  });

  test('a proforma invoiced in full gets no other invoice, and the text says by which one', () => {
    expect(decide(snapshot({ document: PROFORMA_20, invoices: [invoice(45_000)] }), { type: 'invoiceByProforma' })).toEqual({
      ok: false,
      code: 'FULLY_INVOICED',
      message: 'Проформа № 0000000020 е фактурирана изцяло с фактура № 0000000105.',
    });
  });

  test('while an invoice by it is a draft, no other one is made: the draft is finished or deleted first', () => {
    expect(decide(snapshot({ document: PROFORMA_20, invoices: [invoice(45_000, 'draft')] }), { type: 'invoiceByProforma' })).toEqual({
      ok: false,
      code: 'HAS_DRAFT',
      message: 'По проформата вече има чернова на фактура № 0000000105: довърши я или я изтрий.',
    });
  });

  test('a void invoice and an invoice in another currency do not count: the next one starts with all the lines', () => {
    const answer = decide(snapshot({ document: PROFORMA_20, invoices: [invoice(45_000, 'void'), invoice(45_000, 'issued', 'USD')] }), { type: 'invoiceByProforma' });
    expect(answer).toMatchObject({ ok: true, draft: { lines: [SUPPORT] } });
  });
});

describe('a line with a VAT that no longer holds on the date of the document', () => {
  // Until 31.12.2026 the support was at 20 % (version „id-old“); a document of 2027 takes the version in force then.
  const OLD = { id: 'id-old', code: S20.code, title: '20% (до 2026)', validFrom: '2007-01-01', validTo: '2026-12-15' };
  const old = draft({ lines: [line({ vatTreatmentId: OLD.id })] });

  test('says until when it held and which one to choose, and is not issued', () => {
    const answer = snapshot({ document: old, outdatedTreatments: [OLD] });
    const text = 'Ред 1: ДДС „20% (до 2026)“ важеше до 15.12.2026. За документ от 16.12.2026 избери „20%“.';
    expect(decide(answer, { type: 'remaining' })).toMatchObject({ ok: true, problems: [{ field: 'line-0', text }] });
    expect(decide(answer, { type: 'issue' })).toMatchObject({ ok: false, code: 'NOT_READY_TO_ISSUE' });
  });

  test('an invoice by a proforma and a new document in the place of a void one start with it, to be changed: the VAT of the new date is the one that applies', () => {
    const proforma = { ...PROFORMA_20, lines: [line({ vatTreatmentId: OLD.id })] };
    const answer = decide(snapshot({ document: proforma, outdatedTreatments: [OLD] }), { type: 'invoiceByProforma' });
    expect(answer).toMatchObject({ ok: true, draft: { lines: [{ vatTreatmentId: OLD.id }] } });
  });

  test('a change that keeps it is refused on the VAT of the line, with the same text', () => {
    const answer = decide(snapshot({ document: old, outdatedTreatments: [OLD] }), { type: 'change', fields: fieldsOf(old, { note: 'Нещо' }), counterparty: ALFA });
    expect(answer).toMatchObject({
      ok: false,
      code: 'VALIDATION_FAILED',
      fields: [{ path: 'lines.0.vatTreatmentId', code: 'NOT_ALLOWED', message: 'ДДС „20% (до 2026)“ важеше до 15.12.2026. За документ от 16.12.2026 избери „20%“.' }],
    });
    const changed = decide(snapshot({ document: old, outdatedTreatments: [OLD] }), { type: 'change', fields: fieldsOf(old, { lines: [line()] }), counterparty: ALFA });
    expect(changed).toMatchObject({ ok: true, draft: { lines: [{ vatTreatmentId: S20.id }] } });
  });
});
