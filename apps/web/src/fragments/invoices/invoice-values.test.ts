// The tests of invoice-values.ts: a draft as its form holds it and as a change sends it, the VAT the choice of a line
// shows, the rows of the sums under the lines, a row of the register and what „Редактирай“ does.
import { describe, expect, test } from 'vitest';
import type { VatTreatment } from '../../services/vat-treatments';
import type { SalesDocument } from '../../services/sales-documents';
import {
  balanceTextOf,
  casesMatching,
  changeOf,
  editOf,
  emptyLine,
  formatFxRate,
  groundsOf,
  issuedToast,
  lineWithPrice,
  lineWithProduct,
  lineWithProductPrice,
  lineWithText,
  linesVatOf,
  linesWithBasis,
  linesWithVat,
  needsConvertedPrice,
  productPriceNoteText,
  rateChoicesOf,
  salesKindMark,
  salesStateBadge,
  shortNumber,
  somethingLeft,
  totalsRowsOf,
  treatmentsFor,
  valuesOf,
  vatNoticesAfter,
  vatChoicesOf,
  vatNoticesShown,
  type TotalsRow,
} from './invoice-values';

const TREATMENT = '0193d0a1-0001-7a00-8000-000000000001';
// The draft „Фактура“ makes: its number, today, the payment in 14 days, one empty line.
const DRAFT = {
  id: '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51',
  number: '0000000111',
  counterpartyId: null,
  issueDate: '2026-12-16',
  taxEventDate: '2026-12-16',
  dueDate: '2026-12-30',
  currency: 'EUR',
  paymentMethod: 'bank_transfer',
  orderReference: null,
  bankAccountId: 'account-1',
  freeLegalBasis: null,
  note: null,
  reason: null,
  rateBasis: 'tax_event_date',
  invoiceRate: null,
  lines: [{ productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: TREATMENT, saveAsProduct: true, vatRateBp: 2000, netCents: 0 }],
  version: 1,
} as unknown as SalesDocument;

