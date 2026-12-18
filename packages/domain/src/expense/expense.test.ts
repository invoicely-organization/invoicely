// The one rule of an expense: a snapshot and an action go in, a refusal or the changes come out. The world is the one
// of the prototype: „Фючър Екс ЕООД“ and its documents. Every sum here is worked out by hand.
import { describe, expect, test } from 'vitest';
import { type ExpenseAction, type ExpenseFields, type ExpenseSnapshot, SCAN_OFF_NOTE, type Scanned, type ScannedDocument, confirmedEurCents, decideExpense, expenseEuro, expenseTableRows, moveTargetOf, problemCounts, suggestedRejectReason, supplierLine, viesQuestion } from './index.ts';

const T20 = { id: 't-20', code: 'expense_standard_20', title: '20%', rateBp: 2000, requiresProtocol117: false, validFrom: '2025-01-01', validTo: null };
const T9 = { id: 't-9', code: 'expense_reduced_9', title: '9%', rateBp: 900, requiresProtocol117: false, validFrom: '2025-01-01', validTo: null };
const T0 = { id: 't-0', code: 'expense_zero_0', title: '0%', rateBp: 0, requiresProtocol117: false, validFrom: '2025-01-01', validTo: null };
const REVERSE = { id: 't-rc', code: 'expense_reverse_charge', title: 'Обратно начисляване', rateBp: null, requiresProtocol117: true, validFrom: '2025-01-01', validTo: null };
const NO_VAT = { id: 't-none', code: 'expense_no_vat', title: 'Без ДДС', rateBp: null, requiresProtocol117: false, validFrom: '2025-01-01', validTo: null };

// „Хотел Рила“: the night at 9% (180,00 + 16,20) and the dinner at 20% (35,00 + 7,00) are 238,20.
const HOTEL: ExpenseFields = {
  kind: 'invoice',
  supplierName: 'Хотел Рила АД',
  supplierEik: '175074752',
  supplierVatNumber: 'BG175074752',
  supplierCountry: 'BG',
  supplierIban: null,
  supplierStreet: null,
  supplierStreetNumber: null,
  supplierCity: null,
  supplierPostalCode: null,
  supplierRegion: null,
  recipientName: null,
  recipientEik: null,
  recipientVatNumber: null,
  number: '0000004512',
  issueDate: '2026-12-10',
  taxEventDate: '2026-12-10',
  receivedDate: '2026-12-17',
  dueDate: null,
  description: 'Хотел',
  correctedNumber: null,
  correctedIssueDate: null,
  currency: 'EUR',
  lines: [
    { treatmentId: 't-9', netCents: 18000, vatCents: 1620 },
    { treatmentId: 't-20', netCents: 3500, vatCents: 700 },
  ],
  grossCents: 23820,
};

// „Хотел Рила“ as the company has it among its counterparties.
const RILA = { id: 'c-1', name: 'Хотел Рила АД', vatNumber: 'BG175074752', registrationNumber: null, country: 'BG' };

function snapshotOf(fields: Partial<ExpenseFields> = {}, rest: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot {
  return {
    status: 'awaiting_confirmation',
    everConfirmed: false,
    comparing: false,
    otherCompanies: [],
    fields: { ...HOTEL, ...fields },
    scanNotes: [],
    fieldSources: {},
    dismissed: [],
    treatments: [T20, T9, T0, REVERSE, NO_VAT],
    company: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' },
    supplierCheck: null,
    counterparty: null,
    duplicates: [],
    rate: null,
    today: '2026-12-17',
    ...rest,
  };
}

// The recipient a document prints, as the form holds it.
const recipientOf = (party: { name: string | null; eik: string | null; vatNumber: string | null }): Partial<ExpenseFields> => ({ recipientName: party.name, recipientEik: party.eik, recipientVatNumber: party.vatNumber });

// The rate of the ECB the dollar has on 10.12.2026 in this world: 1,0842 dollars for a euro.
const USD_RATE = { currency: 'USD', date: '2026-12-10', rate: '1.084200', source: 'ecb' } as const;

const problemsOf = (snapshot: ExpenseSnapshot) => decideExpense(snapshot, { type: 'problems' }).problems;
const brief = (snapshot: ExpenseSnapshot) => problemsOf(snapshot).map((p) => [p.severity, p.field, p.text]);

describe('what is flagged on an expense', () => {
  test('the hotel with two rates: 180,00 + 16,20 + 35,00 + 7,00 = 238,20 has nothing flagged', () => {
    expect(problemsOf(snapshotOf())).toEqual([]);
  });

  test('the hotel with a VAT of 1,00 for 7,00: an error with the two sums, and a warning at the line', () => {
    const wrong = snapshotOf({ lines: [{ treatmentId: 't-9', netCents: 18000, vatCents: 1620 }, { treatmentId: 't-20', netCents: 3500, vatCents: 100 }] });
    expect(brief(wrong)).toEqual([
      ['error', 'gross', 'Основите и ДДС по редовете дават 232,20 €, а общото в документа е 238,20 €. Провери сумите по ставка.'],
      ['warning', 'line-1-vat', 'ДДС 1,00 € не е 20% от основата 35,00 €: по ставката е 7,00 €.'],
    ]);
    // The error is fixed at any of the sums: every line and the total.
    expect(problemsOf(wrong)[0]?.fields).toEqual(['line-0-net', 'line-0-vat', 'line-1-net', 'line-1-vat', 'gross']);
    expect(problemCounts(problemsOf(wrong))).toEqual({ errors: 1, warnings: 1 });
  });

  test('the fuel without a number: an error that stops the confirmation; with the number typed it is gone', () => {
    const fuel = snapshotOf({ supplierName: 'Петрол Трейд ООД', number: null });
    expect(brief(fuel)).toEqual([['error', 'number', 'Липсва номерът на документа']]);
    expect(problemsOf(snapshotOf({ supplierName: 'Петрол Трейд ООД', number: '0000031877' }))).toEqual([]);
  });

  test('an expense nothing is read of: the supplier, the number, the date, the base and the total are missing; no IBAN and no due date flag nothing', () => {
    const empty = snapshotOf({
      supplierName: null, supplierEik: null, supplierVatNumber: null, supplierCountry: null, supplierIban: null, number: ' ', issueDate: null,
      taxEventDate: null, dueDate: null, description: null, lines: [], grossCents: null, kind: null, currency: null,
    }, { scanNotes: [SCAN_OFF_NOTE] });
    expect(brief(empty)).toEqual([
      ['error', 'supplierName', 'Липсва доставчикът'],
      ['error', 'supplierCountry', 'Липсва държавата на доставчика. Избери я по адреса му в документа.'],
      ['error', 'kind', 'Видът на документа не е прочетен. Избери го по снимката.'],
      ['error', 'number', 'Липсва номерът на документа'],
      ['error', 'issueDate', 'Липсва датата на издаване'],
      ['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.'],
      ['error', 'lines', 'Липсва основата'],
      ['error', 'gross', 'Липсва общата сума'],
      ['warning', null, 'Сканирането не е включено. Попълни разхода на ръка.'],
    ]);
  });

  test('a line without its base is the missing base, at that line', () => {
    const half = snapshotOf({ lines: [{ treatmentId: 't-20', netCents: null, vatCents: null }], grossCents: 4200 });
    expect(brief(half)).toEqual([['error', 'line-0-net', 'Липсва основата']]);
  });

  test('the taxi issued on 17.12.2028: an error for a date in the future; today itself is not the future', () => {
    expect(brief(snapshotOf({ issueDate: '2028-12-17', taxEventDate: '2028-12-17' }))).toEqual([
      ['error', 'issueDate', 'Датата на издаване 17.12.2028 е в бъдещето. Провери годината.'],
    ]);
    expect(problemsOf(snapshotOf({ issueDate: '2026-12-17' }))).toEqual([]);
  });

  test('a number of a Bulgarian supplier that is not ten digits is a warning; „INV-2026-1187“ of a foreign supplier is taken as printed', () => {
    expect(brief(snapshotOf({ number: '4512' }))).toEqual([
      ['warning', 'number', 'Номерът на фактура от български доставчик е десет цифри, а този е „4512“. Провери го по снимката.'],
    ]);
    const cloudbase = snapshotOf({
      supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: 'EU372008134', supplierCountry: 'US', number: 'INV-2026-1187', currency: 'USD',
      lines: [{ treatmentId: 't-none', netCents: 24000, vatCents: 0 }], grossCents: 24000,
    }, { rate: USD_RATE });
    expect(problemsOf(cloudbase)).toEqual([]);
  });

  test('the rate of a line is the one in force on the date of the tax event, and without one on the date of issue: an invoice of 17.12.2025 at 9% has nothing flagged', () => {
    expect(problemsOf(snapshotOf({ issueDate: '2025-12-17', taxEventDate: '2025-12-17' }))).toEqual([]);
    // A version of 9% only from 01.01.2026: on 17.12.2025 it is not the rate, and the line says so.
    const from2026 = [T20, { ...T9, validFrom: '2026-01-01' }, T0, REVERSE, NO_VAT];
    expect(brief(snapshotOf({ issueDate: '2025-12-17', taxEventDate: '2025-12-17' }, { treatments: from2026 }))).toEqual([
      ['error', 'line-0-treatment', 'Ставката „9%“ не важи за 17.12.2025, датата, по която се решава ставката. Провери датата на данъчното събитие или избери ставката отново.'],
    ]);
    // The tax event on 05.01.2026 decides, not the issue on 30.12.2025.
    expect(problemsOf(snapshotOf({ issueDate: '2025-12-30', taxEventDate: '2026-01-05' }, { treatments: from2026 }))).toEqual([]);
    expect(brief(snapshotOf({ issueDate: '2025-12-30', taxEventDate: null }, { treatments: from2026 })).map(([, field]) => field)).toEqual(['line-0-treatment']);
  });

  test('while the scan runs nothing is flagged', () => {
    expect(problemsOf(snapshotOf({ number: null }, { status: 'scanning' }))).toEqual([]);
  });
});

describe('the recipient printed in the document', () => {
  const DIMI = recipientOf({ name: 'Дими Консулт ООД', eik: '131071587', vatNumber: null });

  test('another company: an error at its ЕИК with what is printed and the ways out; a person corrects a misread ЕИК, the error is gone and the expense is confirmed', () => {
    const office = snapshotOf({ supplierName: 'Офис Маркет ООД', ...DIMI });
    expect(problemsOf(office)).toEqual([
      {
        id: 'recipient:recipientEik', field: 'recipientEik', severity: 'error', fields: ['recipientName', 'recipientEik', 'recipientVatNumber'],
        text: 'Получателят в документа е „Дими Консулт ООД“, ЕИК 131071587, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода.',
      },
    ]);
    expect(decideExpense(office, { type: 'confirm' })).toMatchObject({ ok: false, code: 'EXPENSE_HAS_ERRORS' });

    // The scan read 131071587 where the document prints 206450255: the person types what is printed.
    const corrected = decideExpense(office, { type: 'change', fields: { ...office.fields, recipientName: 'Фючър Екс ЕООД', recipientEik: ' 206450255 ' } });
    if (!corrected.ok) throw new Error(corrected.message);
    expect([corrected.fields.recipientName, corrected.fields.recipientEik]).toEqual(['Фючър Екс ЕООД', '206450255']);
    // The change is the person's, as of any other field.
    expect(corrected.fieldSources['recipientEik']).toEqual({ changed: true });
    const after = { ...office, fields: corrected.fields, fieldSources: corrected.fieldSources };
    expect(problemsOf(after)).toEqual([]);
    expect(decideExpense(after, { type: 'confirm' })).toMatchObject({ ok: true, recipient: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: null } });
  });

  test('the own company, printed with its ЕИК or only with its VAT number, is not flagged; by the VAT number alone the error is at it', () => {
    expect(problemsOf(snapshotOf(recipientOf({ name: 'ФЮЧЪР ЕКС', eik: '206450255', vatNumber: null })))).toEqual([]);
    expect(problemsOf(snapshotOf(recipientOf({ name: null, eik: null, vatNumber: 'BG 206450255' })))).toEqual([]);
    expect(brief(snapshotOf(recipientOf({ name: null, eik: null, vatNumber: 'BG131071587' })))).toEqual([
      ['error', 'recipientVatNumber', 'Получателят в документа е ДДС № BG131071587, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода.'],
    ]);
  });
});

