// The one rule of an expense: a snapshot and an action go in, a refusal or the changes come out. The world is the one
// of the prototype: „Фючър Екс ЕООД“ and its documents. Every sum here is worked out by hand.
import { describe, expect, test } from 'vitest';
import { type ExpenseFields, type ExpenseSnapshot, SCAN_OFF_NOTE, confirmedEurCents, decideExpense, expenseEuro, expenseTableRows, problemCounts, supplierLine, viesQuestion } from './index.ts';

const T20 = { id: 't-20', code: 'expense_standard_20', title: '20%', rateBp: 2000, requiresProtocol117: false };
const T9 = { id: 't-9', code: 'expense_reduced_9', title: '9%', rateBp: 900, requiresProtocol117: false };
const T0 = { id: 't-0', code: 'expense_zero_0', title: '0%', rateBp: 0, requiresProtocol117: false };
const REVERSE = { id: 't-rc', code: 'expense_reverse_charge', title: 'Обратно начисляване', rateBp: null, requiresProtocol117: true };
const NO_VAT = { id: 't-none', code: 'expense_no_vat', title: 'Без ДДС', rateBp: null, requiresProtocol117: false };

// „Хотел Рила“: the night at 9% (180,00 + 16,20) and the dinner at 20% (35,00 + 7,00) are 238,20.
const HOTEL: ExpenseFields = {
  kind: 'invoice',
  supplierName: 'Хотел Рила АД',
  supplierEik: '175074752',
  supplierVatNumber: 'BG175074752',
  supplierCountry: 'BG',
  supplierIban: null,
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

function snapshotOf(fields: Partial<ExpenseFields> = {}, rest: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot {
  return {
    status: 'awaiting_confirmation',
    fields: { ...HOTEL, ...fields },
    scanNotes: [],
    fieldSources: {},
    dismissed: [],
    treatments: [T20, T9, T0, REVERSE, NO_VAT],
    company: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' },
    recipient: null,
    supplierCheck: null,
    counterparty: null,
    duplicates: [],
    rate: null,
    today: '2026-12-17',
    ...rest,
  };
}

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
      taxEventDate: null, dueDate: null, description: null, lines: [], grossCents: null,
    }, { scanNotes: [SCAN_OFF_NOTE] });
    expect(brief(empty)).toEqual([
      ['error', 'supplierName', 'Липсва доставчикът'],
      ['error', 'number', 'Липсва номерът на документа'],
      ['error', 'issueDate', 'Липсва датата на издаване'],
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

  test('while the scan runs nothing is flagged', () => {
    expect(problemsOf(snapshotOf({ number: null }, { status: 'scanning' }))).toEqual([]);
  });
});