describe('a draft in its form', () => {
  test('opens with what the api keeps; a price is shown with its cents', () => {
    const priced = { ...DRAFT, lines: [{ ...DRAFT.lines[0], description: 'Консултация', unitPrice: '100' }] } as SalesDocument;
    const values = valuesOf(priced);
    expect(values).toMatchObject({ number: '0000000111', counterpartyId: null, dueDate: '2026-12-30', paymentMethod: 'bank_transfer', orderReference: '' });
    expect(values.lines).toMatchObject([{ description: 'Консултация', quantity: '1', unitPrice: '100.00', saveAsProduct: true }]);
  });

  test('a change sends the whole draft at the version it was read; the number it has is not sent again', () => {
    expect(changeOf(valuesOf(DRAFT), DRAFT, null)).toEqual({
      counterpartyId: null,
      number: null,
      fillGap: false,
      issueDate: '2026-12-16',
      taxEventDate: '2026-12-16',
      dueDate: '2026-12-30',
      currency: 'EUR',
      paymentMethod: 'bank_transfer',
      orderReference: null,
      bankAccountId: 'account-1',
      freeLegalBasis: null,
      note: null,
      reason: null,
      rateBasis: 'tax_event_date',
      lines: [{ productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: TREATMENT, saveAsProduct: true }],
      version: 1,
    });
  });

  test('a note to an invoice in dollars opens with the rate of its invoice, and „за датата на известието“ is sent when chosen', () => {
    const note = { ...DRAFT, kind: 'credit_note', currency: 'USD', rateBasis: 'invoice', invoiceRate: { rate: '1.096800', rateDate: '2026-11-18' } } as SalesDocument;
    expect(valuesOf(note).rateBasis).toBe('invoice');
    expect(changeOf(valuesOf(note), note, null).rateBasis).toBe('invoice');
    expect(changeOf({ ...valuesOf(note), rateBasis: 'tax_event_date' }, note, null).rateBasis).toBe('tax_event_date');
  });

  test('the choice of the rate is offered only for a note to an invoice in another currency, and names the rate of the invoice and its day', () => {
    const note = { ...DRAFT, kind: 'credit_note', currency: 'USD', rateBasis: 'invoice', invoiceRate: { rate: '1.096800', rateDate: '2026-11-18' } } as SalesDocument;
    expect(rateChoicesOf(note)).toEqual([
      { value: 'invoice', label: 'на фактурата (1,0968 от 18.11.2026)' },
      { value: 'tax_event_date', label: 'за датата на известието' },
    ]);
    expect(rateChoicesOf(DRAFT)).toBeNull();
    expect(rateChoicesOf({ ...DRAFT, currency: 'USD' } as SalesDocument)).toBeNull();
  });

  test('the currency chosen is sent: a draft changed to dollars sends USD, and one kept in dollars opens in them', () => {
    expect(changeOf({ ...valuesOf(DRAFT), currency: 'USD' }, DRAFT, null).currency).toBe('USD');
    expect(valuesOf({ ...DRAFT, currency: 'USD' }).currency).toBe('USD');
  });

  test('a rate of the ECB is shown as published, with a comma: „1.096800“ is „1,0968“', () => {
    expect(formatFxRate('1.096800')).toBe('1,0968');
    expect(formatFxRate('0.836850')).toBe('0,83685');
    expect(formatFxRate('173.920000')).toBe('173,92');
    expect(formatFxRate('25.000000')).toBe('25');
    expect(formatFxRate('1439.890000')).toBe('1439,89');
  });

  test('the reason of a note is sent as it is typed, without the spaces around it; an empty one as none', () => {
    const note = { ...DRAFT, kind: 'credit_note', reason: 'Отстъпка' } as SalesDocument;
    expect(valuesOf(note).reason).toBe('Отстъпка');
    expect(valuesOf(DRAFT).reason).toBe('');
    expect(changeOf({ ...valuesOf(note), reason: ' Върната стока ' }, note, null).reason).toBe('Върната стока');
    expect(changeOf({ ...valuesOf(note), reason: '  ' }, note, null).reason).toBeNull();
  });

  test('another number is sent as it is written, unless the api has just refused that very number', () => {
    const values = { ...valuesOf(DRAFT), number: '0000004311' };
    expect(changeOf(values, DRAFT, null).number).toBe('0000004311');
    expect(changeOf(values, DRAFT, '0000004311').number).toBeNull();
  });

  test('a number that fills a gap is sent as confirmed only after the person takes that very number', () => {
    const values = { ...valuesOf(DRAFT), number: '0000000108' };
    expect(changeOf(values, DRAFT, null)).toMatchObject({ number: '0000000108', fillGap: false });
    expect(changeOf(values, DRAFT, null, '0000000108')).toMatchObject({ number: '0000000108', fillGap: true });
    expect(changeOf(values, DRAFT, null, '0000000107')).toMatchObject({ number: '0000000108', fillGap: false });
  });

  test('an empty quantity is sent as 0 and an empty price as none, so „Остава“ names them; an emptied date stays the saved one', () => {
    const start = valuesOf(DRAFT);
    const values = { ...start, issueDate: null, dueDate: null, orderReference: ' PO-4471 ', lines: start.lines.map((line) => ({ ...line, quantity: null })) };
    const change = changeOf(values, DRAFT, null);
    expect(change.lines[0]).toMatchObject({ quantity: '0', unitPrice: null });
    expect(change).toMatchObject({ issueDate: '2026-12-16', dueDate: null, orderReference: 'PO-4471' });
  });

  test('a number goes as it is typed, without the spaces around it: „123“ is not made ten digits, the api refuses it', () => {
    expect(changeOf({ ...valuesOf(DRAFT), number: ' 123 ' }, DRAFT, null).number).toBe('123');
  });

  test('the toast of „Издай“ names the kind of the document, in its gender', () => {
    expect(issuedToast({ kind: 'invoice', number: '0000000112' })).toBe('Фактура 0000000112 е издадена');
    expect(issuedToast({ kind: 'credit_note', number: '0000000113' })).toBe('Кредитно известие 0000000113 е издадено');
    expect(issuedToast({ kind: 'debit_note', number: '0000000114' })).toBe('Дебитно известие 0000000114 е издадено');
    expect(issuedToast({ kind: 'proforma', number: '0000000022' })).toBe('Проформа 0000000022 е издадена');
  });
});