describe('what only a rejection fixes', () => {
  test('a second expense of the same supplier with the same number: an error with the other expense, fixed only by a rejection', () => {
    expect(problemsOf(snapshotOf({}, { duplicates: [{ id: 'expense-1' }] }))).toEqual([
      { id: 'duplicate:number', field: 'number', severity: 'error', text: 'Фирмата вече има разход от този доставчик с номер 0000004512. Разходът може само да се отхвърли.', fields: ['number'], rejectOnly: true, expenseId: 'expense-1' },
    ]);
  });
});

describe('the supplier', () => {
  const CLOUDBASE: Partial<ExpenseFields> = {
    supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: null, supplierCountry: 'US', number: 'INV-2026-1187', currency: 'USD',
    lines: [{ treatmentId: 't-rc', netCents: 24000, vatCents: 0 }], grossCents: 24000,
  };

  test('Cloudbase: reverse charge asks for the protocol by art. 117, and a supplier outside Bulgaria without a VAT number is a warning', () => {
    expect(brief(snapshotOf(CLOUDBASE, { rate: USD_RATE }))).toEqual([
      ['warning', 'supplierVatNumber', 'Доставчик извън България без ДДС номер в документа. Провери дали го има на снимката.'],
      ['warning', 'line-0-treatment', 'Обратно начисляване: за този разход ще трябва протокол по чл. 117 ЗДДС.'],
    ]);
  });

  test('an ЕИК and a Bulgarian VAT number with a wrong check digit are warnings', () => {
    expect(brief(snapshotOf({ supplierEik: '175074753', supplierVatNumber: 'BG175074753' }))).toEqual([
      ['warning', 'supplierEik', 'ЕИК не минава проверката на контролната цифра. Провери го по снимката.'],
      ['warning', 'supplierVatNumber', 'ДДС номерът не минава проверката на контролната цифра. Провери го по снимката.'],
    ]);
  });

  test('VIES does not answer: a warning, not an error; not found: a warning to check the ЕИК; an answer for another ЕИК says nothing', () => {
    const asked = { eik: '175074752', vatNumber: 'BG175074752', country: 'BG' };
    expect(brief(snapshotOf({}, { supplierCheck: { status: 'unavailable', ...asked } }))).toEqual([
      ['warning', 'supplierEik', 'VIES не отговаря: доставчикът не е проверен. Провери го по снимката.'],
    ]);
    expect(brief(snapshotOf({}, { supplierCheck: { status: 'not_found', ...asked } }))).toEqual([
      ['warning', 'supplierEik', 'Доставчикът не е намерен във VIES. Провери ЕИК по снимката.'],
    ]);
    expect(problemsOf(snapshotOf({}, { supplierCheck: { status: 'found', ...asked, name: 'ХОТЕЛ РИЛА АД' } }))).toEqual([]);
    expect(problemsOf(snapshotOf({}, { supplierCheck: { status: 'not_found', ...asked, eik: '131071587' } }))).toEqual([]);
  });

  test('the VAT number and the country differ from the counterparty with the same ЕИК: a warning at each, with the two values', () => {
    expect(brief(snapshotOf({}, { counterparty: { ...RILA, vatNumber: null } }))).toEqual([
      ['warning', 'supplierVatNumber', 'Контрагентът с този ЕИК е записан без ДДС номер, а в документа е BG175074752. Провери го по снимката.'],
    ]);
    expect(brief(snapshotOf({ supplierVatNumber: null }, { counterparty: RILA }))).toEqual([
      ['warning', 'supplierVatNumber', 'Контрагентът с този ЕИК е записан с ДДС номер BG175074752, а в документа няма. Провери го по снимката.'],
    ]);
    expect(brief(snapshotOf({}, { counterparty: { ...RILA, country: 'RO' } }))).toEqual([
      ['warning', 'supplierCountry', 'Контрагентът с този номер е записан с държава Румъния, а в документа е България. Провери я по снимката.'],
    ]);
    // A counterparty outside the EU keeps its number as a registration number and has no VAT number to compare.
    const cloudbase = snapshotOf(
      { supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: 'EU372008134', supplierCountry: 'US', number: 'INV-2026-1187', lines: [{ treatmentId: 't-none', netCents: 24000, vatCents: 0 }], grossCents: 24000 },
      { counterparty: { id: 'c-2', name: 'Cloudbase Inc.', vatNumber: null, registrationNumber: 'EU372008134', country: 'US' } },
    );
    expect(problemsOf(cloudbase)).toEqual([]);
  });

  test('the name differs from the counterparty with the same ЕИК: a warning; the case and the quotes do not count', () => {
    expect(brief(snapshotOf({}, { counterparty: { ...RILA, name: 'Рила Хотелс АД' } }))).toEqual([
      ['warning', 'supplierName', 'Контрагентът с този номер е записан като „Рила Хотелс АД“. Провери името по снимката.'],
    ]);
    expect(problemsOf(snapshotOf({}, { counterparty: { ...RILA, name: '"ХОТЕЛ РИЛА" АД' } }))).toEqual([]);
  });

  test('the line under the group: found and new, found and already a counterparty, outside the EU, VIES silent', () => {
    const asked = { eik: '175074752', vatNumber: 'BG175074752', country: 'BG' };
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'found', ...asked, name: 'ХОТЕЛ РИЛА АД' } }))).toEqual({
      tone: 'ok', text: 'Намерен във VIES: ХОТЕЛ РИЛА АД. Ще се добави като контрагент при потвърждението.',
    });
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'found', ...asked, name: null }, counterparty: { ...RILA, name: 'Хотел Рила АД' } }))).toEqual({
      tone: 'ok', text: 'Намерен във VIES. Вече е контрагент: „Хотел Рила АД“.',
    });
    expect(supplierLine(snapshotOf(CLOUDBASE, { supplierCheck: { status: 'skipped', eik: null, vatNumber: null, country: 'US' } }))).toEqual({
      tone: 'muted', text: 'Доставчик извън ЕС: няма проверка във VIES. Ще се добави като контрагент при потвърждението.',
    });
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'unavailable', ...asked } }))?.tone).toBe('warning');
    // Not checked yet for the numbers of the form: nothing to say.
    expect(supplierLine(snapshotOf({ supplierEik: '131071587' }, { supplierCheck: { status: 'found', ...asked } }))).toBeNull();
  });

  test('a supplier without a country: an error at the country, the confirmation is refused and no Bulgarian counterparty is made; chosen, the country goes to the counterparty', () => {
    const MESSAGE = 'Липсва държавата на доставчика. Избери я по адреса му в документа.';
    const none = snapshotOf({ supplierCountry: null });
    expect(brief(none)).toEqual([['error', 'supplierCountry', MESSAGE]]);
    expect(decideExpense(none, { type: 'confirm' })).toEqual({ ok: false, code: 'EXPENSE_HAS_ERRORS', message: `Разходът не се потвърждава, докато има грешка: ${MESSAGE}` });
    // A country of spaces is no country.
    expect(brief(snapshotOf({ supplierCountry: ' ' }))).toEqual([['error', 'supplierCountry', MESSAGE]]);
    // Also a supplier the company has as a counterparty: the country of the document is chosen, not taken from it.
    expect(brief(snapshotOf({ supplierCountry: null }, { counterparty: RILA }))).toEqual([['error', 'supplierCountry', MESSAGE]]);
    const chosen = decideExpense(none, { type: 'change', fields: { ...none.fields, supplierCountry: 'RO', supplierEik: null, supplierVatNumber: 'RO14399840' } });
    if (!chosen.ok) throw new Error(chosen.message);
    expect(decideExpense({ ...none, fields: chosen.fields }, { type: 'confirm' })).toMatchObject({ ok: true, supplier: { country: 'RO' } });
  });

  test('what VIES is asked: the ЕИК of a Bulgarian supplier, the VAT number of one from the EU, nothing outside the EU', () => {
    expect(viesQuestion(snapshotOf().fields)).toEqual({ kind: 'bg-eik', eik: '175074752' });
    expect(viesQuestion(snapshotOf({ supplierEik: null, supplierVatNumber: 'DE 811569869', supplierCountry: 'DE' }).fields)).toEqual({ kind: 'vat-number', vatNumber: 'DE811569869' });
    expect(viesQuestion(snapshotOf(CLOUDBASE).fields)).toBeNull();
  });
});