describe('what only a rejection fixes', () => {
  test('the recipient printed in the document is another company: an error with its name and ЕИК, fixed only by a rejection', () => {
    const office = snapshotOf({ supplierName: 'Офис Маркет ООД' }, { recipient: { name: 'Дими Консулт ООД', eik: '131071587', vatNumber: null } });
    expect(problemsOf(office)).toEqual([
      { id: 'recipient:', field: null, severity: 'error', text: 'Получателят в документа е „Дими Консулт ООД“, ЕИК 131071587, а не тази фирма. Разходът може само да се отхвърли.', fields: [], rejectOnly: true },
    ]);
    // The own company, printed with its ЕИК or only with its VAT number, is not flagged.
    expect(problemsOf(snapshotOf({}, { recipient: { name: 'ФЮЧЪР ЕКС', eik: '206450255', vatNumber: null } }))).toEqual([]);
    expect(problemsOf(snapshotOf({}, { recipient: { name: null, eik: null, vatNumber: 'BG 206450255' } }))).toEqual([]);
  });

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

  test('the name differs from the counterparty with the same ЕИК: a warning; the case and the quotes do not count', () => {
    expect(brief(snapshotOf({}, { counterparty: { id: 'c-1', name: 'Рила Хотелс АД' } }))).toEqual([
      ['warning', 'supplierName', 'Контрагентът с този номер е записан като „Рила Хотелс АД“. Провери името по снимката.'],
    ]);
    expect(problemsOf(snapshotOf({}, { counterparty: { id: 'c-1', name: '"ХОТЕЛ РИЛА" АД' } }))).toEqual([]);
  });

  test('the line under the group: found and new, found and already a counterparty, outside the EU, VIES silent', () => {
    const asked = { eik: '175074752', vatNumber: 'BG175074752', country: 'BG' };
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'found', ...asked, name: 'ХОТЕЛ РИЛА АД' } }))).toEqual({
      tone: 'ok', text: 'Намерен във VIES: ХОТЕЛ РИЛА АД. Ще се добави като контрагент при потвърждението.',
    });
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'found', ...asked, name: null }, counterparty: { id: 'c-1', name: 'Хотел Рила АД' } }))).toEqual({
      tone: 'ok', text: 'Намерен във VIES. Вече е контрагент: „Хотел Рила АД“.',
    });
    expect(supplierLine(snapshotOf(CLOUDBASE, { supplierCheck: { status: 'skipped', eik: null, vatNumber: null, country: 'US' } }))).toEqual({
      tone: 'muted', text: 'Доставчик извън ЕС: няма проверка във VIES. Ще се добави като контрагент при потвърждението.',
    });
    expect(supplierLine(snapshotOf({}, { supplierCheck: { status: 'unavailable', ...asked } }))?.tone).toBe('warning');
    // Not checked yet for the numbers of the form: nothing to say.
    expect(supplierLine(snapshotOf({ supplierEik: '131071587' }, { supplierCheck: { status: 'found', ...asked } }))).toBeNull();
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
      netEurCents: 22136, vatEurCents: 0, grossEurCents: 22136, lines: [{ treatmentId: 't-rc', netEurCents: 22136, vatEurCents: 0 }], rate: '1.084200', rateDate: '2026-12-10',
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
    expect(expenseEuro(snapshotOf())).toMatchObject({ netEurCents: 21500, vatEurCents: 2320, grossEurCents: 23820, rate: null, rateDate: null });
  });
});

describe('the confirmation', () => {
  const confirm = (snapshot: ExpenseSnapshot) => decideExpense(snapshot, { type: 'confirm' });

  test('the hotel is confirmed: the sides as printed, the sums in euro by rate, and a new counterparty', () => {
    const company = { name: 'ФЮЧЪР ЕКС ЕООД', eik: '206450255', vatNumber: 'BG206450255' };
    expect(confirm(snapshotOf({ supplierIban: 'BG80BNBG96611020345678' }, { recipient: company }))).toEqual({
      ok: true,
      supplier: { name: 'Хотел Рила АД', eik: '175074752', vatNumber: 'BG175074752', country: 'BG', iban: 'BG80BNBG96611020345678' },
      // The recipient as the document prints it, not as the company is kept.
      recipient: company,
      euro: {
        netEurCents: 21500, vatEurCents: 2320, grossEurCents: 23820, rate: null, rateDate: null,
        lines: [{ treatmentId: 't-9', netEurCents: 18000, vatEurCents: 1620 }, { treatmentId: 't-20', netEurCents: 3500, vatEurCents: 700 }],
      },
      counterpartyId: null,
    });
  });

  test('a supplier that is a counterparty already is linked to it, and none is made; nothing read of the recipient: the own company', () => {
    const answer = confirm(snapshotOf({}, { counterparty: { id: 'c-1', name: 'Хотел Рила АД' } }));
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
      { id: 'hotel', kind: 'invoice', issueDate: '2026-12-10', grossCents: 23820 },
      { id: 'credit', kind: 'credit_note', issueDate: '2026-12-03', grossCents: 5000 },
      { id: 'credit-printed-with-minus', kind: 'credit_note', issueDate: '2026-12-02', grossCents: -1200 },
      { id: 'debit', kind: 'debit_note', issueDate: '2026-11-28', grossCents: 1200 },
    ]);
    expect(rows.map((row) => [row.document.id, row.month, row.grossCents])).toEqual([
      ['hotel', '2026-12', 23820],
      ['credit', '2026-12', -5000],
      ['credit-printed-with-minus', '2026-12', -1200],
      ['debit', '2026-11', 1200],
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