describe('a product in a line', () => {
  const line = emptyLine(TREATMENT);
  const hosting = { id: 'product-1', name: 'Хостинг', unitCode: 'MON', defaultUnitPrice: '40', priceCurrency: 'EUR' } as const;

  test('a chosen product fills the name, the unit and its price, over a price typed', () => {
    expect(lineWithProduct({ ...line, unitPrice: '12.50' }, hosting, 'EUR')).toMatchObject({ productId: 'product-1', description: 'Хостинг', unitCode: 'MON', unitPrice: '40.00' });
    expect(lineWithProduct(line, hosting, 'EUR').productPriceNote).toBeUndefined();
    expect(needsConvertedPrice(hosting, 'EUR')).toBe(false);
  });

  test('a product without a price leaves the price of the line', () => {
    expect(lineWithProduct({ ...line, unitPrice: '12.50' }, { ...hosting, defaultUnitPrice: null }, 'EUR').unitPrice).toBe('12.50');
    expect(needsConvertedPrice({ ...hosting, defaultUnitPrice: null }, 'USD')).toBe(false);
  });

  test('a price in another currency is turned by the rates the api gives, says how, and stays the person\'s to change', () => {
    const pounds = { ...hosting, defaultUnitPrice: '50', priceCurrency: 'GBP' } as const;
    expect(needsConvertedPrice(pounds, 'EUR')).toBe(true);
    const chosen = lineWithProduct({ ...line, unitPrice: '12.50' }, pounds, 'EUR');
    expect(chosen).toMatchObject({ productId: 'product-1', unitCode: 'MON', unitPrice: '12.50' });
    const asked = { currency: 'EUR', date: '2026-12-18' };
    const answer = { unitPrice: '59.16', currency: 'EUR', rates: [{ currency: 'GBP', rate: '0.845200', rateDate: '2026-12-18' }], missingRate: null };
    const turned = lineWithProductPrice(chosen, pounds, answer, asked);
    expect(turned.unitPrice).toBe('59.16');
    expect(productPriceNoteText(turned.productPriceNote, 'EUR')).toBe('Превърнато от 50,00\u00a0GBP по курса на ЕЦБ от 18.12.2026: 1 € = 0,8452 GBP. Можеш да смениш цената.');
    expect(lineWithPrice(turned, '60.00')).toMatchObject({ unitPrice: '60.00', productPriceNote: undefined });
    expect(lineWithText(turned, 'Друго').productPriceNote).toBeUndefined();
    expect(productPriceNoteText(turned.productPriceNote, 'USD')).toBeNull();
  });

  test('GBP into USD names both rates of the euro', () => {
    const pounds = { ...hosting, defaultUnitPrice: '100', priceCurrency: 'GBP' } as const;
    const rates = [
      { currency: 'GBP', rate: '0.845200', rateDate: '2026-12-17' },
      { currency: 'USD', rate: '1.096800', rateDate: '2026-12-18' },
    ];
    const turned = lineWithProductPrice(lineWithProduct(line, pounds, 'USD'), pounds, { unitPrice: '129.77', currency: 'USD', rates, missingRate: null }, { currency: 'USD', date: '2026-12-18' });
    expect(turned.unitPrice).toBe('129.77');
    expect(productPriceNoteText(turned.productPriceNote, 'USD')).toBe('Превърнато от 100,00\u00a0GBP по курса на ЕЦБ от 18.12.2026: 1 € = 0,8452 GBP = 1,0968 USD. Можеш да смениш цената.');
  });

  test('without a published rate the price stays and the line says why; a failed ask too', () => {
    const pounds = { ...hosting, defaultUnitPrice: '50', priceCurrency: 'GBP' } as const;
    const chosen = lineWithProduct({ ...line, unitPrice: '12.50' }, pounds, 'EUR');
    const asked = { currency: 'EUR', date: '2026-12-19' };
    const noRate = lineWithProductPrice(chosen, pounds, { unitPrice: null, currency: 'EUR', rates: [], missingRate: 'GBP' }, asked);
    expect(noRate.unitPrice).toBe('12.50');
    expect(productPriceNoteText(noRate.productPriceNote, 'EUR')).toBe('Цената на продукта е 50,00\u00a0GBP, но ЕЦБ още няма курс на GBP за 19.12.2026: напиши цената или избери продукта отново, когато курсът излезе.');
    const failed = lineWithProductPrice(chosen, pounds, null, asked);
    expect(failed.unitPrice).toBe('12.50');
    expect(productPriceNoteText(failed.productPriceNote, 'EUR')).toContain('превръщането в EUR не стана');
  });

  test('an answer for a product the line no longer has is left aside', () => {
    const pounds = { ...hosting, defaultUnitPrice: '50', priceCurrency: 'GBP' } as const;
    const other = lineWithText(lineWithProduct(line, pounds, 'EUR'), 'Друго');
    expect(lineWithProductPrice(other, pounds, { unitPrice: '59.16', currency: 'EUR', rates: [], missingRate: null }, { currency: 'EUR', date: '2026-12-18' })).toBe(other);
  });

  test('a text typed over it is a line by hand again, kept as a product at „Издай“ unless the box is cleared', () => {
    const typed = lineWithText({ ...lineWithProduct(line, hosting, 'EUR'), saveAsProduct: false }, 'Хостинг и поддръжка');
    expect(typed).toMatchObject({ productId: null, description: 'Хостинг и поддръжка', saveAsProduct: true });
    expect(lineWithText({ ...line, saveAsProduct: false }, 'Настройка')).toMatchObject({ productId: null, saveAsProduct: false });
  });
});