describe('a change of a field and „Вярно е“', () => {
  const change = (snapshot: ExpenseSnapshot, fields: Partial<ExpenseFields>) => {
    const answer = decideExpense(snapshot, { type: 'change', fields: { ...snapshot.fields, ...fields } });
    if (!answer.ok) throw new Error(answer.message);
    return answer;
  };
  const after = (snapshot: ExpenseSnapshot, changed: { fields: ExpenseFields; scanNotes: ExpenseSnapshot['scanNotes']; dismissed: readonly string[]; fieldSources: ExpenseSnapshot['fieldSources'] }): ExpenseSnapshot => ({
    ...snapshot, fields: changed.fields, scanNotes: changed.scanNotes, dismissed: changed.dismissed, fieldSources: changed.fieldSources,
  });

  // The restaurant: a digit of the number is smudged, and the scan hesitates between two numbers.
  const RESTAURANT = snapshotOf({ supplierName: 'Под липите ЕООД', number: '0000002318' }, {
    scanNotes: [{ field: 'number', severity: 'warning', text: 'Една цифра е размазана на снимката', options: ['0000002318', '0000002378'] }],
  });

  test('the note of a field goes once a person changes the field, and the field is marked as changed by a person', () => {
    expect(brief(RESTAURANT)).toEqual([['warning', 'number', 'Една цифра е размазана на снимката']]);
    const changed = change(RESTAURANT, { number: '0000002378' });
    expect(changed.scanNotes).toEqual([]);
    expect(changed.fieldSources).toEqual({ number: { changed: true } });
    expect(problemsOf(after(RESTAURANT, changed))).toEqual([]);
    // A change of another field leaves the note.
    expect(change(RESTAURANT, { description: 'Обяд' }).scanNotes).toHaveLength(1);
  });

  test('a note of a new scan on the lines by rate goes once a person changes any line: its rate, its base or its VAT', () => {
    const OTHER_LINES = { field: 'lines', severity: 'warning', text: 'Новото сканиране прочете други редове по ставка (20%: основа 198,50 €, ДДС 39,70 €). Редовете на разхода не са сменени: сравни ги със снимката.' } as const;
    const hotel = snapshotOf({}, { scanNotes: [OTHER_LINES] });
    expect(change(hotel, { lines: [{ treatmentId: 't-9', netCents: 18000, vatCents: 1620 }, { treatmentId: 't-20', netCents: 3600, vatCents: 720 }] }).scanNotes).toEqual([]);
    expect(change(hotel, { lines: [{ treatmentId: 't-0', netCents: 18000, vatCents: 1620 }, { treatmentId: 't-20', netCents: 3500, vatCents: 700 }] }).scanNotes).toEqual([]);
    // A change of the total is not a change of the lines.
    expect(change(hotel, { grossCents: 23900 }).scanNotes).toEqual([OTHER_LINES]);
  });

  test('„Вярно е“ takes a note of the scan off; a general note too', () => {
    const [warning] = problemsOf(RESTAURANT);
    const answer = decideExpense(RESTAURANT, { type: 'dismiss', problemId: warning?.id ?? '' });
    expect(answer).toMatchObject({ ok: true, scanNotes: [] });
  });

  test('„Вярно е“ on a check of the code is kept, and holds until its field changes', () => {
    const short = snapshotOf({ number: '4512' });
    const answer = decideExpense(short, { type: 'dismiss', problemId: 'number-digits:number' });
    if (!answer.ok) throw new Error(answer.message);
    expect(answer.dismissed).toEqual(['number-digits:number']);
    const dismissed = after(short, answer);
    expect(problemsOf(dismissed)).toEqual([]);
    // Another field changes: still dismissed. The number changes to another short one: the warning is back.
    expect(change(dismissed, { description: 'Нощувка' }).dismissed).toEqual(['number-digits:number']);
    const retyped = change(dismissed, { number: '4513' });
    expect(retyped.dismissed).toEqual([]);
    expect(brief(after(dismissed, retyped)).map(([severity, field]) => [severity, field])).toEqual([['warning', 'number']]);
  });

  test('an error is not taken off with „Вярно е“, and a problem that is gone is not found', () => {
    const fuel = snapshotOf({ number: null });
    expect(decideExpense(fuel, { type: 'dismiss', problemId: 'required:number' })).toEqual({ ok: false, code: 'VALIDATION_FAILED', message: 'Грешка не се маха с „Вярно е“: поправи полето.' });
    expect(decideExpense(fuel, { type: 'dismiss', problemId: 'number-digits:number' })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  test('the sums of the lines are kept as typed, never worked out: the base and the VAT of the document are their sums', () => {
    const changed = change(snapshotOf(), { lines: [{ treatmentId: 't-9', netCents: 18000, vatCents: 1620 }, { treatmentId: 't-20', netCents: 3500, vatCents: 100 }] });
    expect(changed.fields.lines[1]).toEqual({ treatmentId: 't-20', netCents: 3500, vatCents: 100 });
    // 180,00 + 35,00 = 215,00; 16,20 + 1,00 = 17,20.
    expect([changed.netCents, changed.vatCents]).toEqual([21500, 1720]);
    expect(changed.fields.grossCents).toBe(23820);
    expect(change(snapshotOf(), { lines: [{ treatmentId: 't-9', netCents: null, vatCents: null }] }).netCents).toBeNull();
  });

  test('a line is added, removed and its rate changed; two lines of one rate and a treatment that is not of an expense are refused', () => {
    const one = change(snapshotOf(), { lines: [{ treatmentId: 't-0', netCents: 21500, vatCents: 0 }] });
    expect(one.fields.lines).toEqual([{ treatmentId: 't-0', netCents: 21500, vatCents: 0 }]);
    const twice = decideExpense(snapshotOf(), { type: 'change', fields: { ...HOTEL, lines: [{ treatmentId: 't-9', netCents: 1, vatCents: 0 }, { treatmentId: 't-9', netCents: 2, vatCents: 0 }] } });
    expect(twice).toEqual({ ok: false, code: 'VALIDATION_FAILED', message: 'Има два реда с една и съща ставка. Събери ги в един.', field: 'lines.1.treatmentId' });
    const unknown = decideExpense(snapshotOf(), { type: 'change', fields: { ...HOTEL, lines: [{ treatmentId: 'sale-20', netCents: 1, vatCents: 0 }] } });
    expect(unknown).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', field: 'lines.0.treatmentId' });
  });

  test('a change of the ЕИК, the VAT number or the country sends the check of the supplier again; a change of the name does not', () => {
    expect(change(snapshotOf(), { supplierEik: '131071587' }).supplierChanged).toBe(true);
    expect(change(snapshotOf(), { supplierCountry: 'DE' }).supplierChanged).toBe(true);
    expect(change(snapshotOf(), { supplierName: 'Хотел Рила' }).supplierChanged).toBe(false);
  });

  test('a person types the VAT number of a Bulgarian company while the ЕИК is empty: the ЕИК is its nine digits, said to be from the VAT number; an ЕИК a person typed is never replaced', () => {
    const empty = snapshotOf({ supplierEik: null, supplierVatNumber: null, recipientVatNumber: null });
    const typed = change(empty, { supplierVatNumber: 'bg 175074752', recipientVatNumber: 'BG206450255' });
    expect([typed.fields.supplierEik, typed.fields.recipientEik]).toEqual(['175074752', '206450255']);
    expect([typed.fieldSources['supplierEik'], typed.fieldSources['supplierVatNumber'], typed.fieldSources['recipientEik']]).toEqual([{ fromVatNumber: true }, { changed: true }, { fromVatNumber: true }]);
    // The supplier is another one now: it is checked again.
    expect(typed.supplierChanged).toBe(true);

    // The VAT number is corrected: the ЕИК that came from it follows it, and goes with it.
    const derived = after(empty, typed);
    expect(change(derived, { supplierVatNumber: 'BG131071587' }).fields.supplierEik).toBe('131071587');
    expect(change(derived, { supplierVatNumber: null }).fields.supplierEik).toBeNull();
    // An ЕИК a person typed is the person's: the VAT number does not replace it.
    const own = change(derived, { supplierEik: '131071587' });
    expect([own.fields.supplierEik, own.fieldSources['supplierEik']]).toEqual(['131071587', { changed: true }]);
    expect(change(after(derived, own), { supplierVatNumber: 'BG206450255' }).fields.supplierEik).toBe('131071587');
    // Ten digits are a person, and DE is not Bulgaria: no ЕИК.
    expect([change(empty, { supplierVatNumber: 'BG7501010010' }).fields.supplierEik, change(empty, { supplierVatNumber: 'DE811569869', supplierCountry: 'DE' }).fields.supplierEik]).toEqual([null, null]);
  });

  test('a kind is changed to a note, which names its invoice; back to an invoice it names none', () => {
    const note = change(snapshotOf(), { kind: 'credit_note', correctedNumber: ' 0000004500 ', correctedIssueDate: '2026-12-01' });
    expect([note.fields.kind, note.fields.correctedNumber, note.fields.correctedIssueDate]).toEqual(['credit_note', '0000004500', '2026-12-01']);
    const back = change(after(snapshotOf(), note), { kind: 'invoice' });
    expect([back.fields.correctedNumber, back.fields.correctedIssueDate]).toEqual([null, null]);
  });

  test('only an expense that awaits a confirmation is changed', () => {
    for (const status of ['scanning', 'confirmed', 'rejected'] as const) {
      expect(decideExpense(snapshotOf({}, { status }), { type: 'change', fields: HOTEL })).toEqual({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: 'Разходът не чака потвърждение и не се променя.' });
    }
  });
});

describe('an expense in another currency', () => {
  const CLOUDBASE: Partial<ExpenseFields> = {
    supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: null, supplierCountry: 'US', number: 'INV-2026-1187', currency: 'USD',
    lines: [{ treatmentId: 't-rc', netCents: 24000, vatCents: 0 }], grossCents: 24000,
  };

  test('Cloudbase: 240,00 USD at 1,0842 are 221,36 €, with the rate and its date, before any confirmation', () => {
    // 240,00 / 1,0842 = 221,3613…
    expect(expenseEuro(snapshotOf(CLOUDBASE, { rate: USD_RATE }))).toEqual({
      netEurCents: 22136, vatEurCents: 0, grossEurCents: 22136, lines: [{ treatmentId: 't-rc', netEurCents: 22136, vatEurCents: 0 }], rate: '1.084200', rateDate: '2026-12-10', rateSource: 'ecb',
    });
  });

  test('without a rate for the date of the tax event: an error at the currency, and no sum in euro', () => {
    const noRate = snapshotOf(CLOUDBASE);
    expect(brief(noRate).filter(([severity]) => severity === 'error')).toEqual([
      ['error', 'currency', 'Няма курс на ЕЦБ за USD за 10.12.2026: сумите в евро не могат да се сметнат. Провери валутата и датата на данъчното събитие.'],
    ]);
    expect(expenseEuro(noRate)).toBeNull();
    // Without a date of the tax event the rate is the one for the date of issue.
    expect(brief(snapshotOf({ ...CLOUDBASE, taxEventDate: null, issueDate: '2026-12-11' }))[0]?.[2]).toContain('за USD за 11.12.2026');
  });

  test('an expense in euro has its sums in euro as they are, with no rate: the hotel is 215,00 + 23,20 = 238,20', () => {
    expect(expenseEuro(snapshotOf())).toMatchObject({ netEurCents: 21500, vatEurCents: 2320, grossEurCents: 23820, rate: null, rateDate: null, rateSource: null });
  });
});

describe('an expense in leva', () => {
  // A document of 17.12.2025 in leva only: 2 115,00 + 20% 423,00 = 2 538,00 лв. The ECB has no rate for the lev.
  const LEVA: Partial<ExpenseFields> = {
    issueDate: '2025-12-17', taxEventDate: '2025-12-17', currency: 'BGN', lines: [{ treatmentId: 't-20', netCents: 211500, vatCents: 42300 }], grossCents: 253800,
  };

  test('2 538,00 лв. are 1 297,66 € by the fixed rate 1,95583, line by line and then summed; no rate of the ECB is asked for and none is missing', () => {
    const leva = snapshotOf(LEVA, { rate: null });
    // 2 115,00 / 1,95583 = 1 081,3823… and 423,00 / 1,95583 = 216,2765…: 1 081,38 + 216,28 = 1 297,66.
    expect(expenseEuro(leva)).toEqual({
      netEurCents: 108138, vatEurCents: 21628, grossEurCents: 129766, lines: [{ treatmentId: 't-20', netEurCents: 108138, vatEurCents: 21628 }], rate: '1.95583', rateDate: '2025-12-17', rateSource: 'fixed',
    });
    expect(problemsOf(leva)).toEqual([]);
    expect(decideExpense(leva, { type: 'confirm' })).toMatchObject({ ok: true, euro: { grossEurCents: 129766, rate: '1.95583', rateSource: 'fixed' } });
  });
});

describe('an expense of 2025 in another currency', () => {
  // Cloudbase of 15.12.2025: 100,05 USD by reverse charge. The ECB published 1,1753 dollars for a euro that day.
  const DEC_2025: Partial<ExpenseFields> = {
    supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: null, supplierCountry: 'US', number: 'INV-2025-0977', currency: 'USD',
    issueDate: '2025-12-15', taxEventDate: '2025-12-15', lines: [{ treatmentId: 't-rc', netCents: 10005, vatCents: 0 }], grossCents: 10005,
  };
  const RATE_2025 = { currency: 'USD', date: '2025-12-15', rate: '1.175300', source: 'ecb' } as const;

  test('the base was in leva by the rate of the ECB, to the stotinka, and the leva become euro by the fixed rate: 100,05 USD are 166,49 лв. and 85,12 €', () => {
    // 100,05 × 1,95583 / 1,1753 = 166,4943… лв. → 166,49; 166,49 / 1,95583 = 85,1250… € → 85,12. Straight to euro it would be
    // 100,05 / 1,1753 = 85,1272… → 85,13: a cent the law of 2025 does not give.
    const old = snapshotOf(DEC_2025, { rate: RATE_2025, today: '2026-12-18' });
    expect(expenseEuro(old)).toMatchObject({ netEurCents: 8512, vatEurCents: 0, grossEurCents: 8512, rate: '1.175300', rateDate: '2025-12-15', rateSource: 'ecb' });
    expect(brief(old).filter(([severity]) => severity === 'error')).toEqual([]);
    expect(decideExpense(old, { type: 'confirm' })).toMatchObject({ ok: true, euro: { grossEurCents: 8512 } });
  });

  test('from 1.1.2026 the currency goes to euro at once, also by a rate of 31.12.2025 for a tax event on a holiday', () => {
    const newYear = snapshotOf({ ...DEC_2025, issueDate: '2026-01-01', taxEventDate: '2026-01-01' }, { rate: { ...RATE_2025, date: '2025-12-31' } });
    expect(expenseEuro(newYear)).toMatchObject({ netEurCents: 8513, rateDate: '2025-12-31' });
  });
});

describe('a currency or a kind nobody chose', () => {
  test('no currency: an error at the currency, the confirmation is refused, the sums carry no sign and none is turned into euro; chosen, the expense is confirmed', () => {
    // The VAT of the second line is 1,00 where the rate gives 7,00: the sums of the warning are said without a currency.
    const none = snapshotOf({ currency: null, lines: [{ treatmentId: 't-9', netCents: 18000, vatCents: 1620 }, { treatmentId: 't-20', netCents: 3500, vatCents: 100 }], grossCents: 23220 });
    expect(brief(none)).toEqual([
      ['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.'],
      ['warning', 'line-1-vat', 'ДДС 1,00 не е 20% от основата 35,00: по ставката е 7,00.'],
    ]);
    expect(expenseEuro(none)).toBeNull();
    expect(decideExpense(none, { type: 'confirm' })).toEqual({ ok: false, code: 'EXPENSE_HAS_ERRORS', message: 'Разходът не се потвърждава, докато има грешка: Валутата не е прочетена от документа. Избери я по снимката.' });

    const unread = snapshotOf({ currency: null });
    // A date without a rate says nothing while there is no currency to have a rate.
    expect(brief(unread)).toEqual([['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.']]);
    const chosen = decideExpense(unread, { type: 'change', fields: { ...unread.fields, currency: 'EUR' } });
    if (!chosen.ok) throw new Error(chosen.message);
    const after = { ...unread, fields: chosen.fields, fieldSources: chosen.fieldSources };
    expect(problemsOf(after)).toEqual([]);
    expect(decideExpense(after, { type: 'confirm' })).toMatchObject({ ok: true, euro: { grossEurCents: 23820, rate: null } });
  });

  test('no kind: an error at the kind until a person chooses it; a document that is not an invoice has no kind to choose', () => {
    const none = snapshotOf({ kind: null });
    expect(brief(none)).toEqual([['error', 'kind', 'Видът на документа не е прочетен. Избери го по снимката.']]);
    expect(decideExpense(none, { type: 'confirm' })).toMatchObject({ ok: false, code: 'EXPENSE_HAS_ERRORS' });
    const chosen = decideExpense(none, { type: 'change', fields: { ...none.fields, kind: 'invoice' } });
    if (!chosen.ok) throw new Error(chosen.message);
    expect(problemsOf({ ...none, fields: chosen.fields })).toEqual([]);
    const receipt = { field: null, severity: 'error', text: 'Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.', rejectOnly: true } as const;
    expect(brief(snapshotOf({ kind: null }, { scanNotes: [receipt] }))).toEqual([['error', null, receipt.text]]);
  });
});

describe('the address of the supplier', () => {
  const ADDRESS = { supplierStreet: 'ул. „Спортна“', supplierStreetNumber: '2', supplierCity: 'Рила', supplierPostalCode: '2630', supplierRegion: 'Кюстендил' };

  test('the parts of the address go to the new counterparty with the confirmation; a counterparty the company has is linked as it is', () => {
    const fresh = decideExpense(snapshotOf(ADDRESS), { type: 'confirm' });
    expect(fresh).toMatchObject({ ok: true, counterpartyId: null, supplier: { name: 'Хотел Рила АД', street: 'ул. „Спортна“', streetNumber: '2', city: 'Рила', postalCode: '2630', region: 'Кюстендил' } });
    // The id of the counterparty the company has: nothing of it is written, whatever the document prints.
    expect(decideExpense(snapshotOf(ADDRESS, { counterparty: RILA }), { type: 'confirm' })).toMatchObject({ ok: true, counterpartyId: 'c-1' });
  });

  test('a postal code a Bulgarian counterparty cannot be kept with stops the confirmation of a new supplier, not of one the company has', () => {
    const odd = { ...ADDRESS, supplierPostalCode: '26-30' };
    expect(brief(snapshotOf(odd))).toEqual([['error', 'supplierPostalCode', 'Пощенският код в България е четири цифри, а тук е „26-30“. Поправи го по снимката или го изтрий: с него се записва новият контрагент.']]);
    expect(problemsOf(snapshotOf(odd, { counterparty: RILA }))).toEqual([]);
    expect(problemsOf(snapshotOf({ ...odd, supplierCountry: 'DE', supplierEik: null, supplierVatNumber: 'DE811569869' }))).toEqual([]);
  });
});

describe('the confirmation', () => {
  const confirm = (snapshot: ExpenseSnapshot) => decideExpense(snapshot, { type: 'confirm' });

  test('the hotel is confirmed: the sides as printed, the sums in euro by rate, and a new counterparty', () => {
    const company = { name: 'ФЮЧЪР ЕКС ЕООД', eik: '206450255', vatNumber: 'BG206450255' };
    expect(confirm(snapshotOf({ supplierIban: 'BG80BNBG96611020345678', ...recipientOf(company) }))).toEqual({
      ok: true,
      supplier: { name: 'Хотел Рила АД', eik: '175074752', vatNumber: 'BG175074752', country: 'BG', iban: 'BG80BNBG96611020345678', street: null, streetNumber: null, city: null, postalCode: null, region: null },
      // The recipient as the document prints it, not as the company is kept.
      recipient: company,
      euro: {
        netEurCents: 21500, vatEurCents: 2320, grossEurCents: 23820, rate: null, rateDate: null, rateSource: null,
        lines: [{ treatmentId: 't-9', netEurCents: 18000, vatEurCents: 1620 }, { treatmentId: 't-20', netEurCents: 3500, vatEurCents: 700 }],
      },
      counterpartyId: null,
    });
  });

  test('a supplier that is a counterparty already is linked to it, and none is made; nothing read of the recipient: the own company', () => {
    const answer = confirm(snapshotOf({}, { counterparty: { ...RILA, name: 'Хотел Рила АД' } }));
    expect(answer).toMatchObject({ ok: true, counterpartyId: 'c-1', recipient: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' } });
  });

  test('warnings do not stop it: the short number of the hotel is confirmed', () => {
    const short = snapshotOf({ number: '4512' });
    expect(problemCounts(problemsOf(short))).toEqual({ errors: 0, warnings: 1 });
    expect(confirm(short).ok).toBe(true);
  });

  test('an error stops it: the fuel without a number, Cloudbase without a rate, a second expense with the same supplier and number', () => {
    expect(confirm(snapshotOf({ number: null }))).toEqual({ ok: false, code: 'EXPENSE_HAS_ERRORS', message: 'Разходът не се потвърждава, докато има грешка: Липсва номерът на документа' });
    expect(confirm(snapshotOf({ currency: 'USD' }))).toMatchObject({ ok: false, code: 'EXPENSE_HAS_ERRORS' });
    expect(confirm(snapshotOf({}, { duplicates: [{ id: 'expense-1' }] }))).toMatchObject({ ok: false, code: 'EXPENSE_HAS_ERRORS' });
  });

  test('Cloudbase is confirmed with 221,36 € at the rate 1,0842 of 10.12.2026', () => {
    const answer = confirm(snapshotOf({ supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: null, supplierCountry: 'US', number: 'INV-2026-1187', currency: 'USD', lines: [{ treatmentId: 't-rc', netCents: 24000, vatCents: 0 }], grossCents: 24000 }, { rate: USD_RATE }));
    expect(answer).toMatchObject({ ok: true, euro: { grossEurCents: 22136, rate: '1.084200', rateDate: '2026-12-10' } });
  });

  test('only an expense that awaits a confirmation is confirmed', () => {
    for (const status of ['scanning', 'confirmed', 'rejected'] as const) {
      expect(confirm(snapshotOf({}, { status }))).toMatchObject({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
    }
  });
});

describe('the rows of the table „Потвърдени“', () => {
  test('each row is under the month of its date of issue; the sum of a credit note is with a minus, however it is printed', () => {
    const rows = expenseTableRows([
      { id: 'hotel', kind: 'invoice', tableDate: '2026-12-10', grossCents: 23820, grossEurCents: 23820 },
      { id: 'credit', kind: 'credit_note', tableDate: '2026-12-03', grossCents: 5000, grossEurCents: 5000 },
      { id: 'credit-printed-with-minus', kind: 'credit_note', tableDate: '2026-12-02', grossCents: -1200, grossEurCents: -1200 },
      { id: 'debit', kind: 'debit_note', tableDate: '2026-11-28', grossCents: 1200, grossEurCents: 1200 },
      // A rejected receipt nothing was read of: it stands by the day it was received, with no sum (not 0,00).
      { id: 'receipt', kind: 'invoice', tableDate: '2026-11-20', grossCents: null, grossEurCents: null },
    ]);
    expect(rows.map((row) => [row.document.id, row.month, row.grossCents])).toEqual([
      ['hotel', '2026-12', 23820],
      ['credit', '2026-12', -5000],
      ['credit-printed-with-minus', '2026-12', -1200],
      ['debit', '2026-11', 1200],
      ['receipt', '2026-11', null],
    ]);
  });

  test('a row in another currency has its sum in euro too, the one the sum of its month counts: Cloudbase 240,00 USD is 221,36 €; a credit note in dollars takes it away', () => {
    const rows = expenseTableRows([
      { id: 'cloudbase', kind: 'invoice', tableDate: '2026-12-10', grossCents: 24000, grossEurCents: 22136 },
      { id: 'cloudbase-credit', kind: 'credit_note', tableDate: '2026-12-11', grossCents: 2400, grossEurCents: 2214 },
    ]);
    expect(rows.map((row) => [row.document.id, row.grossCents, row.grossEurCents])).toEqual([
      ['cloudbase', 24000, 22136],
      ['cloudbase-credit', -2400, -2214],
    ]);
  });

  test('the sum of a month in euro: the invoices and the debit notes less the credit notes, without the rejected; the expense in dollars by its rate', () => {
    // The hotel 238,20 €, Cloudbase 240,00 USD = 221,36 €, a debit note 12,00 €, less a credit note 50,00 €:
    // 238,20 + 221,36 + 12,00 - 50,00 = 421,56 €. The rejected 99,00 € and the 10,00 € that still wait are not in it.
    expect(
      confirmedEurCents([
        { kind: 'invoice', status: 'confirmed', grossEurCents: 23820 + 22136 },
        { kind: 'debit_note', status: 'confirmed', grossEurCents: 1200 },
        { kind: 'credit_note', status: 'confirmed', grossEurCents: 5000 },
        { kind: 'invoice', status: 'rejected', grossEurCents: 9900 },
        { kind: 'invoice', status: 'awaiting_confirmation', grossEurCents: 1000 },
      ]),
    ).toBe(42156);
    // A credit note printed with a minus counts the same.
    expect(confirmedEurCents([{ kind: 'invoice', status: 'confirmed', grossEurCents: 23820 }, { kind: 'credit_note', status: 'confirmed', grossEurCents: -5000 }])).toBe(18820);
  });
});

describe('the result of a scan', () => {
  // A field the scan read, with its place on page 1 when `x` is given; and one it did not.
  const read = <Value>(value: Value, x?: number): Scanned<Value> => ({ value, box: x === undefined ? null : { page: 1, x, y: 100, width: 200, height: 30 }, note: null });
  const NONE = { value: null, box: null, note: null };
  const unread = (note: string): Scanned<never> => ({ value: null, box: null, note });

  // „Хотел Рила“ as the scan reads it: the night at 9% and the dinner at 20%, 238,20 in all.
  const HOTEL_SCAN: ScannedDocument = {
    pages: [1],
    kind: read('invoice'),
    number: read('0000004512', 900),
    issueDate: read('2026-12-10'),
    taxEventDate: read('2026-12-10'),
    dueDate: NONE,
    supplier: { name: read('Хотел Рила АД'), eik: read('175074752'), vatNumber: read('BG 175074752'), country: read('BG'), address: read('гр. Рила, ул. „Спортна“ 2'), street: read('ул. „Спортна“'), streetNumber: read('2'), city: read('Рила'), postalCode: NONE, region: NONE, iban: NONE },
    recipient: { name: read('Фючър Екс ЕООД'), eik: read('206450255'), vatNumber: read('BG206450255') },
    currency: read('EUR'),
    rateLines: [
      { treatment: read('expense_reduced_9'), netCents: read(18000), vatCents: read(1620) },
      { treatment: read('expense_standard_20'), netCents: read(3500), vatCents: read(700) },
    ],
    grossCents: read(23820, 1200),
    correctedInvoice: { number: NONE, issueDate: NONE },
    description: read('Хотел'),
    note: null,
    notInvoice: null,
  };
  // A confirmed expense keeps the recipient its document prints: the one HOTEL_SCAN reads.
  const TO_FUTUREX = recipientOf({ name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' });
  // An expense as its upload leaves it: being scanned, with nothing but the day it was received.
  const SCANNING = snapshotOf(
    { supplierName: null, supplierEik: null, supplierVatNumber: null, supplierCountry: null, number: null, issueDate: null, taxEventDate: null, description: null, lines: [], grossCents: null },
    { status: 'scanning' },
  );
  const scan = (documents: ScannedDocument[], more: { snapshot?: ExpenseSnapshot; pageCount?: number; scannedPages?: number; ownPages?: number[] | null; takenPages?: number[] } = {}) => {
    const scannedPages = more.scannedPages ?? Math.max(...documents.flatMap((document) => document.pages));
    const answer = decideExpense(more.snapshot ?? SCANNING, {
      type: 'scanResult', documents, scannedPages, pageCount: more.pageCount ?? scannedPages, ownPages: more.ownPages ?? null, takenPages: more.takenPages ?? [],
    });
    if (!answer.ok || 'compared' in answer) throw new Error('not a scan that fills the expense');
    return answer.expenses;
  };
  const awaiting = (expense: ReturnType<typeof scan>[number]): ExpenseSnapshot => ({
    ...SCANNING, status: 'awaiting_confirmation', fields: expense.fields, scanNotes: expense.scanNotes, fieldSources: expense.fieldSources,
  });

  test('the hotel fills itself: the supplier, the kind, the number, the dates, the currency, the lines by rate, the total and the description; nothing is flagged', () => {
    const [hotel, ...more] = scan([HOTEL_SCAN]);
    expect(more).toEqual([]);
    // The day it was received stays the day of the upload; the VAT number is kept without spaces.
    // The recipient as printed, and the address of the supplier in the parts the scan gave: a part it gave none of is empty.
    expect(hotel?.fields).toEqual({
      ...HOTEL, recipientName: 'Фючър Екс ЕООД', recipientEik: '206450255', recipientVatNumber: 'BG206450255',
      supplierStreet: 'ул. „Спортна“', supplierStreetNumber: '2', supplierCity: 'Рила', supplierPostalCode: null, supplierRegion: null,
    });
    // 180,00 + 35,00 = 215,00 and 16,20 + 7,00 = 23,20: the sums of the lines as printed.
    expect([hotel?.netCents, hotel?.vatCents]).toEqual([21500, 2320]);
    expect(hotel?.pages).toEqual([1]);
    // The address as printed, on one line, stays with the supplier too.
    expect(hotel?.supplierAddress).toBe('гр. Рила, ул. „Спортна“ 2');
    expect(hotel === undefined ? [] : problemsOf(awaiting(hotel))).toEqual([]);
  });

  test('what the scan read is kept next to the value of the field, with its place on the page', () => {
    const [hotel] = scan([HOTEL_SCAN]);
    expect(hotel?.fieldSources['number']).toEqual({ scanned: '0000004512', box: { page: 1, x: 900, y: 100, width: 200, height: 30 } });
    expect(hotel?.fieldSources['gross']).toEqual({ scanned: '238,20', box: { page: 1, x: 1200, y: 100, width: 200, height: 30 } });
    expect(hotel?.fieldSources['line-0-treatment']).toEqual({ scanned: '9%', box: null });
    expect(hotel?.fieldSources['line-1-vat']).toEqual({ scanned: '7,00', box: null });
    // A field that is not in the document (the due date, the IBAN) has nothing kept, and nothing flagged.
    expect(hotel?.fieldSources['dueDate']).toBeUndefined();
    expect(hotel?.fieldSources['supplierIban']).toBeUndefined();
  });

  test('a line takes the version of its rate in force on the date of the tax event the scan read: 9% of 2025 for 17.12.2025, 9% of 2026 for 10.12.2026', () => {
    const t9Of2025 = { ...T9, id: 't-9-2025', validTo: '2025-12-31' };
    const versions = { ...SCANNING, treatments: [T20, t9Of2025, { ...T9, validFrom: '2026-01-01' }, T0, REVERSE, NO_VAT] };
    const dated = (day: string) => scan([{ ...HOTEL_SCAN, issueDate: read(day), taxEventDate: read(day) }], { snapshot: versions })[0];
    const of2025 = dated('2025-12-17');
    expect(of2025?.fields.lines.map((line) => line.treatmentId)).toEqual(['t-9-2025', 't-20']);
    expect(of2025 === undefined ? [] : problemsOf({ ...awaiting(of2025), treatments: versions.treatments })).toEqual([]);
    expect(dated('2026-12-10')?.fields.lines.map((line) => line.treatmentId)).toEqual(['t-9', 't-20']);
  });

  // A document that prints its sums both in leva and in euro is in the currency it is in, the other being for information
  // (Йоан, 18.12.2026: „записваме каквото си е валутата“).
  const said = (value: string | null, note: string): Scanned<string> => ({ value, box: null, note });

  test('a 2025 invoice in leva with euro for information is in BGN, with the leva as printed; the note that only says so is not left', () => {
    // 465,87 лв. (238,20 € for information): the night 352,05 + 31,68 and the dinner 68,45 + 13,69.
    const [leva] = scan([{
      ...HOTEL_SCAN,
      issueDate: read('2025-12-17'),
      taxEventDate: read('2025-12-17'),
      currency: said('BGN', 'Сумите са в лева, а сумите в евро са отпечатани за сведение.'),
      rateLines: [
        { treatment: read('expense_reduced_9'), netCents: read(35205), vatCents: read(3168) },
        { treatment: read('expense_standard_20'), netCents: read(6845), vatCents: read(1369) },
      ],
      grossCents: read(46587),
    }]);
    expect([leva?.fields.currency, leva?.fields.grossCents]).toEqual(['BGN', 46587]);
    expect(leva?.scanNotes).toEqual([]);
    expect(leva === undefined ? [] : problemsOf(awaiting(leva))).toEqual([]);
  });

  test('a 2026 invoice in euro with leva for information is in EUR, with the euro as printed; the note that only says so is not left', () => {
    const [euro] = scan([{ ...HOTEL_SCAN, currency: said('EUR', 'Сумите са в евро; левовете са за сведение по курс 1,95583.') }]);
    expect([euro?.fields.currency, euro?.fields.grossCents]).toEqual(['EUR', 23820]);
    expect(euro?.scanNotes).toEqual([]);
  });

  test('a document in leva and in euro whose own currency cannot be told: the currency stays empty, the note says why, and a person chooses', () => {
    const [unclear] = scan([{ ...HOTEL_SCAN, currency: said(null, 'Сумите са отпечатани и в лева, и в евро, и не личи в коя валута е документът.') }]);
    expect(unclear?.fields.currency).toBeNull();
    expect(unclear === undefined ? [] : brief(awaiting(unclear))).toEqual([
      ['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.'],
      ['warning', 'currency', 'Сумите са отпечатани и в лева, и в евро, и не личи в коя валута е документът.'],
    ]);
    // A doubt between the two, with both to choose from, stays as well; so does any other note on the currency.
    const [between] = scan([{ ...HOTEL_SCAN, currency: { ...said('EUR', 'Не личи дали сумите в лева или в евро са на документа.'), options: ['EUR', 'BGN'] } }]);
    expect(between?.scanNotes).toEqual([{ field: 'currency', severity: 'warning', text: 'Не личи дали сумите в лева или в евро са на документа.', options: ['EUR', 'BGN'] }]);
    // A doubt about leva or euro next to a currency read anyway is not dropped as if it added nothing.
    const [doubted] = scan([{ ...HOTEL_SCAN, currency: said('BGN', 'Сумите в лева и в евро са еднакво отпечатани: документът е в лева или в евро.') }]);
    expect(doubted?.scanNotes).toEqual([{ field: 'currency', severity: 'warning', text: 'Сумите в лева и в евро са еднакво отпечатани: документът е в лева или в евро.' }]);
    const [smudged] = scan([{ ...HOTEL_SCAN, currency: said('EUR', 'Знакът на валутата е размазан') }]);
    expect(smudged?.scanNotes).toEqual([{ field: 'currency', severity: 'warning', text: 'Знакът на валутата е размазан' }]);
  });

  test('the fuel whose number cannot be read: the field is empty with the note why, and the missing number stops the confirmation', () => {
    const [fuel] = scan([{ ...HOTEL_SCAN, number: unread('Номерът е на сгъвката на листа и не се чете') }]);
    expect(fuel?.fields.number).toBeNull();
    expect(fuel === undefined ? [] : brief(awaiting(fuel))).toEqual([
      ['error', 'number', 'Липсва номерът на документа'],
      ['warning', 'number', 'Номерът е на сгъвката на листа и не се чете'],
    ]);
  });

  test('the restaurant with a smudged digit: a warning under the number with the two values to choose from', () => {
    const [restaurant] = scan([{ ...HOTEL_SCAN, number: { value: '0000002318', box: null, note: 'Една цифра е размазана на снимката', options: ['0000002318', '0000002378'] } }]);
    expect(restaurant === undefined ? [] : problemsOf(awaiting(restaurant))).toEqual([
      { id: 'note:number:Една цифра е размазана на снимката', field: 'number', severity: 'warning', text: 'Една цифра е размазана на снимката', fields: ['number'], options: ['0000002318', '0000002378'] },
    ]);
  });

  test('a doubtful total and a doubtful date: each value to choose from is shown as a person reads it and taken as the form holds it; one that is no sum or no date is dropped', () => {
    // The total may be 238,20 or 288,20; the date 10.12 or 12.10 (and „някога“ is no date at all).
    const [doubtful] = scan([{
      ...HOTEL_SCAN,
      grossCents: { value: 23820, box: null, note: 'Втората цифра е размазана', options: [23820, 28820, 238.2] },
      issueDate: { value: '2026-12-10', box: null, note: 'Денят и месецът може да са разменени', options: ['2026-12-10', '2026-10-12', 'някога'] },
    }]);
    expect(doubtful?.scanNotes).toEqual([
      { field: 'issueDate', severity: 'warning', text: 'Денят и месецът може да са разменени', options: ['10.12.2026', '12.10.2026'], values: ['2026-12-10', '2026-10-12'] },
      { field: 'gross', severity: 'warning', text: 'Втората цифра е размазана', options: ['238,20 €', '288,20 €'], values: ['23820', '28820'] },
    ]);
    // A sum in dollars is shown in dollars; with one value left there is nothing to choose between.
    const [dollars] = scan([{ ...HOTEL_SCAN, currency: read('USD'), grossCents: { value: 23820, box: null, note: 'Размазано', options: [23820, 28820] }, issueDate: { value: '2026-12-10', box: null, note: 'Неясно', options: ['2026-12-10', 'някога'] } }]);
    expect(dollars?.scanNotes).toEqual([
      { field: 'issueDate', severity: 'warning', text: 'Неясно' },
      { field: 'gross', severity: 'warning', text: 'Размазано', options: ['238,20 USD', '288,20 USD'], values: ['23820', '28820'] },
    ]);
  });

  test('a value the form cannot hold is not taken: a date that is no date and a country that is no code stay empty, with a note', () => {
    const [odd] = scan([{ ...HOTEL_SCAN, issueDate: read('10.12.2026'), supplier: { ...HOTEL_SCAN.supplier, country: read('България') } }]);
    expect([odd?.fields.issueDate, odd?.fields.supplierCountry]).toEqual([null, null]);
    expect(odd?.scanNotes).toEqual([
      { field: 'supplierCountry', severity: 'warning', text: 'Държавата не е разпозната. Избери я по снимката.' },
      { field: 'issueDate', severity: 'warning', text: 'Датата не се чете като дата. Попълни я по снимката.' },
    ]);
    expect(odd?.fieldSources['issueDate']).toEqual({ scanned: '10.12.2026', box: null });
  });

  test('Cloudbase: 240,00 USD with reverse charge, and the warning for the protocol', () => {
    const [cloudbase] = scan([{
      ...HOTEL_SCAN, number: read('INV-2026-1187'), currency: read('usd'),
      supplier: { ...HOTEL_SCAN.supplier, name: read('Cloudbase Inc.'), eik: NONE, vatNumber: read('EU372008134'), country: read('US'), address: NONE, street: NONE, streetNumber: NONE, city: NONE },
      rateLines: [{ treatment: read('expense_reverse_charge'), netCents: read(24000), vatCents: read(0) }], grossCents: read(24000),
    }]);
    expect([cloudbase?.fields.currency, cloudbase?.fields.lines]).toEqual(['USD', [{ treatmentId: 't-rc', netCents: 24000, vatCents: 0 }]]);
    // With the rate of the ECB for its date, as the expense is read.
    expect(cloudbase === undefined ? [] : brief({ ...awaiting(cloudbase), rate: USD_RATE })).toEqual([['warning', 'line-0-treatment', 'Обратно начисляване: за този разход ще трябва протокол по чл. 117 ЗДДС.']]);
  });

  test('a currency and a kind the scan did not read stay empty, each with its error and the note of the scan; a line whose rate it did not name is not guessed', () => {
    const [vague] = scan([{ ...HOTEL_SCAN, kind: unread('Заглавието е откъснато'), currency: NONE, rateLines: [{ treatment: NONE, netCents: read(3500), vatCents: read(700) }], grossCents: { value: 4200, box: null, note: 'Размазано', options: [4200, 4700] } }]);
    expect([vague?.fields.kind, vague?.fields.currency, vague?.fields.lines]).toEqual([null, null, []]);
    // A sum to choose from is shown without a sign while there is no currency.
    expect(vague?.scanNotes).toEqual([
      { field: null, severity: 'warning', text: 'AI прочете ред по ставка с основа 35,00 и ДДС 7,00, но не разпозна ставката му. Добави реда по снимката.' },
      { field: 'kind', severity: 'warning', text: 'Заглавието е откъснато' },
      { field: 'gross', severity: 'warning', text: 'Размазано', options: ['42,00', '47,00'], values: ['4200', '4700'] },
    ]);
    expect(vague === undefined ? [] : brief(awaiting(vague)).filter(([severity]) => severity === 'error')).toEqual([
      ['error', 'kind', 'Видът на документа не е прочетен. Избери го по снимката.'],
      ['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.'],
      ['error', 'lines', 'Липсва основата'],
    ]);
  });

  test('a Bulgarian company printed with its VAT number and no ЕИК: the ЕИК is the nine digits of the VAT number, and the field says where it came from', () => {
    const [hotel] = scan([{
      ...HOTEL_SCAN,
      supplier: { ...HOTEL_SCAN.supplier, eik: NONE, vatNumber: read('BG 175074752') },
      recipient: { name: read('Фючър Екс ЕООД'), eik: NONE, vatNumber: read('BG206450255') },
    }]);
    expect([hotel?.fields.supplierEik, hotel?.fields.recipientEik]).toEqual(['175074752', '206450255']);
    // Not read by the scan and not typed by a person.
    expect([hotel?.fieldSources['supplierEik'], hotel?.fieldSources['recipientEik']]).toEqual([{ fromVatNumber: true }, { fromVatNumber: true }]);
    // The ЕИК is a value as any other: the check digit holds, VIES is asked by it, and the recipient is the own company by it.
    expect(hotel === undefined ? [] : problemsOf(awaiting(hotel))).toEqual([]);
    expect(hotel === undefined ? null : viesQuestion(hotel.fields)).toEqual({ kind: 'bg-eik', eik: '175074752' });
  });

  test('no ЕИК is made of a VAT number of ten digits (a person, not a company), nor of one of another country; an ЕИК that is printed is kept, and one that is not the digits of the VAT number is a warning that names both', () => {
    const of = (eik: Scanned<string>, vatNumber: string) => scan([{ ...HOTEL_SCAN, supplier: { ...HOTEL_SCAN.supplier, eik, vatNumber: read(vatNumber) } }])[0];
    expect(of(NONE, 'BG7501010010')?.fields.supplierEik).toBeNull();
    expect(of(NONE, 'DE811569869')?.fields.supplierEik).toBeNull();
    const printed = of(read('131071587'), 'BG175074752');
    expect([printed?.fields.supplierEik, printed?.fieldSources['supplierEik']]).toEqual(['131071587', { scanned: '131071587', box: null }]);
    expect(printed === undefined ? [] : brief(awaiting(printed))).toEqual([
      ['warning', 'supplierEik', 'ЕИК 131071587 не е цифрите на ДДС номера BG175074752, а на българска фирма двете са еднакви. Провери ги по снимката.'],
    ]);
    // The ЕИК of a branch is thirteen digits: the first nine are the ones of the company.
    expect(problemsOf(snapshotOf({ supplierEik: '1750747520018' })).map((problem) => problem.id)).not.toContain('eik-vat:supplierEik');
  });

  test('a recipient the scan read as another company is flagged at its field, with the place the scan gave', () => {
    const [office] = scan([{ ...HOTEL_SCAN, recipient: { name: read('Дими Консулт ООД'), eik: read('131 071 587', 300), vatNumber: NONE } }]);
    expect([office?.fields.recipientName, office?.fields.recipientEik, office?.fields.recipientVatNumber]).toEqual(['Дими Консулт ООД', '131071587', null]);
    expect(office?.fieldSources['recipientEik']).toEqual({ scanned: '131071587', box: { page: 1, x: 300, y: 100, width: 200, height: 30 } });
    expect(office === undefined ? [] : brief(awaiting(office)).map(([severity, field]) => [severity, field])).toEqual([['error', 'recipientEik']]);
  });

  test('a cash receipt is not an invoice: an error that only a rejection fixes', () => {
    const [receipt] = scan([{ ...HOTEL_SCAN, notInvoice: 'касова бележка' }]);
    const [first] = receipt === undefined ? [] : problemsOf(awaiting(receipt));
    expect(first).toEqual({
      id: 'note::Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.',
      field: null, severity: 'error', text: 'Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.', fields: [], rejectOnly: true,
    });
  });

  test('a cash receipt has no kind, and its error is the only thing flagged: the checks of an invoice and the notes of its fields say nothing of it', () => {
    // A receipt with a number of four digits, a VAT that is not 20% of its base, another recipient and a doubtful total.
    const [receipt] = scan([{
      ...HOTEL_SCAN, notInvoice: 'касов бон', number: read('4512'),
      rateLines: [{ treatment: read('expense_standard_20'), netCents: read(3500), vatCents: read(100) }],
      recipient: { name: read('Дими Консулт ООД'), eik: read('131071587'), vatNumber: NONE },
      grossCents: { value: 3600, box: null, note: 'Размазано', options: [3600, 3800] },
    }]);
    expect(receipt?.fields.kind).toBeNull();
    expect(receipt === undefined ? [] : brief(awaiting(receipt))).toEqual([
      ['error', null, 'Документът е касов бон, а не фактура или известие. Разходът може само да се отхвърли.'],
    ]);
    expect(receipt === undefined ? null : suggestedRejectReason(awaiting(receipt))).toBe('not_invoice');
  });

  test('a recipient that is another company is said once: by the error of the code, not again by a note of the scan on its fields', () => {
    const [office] = scan([{
      ...HOTEL_SCAN,
      recipient: { name: read('Примерна Фирма ЕООД'), eik: { value: '999000113', box: null, note: 'Получателят в документа е Примерна Фирма ЕООД (ЕИК 999000113), а не Фючър Екс ЕООД' }, vatNumber: NONE },
    }]);
    expect(office === undefined ? [] : brief(awaiting(office))).toEqual([
      ['error', 'recipientEik', 'Получателят в документа е „Примерна Фирма ЕООД“, ЕИК 999000113, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода.'],
    ]);
    // A note on the recipient of the own company is a note as any other.
    const [own] = scan([{ ...HOTEL_SCAN, recipient: { ...HOTEL_SCAN.recipient, name: { value: 'Фючър Екс ЕООД', box: null, note: 'Името е отрязано' } } }]);
    expect(own === undefined ? [] : brief(awaiting(own))).toEqual([['warning', 'recipientName', 'Името е отрязано']]);
  });

  test('a file with two documents gives two expenses, each with its pages', () => {
    const second: ScannedDocument = { ...HOTEL_SCAN, pages: [2, 3], number: read('0000004513'), supplier: { ...HOTEL_SCAN.supplier, name: read('Вивател ЕАД') } };
    const [first, other, ...more] = scan([HOTEL_SCAN, second]);
    expect(more).toEqual([]);
    expect([first?.pages, first?.fields.number]).toEqual([[1], '0000004512']);
    expect([other?.pages, other?.fields.number, other?.fields.supplierName, other?.fields.receivedDate]).toEqual([[2, 3], '0000004513', 'Вивател ЕАД', '2026-12-17']);
  });

  test('an expense that has only its own page of a file here (it came from another company): a scan of that page fills it and adds no expense for the rest of the file', () => {
    const first: ScannedDocument = { ...HOTEL_SCAN, pages: [1], number: read('0000004511') };
    const second: ScannedDocument = { ...HOTEL_SCAN, pages: [2], number: read('0000004513') };
    const answer = decideExpense(SCANNING, { type: 'scanResult', documents: [first, second], pageCount: 1, scannedPages: 1, pageNumbers: [2], ownPages: [2], takenPages: [] });
    if (!answer.ok || 'compared' in answer) throw new Error('not a scan that fills the expense');
    expect(answer.expenses.map((expense) => [expense.pages, expense.fields.number])).toEqual([[[2], '0000004513']]);
  });

  test('a file longer than the scan reads: every expense says how much of it was scanned', () => {
    const [long] = scan([HOTEL_SCAN], { pageCount: 23, scannedPages: 20 });
    expect(long?.scanNotes).toEqual([{ field: null, severity: 'warning', text: 'Файлът има 23 страници. Сканирани са първите 20.' }]);
  });

  test('„Сканирай наново“ on an expense that awaits a confirmation: the new scan takes the place of its values, of the ones a person typed too', () => {
    const typed = snapshotOf({ number: '9999999999', description: 'Написано на ръка' }, { fieldSources: { number: { scanned: '0000004512', changed: true } }, dismissed: ['number-digits:number'] });
    expect(decideExpense(typed, { type: 'rescan' })).toEqual({ ok: true, status: 'scanning', compare: false });
    const [again, ...more] = scan([{ ...HOTEL_SCAN, pages: [2] }, HOTEL_SCAN], { snapshot: { ...typed, status: 'scanning' }, ownPages: [1], takenPages: [2], scannedPages: 2 });
    // The document on the pages of the expense is its own; the one on the pages of another expense is left to that one.
    expect(more).toEqual([]);
    expect([again?.pages, again?.fields.number, again?.fields.description]).toEqual([[1], '0000004512', 'Хотел']);
    expect(again?.fieldSources['number']).toEqual({ scanned: '0000004512', box: { page: 1, x: 900, y: 100, width: 200, height: 30 } });
  });

  test('an expense being scanned and a rejected one are not scanned again, and only one being scanned takes a result', () => {
    for (const status of ['scanning', 'rejected'] as const) {
      expect(decideExpense(snapshotOf({}, { status }), { type: 'rescan' })).toEqual({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: 'Наново се сканира само разход, който чака потвърждение или е потвърден.' });
    }
    expect(decideExpense(snapshotOf(), { type: 'scanResult', documents: [HOTEL_SCAN], pageCount: 1, scannedPages: 1, ownPages: null, takenPages: [] })).toMatchObject({ ok: false });
  });

  test('„Сканирай наново“ on a confirmed hotel: none of its values is replaced; only what the new scan read otherwise is a warning with the two values', () => {
    // The hotel was confirmed with 238,20 and the number 0000004512. The new scan reads the number with a 7 at the end,
    // the dinner as 36,00 + 7,20 and so a total of 239,40, and a due date the expense does not have.
    const confirmed = snapshotOf(TO_FUTUREX, { status: 'confirmed', everConfirmed: true, fieldSources: { number: { scanned: '0000004512', changed: true } }, scanNotes: [{ field: 'description', severity: 'warning', text: 'Стара бележка' }] });
    expect(decideExpense(confirmed, { type: 'rescan' })).toEqual({ ok: true, status: 'scanning', compare: true });
    const again: ScannedDocument = {
      ...HOTEL_SCAN,
      number: read('0000004517', 900),
      dueDate: read('2026-12-24'),
      rateLines: [
        { treatment: read('expense_standard_20'), netCents: read(3600), vatCents: read(720) },
        { treatment: read('expense_reduced_9'), netCents: read(18000), vatCents: read(1620) },
      ],
      grossCents: read(23940),
    };
    const answer = decideExpense({ ...confirmed, status: 'scanning', comparing: true }, { type: 'scanResult', documents: [again], pageCount: 1, scannedPages: 1, ownPages: [1], takenPages: [] });
    if (!answer.ok || !('compared' in answer)) throw new Error('not a comparison');
    // The answer carries no values of the expense at all: there is nothing to write over the confirmed ones.
    expect(Object.keys(answer).sort()).toEqual(['compared', 'fieldSources', 'ok', 'others', 'scanNotes']);
    expect(answer.others).toEqual([]);
    expect(answer.scanNotes).toEqual([
      { field: 'number', severity: 'warning', text: 'Новото сканиране прочете „0000004517“, а в разхода е „0000004512“. Избери едната.', options: ['0000004512', '0000004517'], values: ['0000004512', '0000004517'] },
      { field: 'dueDate', severity: 'warning', text: 'Новото сканиране прочете „24.12.2026“, а в разхода полето е празно. Избери стойността или остави полето празно.', options: ['24.12.2026'], values: ['2026-12-24'] },
      { field: 'gross', severity: 'warning', text: 'Новото сканиране прочете „239,40 €“, а в разхода е „238,20 €“. Избери едната.', options: ['238,20 €', '239,40 €'], values: ['23820', '23940'] },
      // The lines are compared by their rate, wherever the scan lists them: the dinner at 20% is the second line of the expense.
      { field: 'line-1-net', severity: 'warning', text: 'Новото сканиране прочете „36,00 €“, а в разхода е „35,00 €“. Избери едната.', options: ['35,00 €', '36,00 €'], values: ['3500', '3600'] },
      { field: 'line-1-vat', severity: 'warning', text: 'Новото сканиране прочете „7,20 €“, а в разхода е „7,00 €“. Избери едната.', options: ['7,00 €', '7,20 €'], values: ['700', '720'] },
    ]);
    // What the scan read now is kept next to the field; that a person had changed it stays said.
    expect(answer.fieldSources['number']).toEqual({ scanned: '0000004517', changed: true, box: { page: 1, x: 900, y: 100, width: 200, height: 30 } });

    // The expense awaits a confirmation with the values it was confirmed with: 238,20 still adds up, so the only things
    // flagged are the five warnings, and taking the new total alone makes the sum wrong, said as an error.
    const waiting: ExpenseSnapshot = { ...confirmed, status: 'awaiting_confirmation', scanNotes: answer.scanNotes, fieldSources: answer.fieldSources };
    expect(brief(waiting).map(([severity, field]) => [severity, field])).toEqual([['warning', 'number'], ['warning', 'dueDate'], ['warning', 'gross'], ['warning', 'line-1-net'], ['warning', 'line-1-vat']]);
    const taken = decideExpense(waiting, { type: 'change', fields: { ...waiting.fields, grossCents: 23940 } });
    expect(taken.ok && taken.scanNotes.map((note) => note.field)).toEqual(['number', 'dueDate', 'line-1-net', 'line-1-vat']);
  });

  test('„Сканирай наново“ after „Поправи“: an expense that was confirmed and awaits again is not overwritten either, only compared', () => {
    const corrected = snapshotOf({ number: '0000004519', ...TO_FUTUREX }, { everConfirmed: true });
    expect(decideExpense(corrected, { type: 'rescan' })).toEqual({ ok: true, status: 'scanning', compare: true });
    const answer = decideExpense({ ...corrected, status: 'scanning', comparing: true }, { type: 'scanResult', documents: [HOTEL_SCAN], pageCount: 1, scannedPages: 1, ownPages: [1], takenPages: [] });
    if (!answer.ok || !('compared' in answer)) throw new Error('not a comparison');
    // The number a person typed after „Поправи“ stays; what the scan read is offered next to it.
    expect(answer.scanNotes).toEqual([
      { field: 'number', severity: 'warning', text: 'Новото сканиране прочете „0000004512“, а в разхода е „0000004519“. Избери едната.', options: ['0000004519', '0000004512'], values: ['0000004519', '0000004512'] },
    ]);
  });

  test('a scan again of a confirmed expense that reads the same flags nothing; one that reads other rates says them as a whole, and one that does not read a field says so', () => {
    const comparing = snapshotOf(TO_FUTUREX, { status: 'scanning', everConfirmed: true, comparing: true });
    const compare = (document: ScannedDocument) => {
      const answer = decideExpense(comparing, { type: 'scanResult', documents: [document], pageCount: 1, scannedPages: 1, ownPages: [1], takenPages: [] });
      if (!answer.ok || !('compared' in answer)) throw new Error('not a comparison');
      return answer.scanNotes;
    };
    expect(compare(HOTEL_SCAN)).toEqual([]);
    expect(compare({ ...HOTEL_SCAN, description: NONE, rateLines: [{ treatment: read('expense_standard_20'), netCents: read(19850), vatCents: read(3970) }] })).toEqual([
      { field: 'description', severity: 'warning', text: 'Новото сканиране не прочете това поле, а в разхода е „Хотел“. Провери го по снимката.' },
      { field: 'lines', severity: 'warning', text: 'Новото сканиране прочете други редове по ставка (20%: основа 198,50 €, ДДС 39,70 €). Редовете на разхода не са сменени: сравни ги със снимката.' },
    ]);
  });

  test('a scan that failed leaves the expense as it was, with the note that says so, once', () => {
    const failed = decideExpense({ ...snapshotOf(), status: 'scanning' }, { type: 'notScanned', why: 'failed' });
    expect(failed).toEqual({ ok: true, scanNotes: [{ field: null, severity: 'warning', text: 'Сканирането не успя. Сканирай наново или попълни на ръка.' }] });
    const twice = decideExpense({ ...snapshotOf(), status: 'scanning', scanNotes: failed.ok ? failed.scanNotes : [] }, { type: 'notScanned', why: 'failed' });
    expect(twice.ok && twice.scanNotes).toHaveLength(1);
    // Without a key for the AI the scan is not on: the same, with its own note.
    expect(decideExpense({ ...snapshotOf(), status: 'scanning' }, { type: 'notScanned', why: 'off' })).toEqual({ ok: true, scanNotes: [SCAN_OFF_NOTE] });
  });
});

describe('what a person does with an expense besides confirming it', () => {
  const OFFICE = { name: 'Офис Маркет Клиент ООД', eik: '131071587', vatNumber: 'BG131071587' };
  const OFFICE_PRINTED = recipientOf(OFFICE);
  const decide = (snapshot: ExpenseSnapshot, action: ExpenseAction) => decideExpense(snapshot, action as never) as unknown;

  test('a rejection takes one of the four reasons; „друго“ asks for its text, and no reason is refused', () => {
    const waiting = snapshotOf();
    expect(decideExpense(waiting, { type: 'reject', reason: 'duplicate', text: 'излишен текст' })).toEqual({ ok: true, status: 'rejected', reason: 'duplicate', text: null });
    expect(decideExpense(waiting, { type: 'reject', reason: 'other', text: '  Платена е от друга фирма ' })).toEqual({ ok: true, status: 'rejected', reason: 'other', text: 'Платена е от друга фирма' });
    expect(decideExpense(waiting, { type: 'reject', reason: null, text: null })).toEqual({ ok: false, code: 'VALIDATION_FAILED', message: 'Избери причина за отхвърлянето.', field: 'reason' });
    for (const text of [null, '   ']) {
      expect(decideExpense(waiting, { type: 'reject', reason: 'other', text })).toEqual({ ok: false, code: 'VALIDATION_FAILED', message: 'Напиши защо отхвърляш разхода.', field: 'text' });
    }
    expect(decideExpense(waiting, { type: 'reject', reason: 'other', text: 'я'.repeat(201) })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', field: 'text' });
  });

  test('only an expense that awaits a confirmation is rejected', () => {
    for (const status of ['scanning', 'confirmed', 'rejected'] as const) {
      expect(decideExpense(snapshotOf({}, { status }), { type: 'reject', reason: 'duplicate', text: null })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
    }
  });

  test('the reason offered first: another recipient, a duplicate, a document that is not an invoice; else none', () => {
    expect(suggestedRejectReason(snapshotOf())).toBeNull();
    expect(suggestedRejectReason(snapshotOf(OFFICE_PRINTED))).toBe('not_ours');
    expect(suggestedRejectReason(snapshotOf({}, { duplicates: [{ id: 'first' }] }))).toBe('duplicate');
    const receipt = { field: null, severity: 'error', text: 'Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.', rejectOnly: true } as const;
    expect(suggestedRejectReason(snapshotOf(OFFICE_PRINTED, { scanNotes: [receipt] }))).toBe('not_invoice');
  });

  test('a rejected expense is returned for a check and a confirmed one is corrected: both await a confirmation; no other is', () => {
    expect(decideExpense(snapshotOf({}, { status: 'rejected' }), { type: 'reopen' })).toEqual({ ok: true, status: 'awaiting_confirmation' });
    // The answer is the status alone: the values of the corrected expense stay as they were confirmed.
    expect(decideExpense(snapshotOf({}, { status: 'confirmed', everConfirmed: true }), { type: 'reopen' })).toEqual({ ok: true, status: 'awaiting_confirmation' });
    for (const status of ['scanning', 'awaiting_confirmation'] as const) {
      expect(decideExpense(snapshotOf({}, { status }), { type: 'reopen' })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_REOPENED' });
    }
  });

  test('an expense that was never confirmed is deleted, waiting or rejected; one that was confirmed is not, also after it is corrected or rejected', () => {
    expect(decideExpense(snapshotOf(), { type: 'delete' })).toEqual({ ok: true, deleted: true });
    expect(decideExpense(snapshotOf({}, { status: 'rejected' }), { type: 'delete' })).toEqual({ ok: true, deleted: true });
    for (const status of ['confirmed', 'awaiting_confirmation', 'rejected', 'scanning'] as const) {
      expect(decideExpense(snapshotOf({}, { status, everConfirmed: true }), { type: 'delete' })).toEqual({ ok: false, code: 'EXPENSE_WAS_CONFIRMED', message: 'Разход, който е бил потвърден, не се изтрива. Поправи го или го отхвърли.' });
    }
    expect(decideExpense(snapshotOf({}, { status: 'scanning' }), { type: 'delete' })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
  });

  test('the recipient is another company the person has an access to: the expense is moved there, and the error says so', () => {
    const others = [{ id: 'other-company', ...OFFICE }, { id: 'third', name: 'Трета ЕООД', eik: '175074752', vatNumber: null }];
    const office = snapshotOf({ supplierName: 'Офис Маркет ООД', ...OFFICE_PRINTED }, { otherCompanies: others });
    expect(moveTargetOf(office)).toEqual({ id: 'other-company', name: 'Офис Маркет Клиент ООД' });
    expect(brief(office)).toEqual([['error', 'recipientEik', 'Получателят в документа е „Офис Маркет Клиент ООД“, ЕИК 131071587, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода или го премести във „Офис Маркет Клиент ООД“.']]);
    expect(decideExpense(office, { type: 'move', companyId: 'other-company' })).toEqual({ ok: true, companyId: 'other-company' });
    // Into a company the document does not name, or one the person has no access to (it is not among his): refused.
    expect(decide(office, { type: 'move', companyId: 'third' })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_MOVED' });
    const noAccess = snapshotOf(OFFICE_PRINTED);
    expect(moveTargetOf(noAccess)).toBeNull();
    expect(decide(noAccess, { type: 'move', companyId: 'other-company' })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_MOVED' });
    // The recipient is this company: there is nowhere to move it.
    expect(moveTargetOf(snapshotOf(recipientOf({ name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: null }), { otherCompanies: others }))).toBeNull();
  });

  test('an expense that was confirmed and then corrected is not moved; nor is one that does not await a confirmation', () => {
    const others = [{ id: 'other-company', ...OFFICE }];
    const corrected = snapshotOf(OFFICE_PRINTED, { otherCompanies: others, everConfirmed: true });
    expect(moveTargetOf(corrected)).toBeNull();
    expect(decide(corrected, { type: 'move', companyId: 'other-company' })).toMatchObject({ ok: false, code: 'EXPENSE_WAS_CONFIRMED' });
    expect(decide(snapshotOf(OFFICE_PRINTED, { status: 'rejected', otherCompanies: others }), { type: 'move', companyId: 'other-company' })).toMatchObject({ ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
  });
});