describe('the VAT of the lines by the client', () => {
  // The treatments as the api gives them to a company registered for VAT (the table of the spec „Фактура за продажба“):
  // for which kinds of counterparty each is (`counterpartyTypes`) and whose new line starts with it (`startsFor`).
  const ALL = ['bg_company', 'eu_company', 'non_eu_company', 'person'] as const;
  function treatment(
    code: string,
    title: string,
    counterpartyTypes: VatTreatment['counterpartyTypes'],
    startsFor: VatTreatment['startsFor'] = [],
    vat: Partial<Pick<VatTreatment, 'vatRateBp' | 'legalBasis' | 'basisKind' | 'freeBasis'>> = {},
  ): VatTreatment {
    return {
      id: code,
      code,
      title,
      vatRateBp: null,
      legalBasis: null,
      basisKind: null,
      freeBasis: false,
      requiresVatNumber: false,
      viesKind: null,
      vatCategory: null,
      exemptionReasonCode: null,
      counterpartyTypes,
      startsFor,
      ...vat,
    };
  }

  const TREATMENTS: readonly VatTreatment[] = [
    treatment('sale_standard_20', '20%', [...ALL], ['bg_company', 'person'], { vatRateBp: 2000 }),
    treatment('sale_reduced_9', '9%', [...ALL], [], { vatRateBp: 900 }),
    treatment('sale_icd_goods', '0%: вътреобщностна доставка на стоки', ['eu_company'], [], { vatRateBp: 0, legalBasis: 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС', basisKind: 'zero' }),
    treatment('sale_export_goods', '0%: износ на стоки извън ЕС', ['non_eu_company'], [], { vatRateBp: 0, legalBasis: 'чл. 28 ЗДДС', basisKind: 'zero' }),
    treatment('sale_eu_services', 'Без ДДС: услуга за фирма от ЕС', ['eu_company'], ['eu_company'], { legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', basisKind: 'abroad' }),
    treatment('sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС', ['non_eu_company'], ['non_eu_company'], { legalBasis: 'чл. 21, ал. 2 ЗДДС', basisKind: 'abroad' }),
  ];
  const titles = (treatments: readonly VatTreatment[]): string[] => treatments.map((t) => t.title);

  test('The choice of the VAT shows only the treatments for the kind of the counterparty', () => {
    expect(titles(treatmentsFor(TREATMENTS, 'bg_company'))).toEqual(['20%', '9%']);
    expect(titles(treatmentsFor(TREATMENTS, 'eu_company'))).toEqual(['20%', '9%', '0%: вътреобщностна доставка на стоки', 'Без ДДС: услуга за фирма от ЕС']);
    expect(titles(treatmentsFor(TREATMENTS, 'non_eu_company'))).toEqual(['20%', '9%', '0%: износ на стоки извън ЕС', 'Без ДДС: услуга за клиент извън ЕС']);
    expect(titles(treatmentsFor(TREATMENTS, 'person'))).toEqual(['20%', '9%']);
  });

  test('Before a counterparty is chosen the choice is the one of a company of Bulgaria', () => {
    expect(treatmentsFor(TREATMENTS, null)).toEqual(treatmentsFor(TREATMENTS, 'bg_company'));
  });

});

describe('the VAT of the document under „Данъчна основа“', () => {
  const ALL = ['bg_company', 'eu_company', 'non_eu_company', 'person'] as const;
  const base: Pick<VatTreatment, 'requiresVatNumber' | 'viesKind' | 'vatCategory' | 'exemptionReasonCode' | 'counterpartyTypes' | 'startsFor' | 'freeBasis'> = {
    requiresVatNumber: false,
    viesKind: null,
    vatCategory: null,
    exemptionReasonCode: null,
    counterpartyTypes: [...ALL],
    startsFor: [],
    freeBasis: false,
  };
  const RATE_20: VatTreatment = { ...base, id: 's20', code: 'sale_standard_20', title: '20%', vatRateBp: 2000, legalBasis: null, basisKind: null };
  const RATE_9: VatTreatment = { ...base, id: 's9', code: 'sale_reduced_9', title: '9%', vatRateBp: 900, legalBasis: null, basisKind: null };
  const HEALTH: VatTreatment = { ...base, id: 'health', code: 'sale_exempt_health', title: 'Освободена: здравни услуги', vatRateBp: null, legalBasis: 'чл. 39 ЗДДС', basisKind: 'exempt' };
  const OTHER: VatTreatment = { ...base, id: 'other', code: 'sale_other_exempt', title: 'Освободена: друго основание', vatRateBp: null, legalBasis: null, basisKind: 'exempt', freeBasis: true };
  const NOT_REGISTERED: VatTreatment = { ...base, id: 'nr', code: 'sale_not_registered', title: 'Без ДДС: фирмата не е регистрирана по ДДС', vatRateBp: null, legalBasis: 'чл. 113, ал. 9 ЗДДС', basisKind: null };
  const OFFERED = [RATE_9, RATE_20, HEALTH, OTHER];
  const line = (key: string, vatTreatmentId: string) => ({ ...emptyLine(vatTreatmentId), key });

  test('a registered company charges 20 % or 9 %, has the cases of the law and the free bases; one not registered has no rate', () => {
    const choices = vatChoicesOf(OFFERED);
    expect([choices.registered, choices.rates.map((one) => one.id), choices.cases.map((one) => one.id), choices.free.map((one) => one.id)]).toEqual([true, ['s20', 's9'], ['health'], ['other']]);
    expect(vatChoicesOf([NOT_REGISTERED]).registered).toBe(false);
  });

  test('the ticks are read from the lines: VAT is charged when a line has a rate, per line when the lines differ', () => {
    expect(linesVatOf([line('a', 's20'), line('b', 's20')], OFFERED)).toEqual({ charge: true, perLine: false, rateId: 's20', basisId: null });
    expect(linesVatOf([line('a', 's20'), line('b', 'health')], OFFERED)).toEqual({ charge: true, perLine: true, rateId: 's20', basisId: 'health' });
    expect(linesVatOf([line('a', 'health')], OFFERED)).toEqual({ charge: false, perLine: false, rateId: null, basisId: 'health' });
  });

  test('one basis for every line without VAT and for the lines marked 0 % before it; the lines with a rate keep it', () => {
    const lines = [line('a', 's20'), line('b', 'health'), line('c', 's9')];
    expect(linesWithBasis(lines, OFFERED, 'other', new Set(['c'])).map((one) => one.vatTreatmentId)).toEqual(['s20', 'other', 'other']);
    expect(linesWithVat(lines, 's9').map((one) => one.vatTreatmentId)).toEqual(['s9', 's9', 's9']);
  });

  test('the search finds a case by its title, its article or the name of its kind', () => {
    expect(casesMatching([HEALTH], 'здрав')).toEqual([HEALTH]);
    expect(casesMatching([HEALTH], 'чл. 39')).toEqual([HEALTH]);
    expect(casesMatching([HEALTH], 'освободени доставки')).toEqual([HEALTH]);
    expect(casesMatching([HEALTH], 'наем')).toEqual([]);
  });

  test('the free basis and the account go with the change; an empty basis goes as none', () => {
    const values = { ...valuesOf(DRAFT), freeLegalBasis: '  чл. 41, т. 2 ЗДДС ', bankAccountId: 'account-2' };
    expect(changeOf(values, DRAFT, null)).toMatchObject({ freeLegalBasis: 'чл. 41, т. 2 ЗДДС', bankAccountId: 'account-2' });
    expect(changeOf({ ...values, freeLegalBasis: ' ' }, DRAFT, null).freeLegalBasis).toBeNull();
  });
});

describe('the VAT of a written line the api moved after a new counterparty', () => {
  const RENT = '0193d0a1-0001-7a00-8000-000000000002';
  // The flat let to Иван Георгиев on the second line, sent with „Алфа Софт“ as the new counterparty: the api answers
  // that the line is at 20% now.
  const sent = { ...valuesOf(DRAFT), lines: [{ ...emptyLine(TREATMENT), key: 'a', description: 'Консултация' }, { ...emptyLine(RENT), key: 'b', description: 'Наем на жилище' }] };
  const answer = { vatChanges: [{ line: 1, from: { vatTreatmentId: RENT, title: 'Освободена: наем на жилище на физическо лице' }, to: { vatTreatmentId: TREATMENT, title: '20%' } }] };
  const after = sent.lines.map((line) => ({ ...line, vatTreatmentId: TREATMENT }));

  test('is said by the place of the line, from what to what and why', () => {
    expect(vatNoticesShown(vatNoticesAfter([], sent, answer), after)).toEqual([
      {
        key: 'b',
        text: 'ДДС на ред 2 е сменено от „Освободена: наем на жилище на физическо лице“ на „20%“, защото предишното не е за този контрагент.',
        mark: 'Сменено от „Освободена: наем на жилище на физическо лице“',
      },
    ]);
  });

  test('an answer that moved nothing says nothing, and takes nothing of what was said before away', () => {
    expect(vatNoticesAfter([], sent, { vatChanges: [] })).toEqual([]);
    const said = vatNoticesAfter([], sent, answer);
    expect(vatNoticesAfter(said, { ...sent, lines: after }, { vatChanges: [] })).toBe(said);
  });

  test('follows its line: after the line above it is removed it is line 1; after its own line is removed it is over', () => {
    const said = vatNoticesAfter([], sent, answer);
    expect(vatNoticesShown(said, after.slice(1)).map((notice) => notice.text)).toEqual([
      'ДДС на ред 1 е сменено от „Освободена: наем на жилище на физическо лице“ на „20%“, защото предишното не е за този контрагент.',
    ]);
    expect(vatNoticesShown(said, after.slice(0, 1))).toEqual([]);
  });

  test('is over when the person chooses another VAT for the line', () => {
    const said = vatNoticesAfter([], sent, answer);
    expect(vatNoticesShown(said, after.map((line) => (line.key === 'b' ? { ...line, vatTreatmentId: '0193d0a1-0001-7a00-8000-000000000003' } : line)))).toEqual([]);
  });

  test('moved again by another counterparty before it was seen, it is said once: from what the person typed to what it is now', () => {
    const said = vatNoticesAfter([], sent, answer);
    const EU = '0193d0a1-0001-7a00-8000-000000000004';
    const again = vatNoticesAfter(said, { ...sent, lines: after }, { vatChanges: [{ line: 1, from: { vatTreatmentId: TREATMENT, title: '20%' }, to: { vatTreatmentId: EU, title: 'Услуга за фирма от ЕС' } }] });
    expect(vatNoticesShown(again, after.map((line) => (line.key === 'b' ? { ...line, vatTreatmentId: EU } : line))).map((notice) => notice.text)).toEqual([
      'ДДС на ред 2 е сменено от „Освободена: наем на жилище на физическо лице“ на „Услуга за фирма от ЕС“, защото предишното не е за този контрагент.',
    ]);
  });
});

describe('the rows under the lines: the base of each treatment, the VAT of each rate, the whole VAT and the grounds', () => {
  // The titles and grounds are those of the reference table vat_treatments (packages/db/reference/vat_treatments.json).
  const row = (id: string, title: string, vatRateBp: number | null, legalBasis: string | null, netCents: number, vatCents: number) => ({
    vatTreatmentId: id,
    title,
    vatRateBp,
    legalBasis,
    netCents,
    vatCents,
  });
  const labels = (rows: readonly TotalsRow[]): [string, number][] => rows.map((r) => [r.label, r.cents]);

  test('Three lines of 3 × 0,33 € at 20%: „Основа 20%“ 2,97 €, „ДДС 20%“ 0,59 €, „Общо ДДС“ 0,59 €', () => {
    const sums = { vatCents: 59, vatBreakdown: [row('a', '20%', 2000, null, 297, 59)] };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['Основа 20%', 297],
      ['ДДС 20%', 59],
      ['Общо ДДС', 59],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual([]);
  });

  test('A document with two treatments shows the base of each; the one without VAT is named by its treatment and has no row of VAT', () => {
    const sums = {
      vatCents: 2000,
      vatBreakdown: [
        row('a', 'Без ДДС: услуга за фирма от ЕС', null, 'чл. 21, ал. 2 ЗДДС, обратно начисляване', 100_000, 0),
        row('b', '20%', 2000, null, 10_000, 2000),
      ],
    };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['Без ДДС: услуга за фирма от ЕС', 100_000],
      ['Основа 20%', 10_000],
      ['ДДС 20%', 2000],
      ['Общо ДДС', 2000],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual(['чл. 21, ал. 2 ЗДДС, обратно начисляване']);
  });

  test('A supply at 0% has its base under its title and no row of VAT; a ground two treatments share is said once', () => {
    const sums = {
      vatCents: 0,
      vatBreakdown: [
        row('a', '0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС', 5000, 0),
        row('b', 'Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС', 7000, 0),
        row('c', 'Друго без ДДС', null, 'чл. 21, ал. 2 ЗДДС', 100, 0),
      ],
    };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['0%: износ на стоки извън ЕС', 5000],
      ['Без ДДС: услуга за клиент извън ЕС', 7000],
      ['Друго без ДДС', 100],
      ['Общо ДДС', 0],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual(['чл. 28 ЗДДС', 'чл. 21, ал. 2 ЗДДС']);
  });
});

// A line typed with no product becomes a product of „Продукти и услуги“ when the invoice is issued. A
// product is goods or a service (the contract of products); the task leaves which one to the line, so: its VAT says it
// when it names it (the export of goods, a service abroad), else a unit of time is a service and any other unit goods.
describe('A row of the register', () => {
  test('the number stands without its leading zeros', () => {
    expect(shortNumber('0000000108')).toBe('108');
    expect(shortNumber('1000000000')).toBe('1000000000');
  });

  test('a document that is not an invoice carries the mark of its kind', () => {
    expect(salesKindMark('invoice')).toBeNull();
    expect(salesKindMark('credit_note')).toBe('КИ');
    expect(salesKindMark('debit_note')).toBe('ДИ');
    expect(salesKindMark('proforma')).toBe('ПФ');
  });

  test('„Просрочена“ is red, „Неплатена“ yellow, „Платена“ green', () => {
    expect(salesStateBadge('overdue')).toEqual({ tone: 'error', label: 'Просрочена' });
    expect(salesStateBadge('unpaid')).toEqual({ tone: 'warning', label: 'Неплатена' });
    expect(salesStateBadge('paid')).toEqual({ tone: 'success', label: 'Платена' });
  });
});

// „Редактирай“ in the panel of a document: an issued one is never changed (ЗДДС чл. 116).
describe('„Редактирай“', () => {
  const of = (document: object) => editOf({ ...DRAFT, related: [], replaceable: false, ...document } as SalesDocument);
  const note = (state: string) => ({ id: 'note-1', kind: 'credit_note', number: '0000000112', issueDate: '2026-12-16', state, relation: 'corrects' });

  test('a draft opens in its form', () => {
    expect(of({ status: 'draft' })).toBe('form');
  });

  test('an issued document is made void and a new one is made in its place', () => {
    expect(of({ status: 'issued' })).toBe('voidAndReplace');
  });

  test('an invoice with an issued note is not made void, so it has no „Редактирай“; a draft of a note and a void note do not stop it', () => {
    expect(of({ status: 'issued', related: [note('unpaid')] })).toBeNull();
    expect(of({ status: 'issued', related: [note('paid')] })).toBeNull();
    expect(of({ status: 'issued', related: [note('draft'), note('voided')] })).toBe('voidAndReplace');
  });

  test('a void document gets a new one in its place, while the api offers that', () => {
    expect(of({ status: 'void', replaceable: true })).toBe('replace');
    expect(of({ status: 'void', replaceable: false })).toBeNull();
  });
});

describe('what was credited of an invoice and invoiced of a proforma (ЗДДС чл. 115, чл. 25, ал. 7)', () => {
  test('an invoice with credit notes says how much they took and how much is left, with the VAT', () => {
    expect(balanceTextOf({ kind: 'invoice', currency: 'EUR', balance: { doneCents: 12_000, remainingCents: 108_000 } })).toBe('Кредитирано 120,00\u00a0€, остават 1\u00a0080,00\u00a0€');
  });

  test('a proforma with invoices says how much they carry and how much is left', () => {
    expect(balanceTextOf({ kind: 'proforma', currency: 'EUR', balance: { doneCents: 60_000, remainingCents: 0 } })).toBe('Фактурирано 600,00\u00a0€, остават 0,00\u00a0€');
  });

  test('nothing is said while nothing was done of it, nor of another document', () => {
    expect(balanceTextOf({ kind: 'invoice', currency: 'EUR', balance: { doneCents: 0, remainingCents: 120_000 } })).toBeNull();
    expect(balanceTextOf({ kind: 'credit_note', currency: 'EUR', balance: null })).toBeNull();
  });

  test('„КИ“ and „Фактура по нея“ are offered while something is left', () => {
    expect(somethingLeft({ balance: { doneCents: 1, remainingCents: 1 } })).toBe(true);
    expect(somethingLeft({ balance: { doneCents: 120_000, remainingCents: 0 } })).toBe(false);
    expect(somethingLeft({ balance: null })).toBe(true);
  });
});
