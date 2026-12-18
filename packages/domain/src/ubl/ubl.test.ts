// The UBL file of an issued sales document (UBL 2.1 by EN 16931): each file is read back with fast-xml-parser, as the
// one who receives it reads it. The documents are the ones of „Фючър Екс“ of the prototype's world; the sums are
// written by hand.
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, test } from 'vitest';
import { type UblDocument, type UblVat, ublOf } from './index.ts';

const STANDARD: UblVat = { category: 'S', rateBp: 2000, legalBasis: null, exemptionReasonCode: null };
const REVERSE_CHARGE: UblVat = { category: 'AE', rateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', exemptionReasonCode: 'VATEX-EU-AE' };
const INTRA_COMMUNITY: UblVat = { category: 'K', rateBp: 0, legalBasis: 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС', exemptionReasonCode: 'VATEX-EU-IC' };
const OUTSIDE_EU: UblVat = { category: 'O', rateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', exemptionReasonCode: 'VATEX-EU-O' };
const NOT_REGISTERED: UblVat = { category: 'O', rateBp: null, legalBasis: 'чл. 113, ал. 9 ЗДДС', exemptionReasonCode: null };
const HOUSING_RENT: UblVat = { category: 'E', rateBp: null, legalBasis: 'чл. 45, ал. 4 ЗДДС', exemptionReasonCode: null };
const OLD_BUILDING: UblVat = { category: 'E', rateBp: null, legalBasis: 'чл. 45, ал. 1 и 3 ЗДДС', exemptionReasonCode: null };

const FUTURE_X = {
  name: 'Фючър Екс ЕООД',
  eik: '206450255',
  vatNumber: 'BG206450255',
  street: 'бул. Витоша',
  streetNumber: '15',
  postalCode: '1000',
  city: 'София',
  country: 'BG',
};
const ALFA_SOFT = { name: 'Алфа Софт ООД', eik: '175074752', vatNumber: 'BG175074752', street: 'ул. Шипка', streetNumber: '7', postalCode: '4000', city: 'Пловдив', country: 'BG' };
const NORDWIND = { name: 'Nordwind Logistik GmbH', eik: null, vatNumber: 'DE811907980', street: 'Hafenstraße', streetNumber: '12', postalCode: '20457', city: 'Hamburg', country: 'DE' };
const ACME = { name: 'Acme Corp.', eik: null, vatNumber: null, street: 'Market Street', streetNumber: '500', postalCode: '94105', city: 'San Francisco', country: 'US' };

// Three lines of 3 × 0,33 € at 20 %: the base is 2,97 € and the VAT 0,59 €, once for the rate (ADR-0006).
const INVOICE: UblDocument = {
  kind: 'invoice',
  status: 'issued',
  number: '0000000107',
  issueDate: '2026-12-02',
  taxEventDate: '2026-12-01',
  dueDate: '2026-12-16',
  currency: 'EUR',
  note: null,
  reason: null,
  orderReference: 'PO-4471',
  corrects: null,
  seller: FUTURE_X,
  buyer: ALFA_SOFT,
  paymentMethod: 'bank_transfer',
  iban: 'BG80BNBG96611020345678',
  lines: [1, 2, 3].map((n) => ({ description: `Поддръжка, част ${n}`, unitCode: 'HUR', quantity: '3', unitPrice: '0.33', netCents: 99, vat: STANDARD })),
  vatTotals: [{ vat: STANDARD, netCents: 297, vatCents: 59 }],
  netCents: 297,
  vatCents: 59,
  grossCents: 356,
  vatEurCents: 59,
};

// 2 400,00 € of services for a company of the EU: no VAT, the recipient charges it.
const TO_THE_EU: UblDocument = {
  ...INVOICE,
  number: '0000000105',
  orderReference: null,
  buyer: NORDWIND,
  lines: [{ description: 'Разработка на софтуер', unitCode: 'HUR', quantity: '40', unitPrice: '60', netCents: 240_000, vat: REVERSE_CHARGE }],
  vatTotals: [{ vat: REVERSE_CHARGE, netCents: 240_000, vatCents: 0 }],
  netCents: 240_000,
  vatCents: 0,
  grossCents: 240_000,
};

// 1 000,00 $ at 20 %: the VAT is 200,00 $, and in euro, by 1,0968 $ for a euro, 182,35 €.
const IN_DOLLARS: UblDocument = {
  ...INVOICE,
  number: '0000000104',
  currency: 'USD',
  lines: [{ description: 'Лиценз', unitCode: 'H87', quantity: '1', unitPrice: '1000', netCents: 100_000, vat: STANDARD }],
  vatTotals: [{ vat: STANDARD, netCents: 100_000, vatCents: 20_000 }],
  netCents: 100_000,
  vatCents: 20_000,
  grossCents: 120_000,
  vatEurCents: 18_235,
};

// A credit note to invoice 107 for one of its lines: its own sums are positive.
const CREDIT_NOTE: UblDocument = {
  ...INVOICE,
  kind: 'credit_note',
  number: '0000000111',
  issueDate: '2026-12-10',
  taxEventDate: '2026-12-10',
  dueDate: null,
  orderReference: null,
  reason: 'Върната услуга',
  corrects: { number: '0000000107', issueDate: '2026-12-02' },
  lines: [{ description: 'Поддръжка, част 1', unitCode: 'HUR', quantity: '3', unitPrice: '0.33', netCents: 99, vat: STANDARD }],
  vatTotals: [{ vat: STANDARD, netCents: 99, vatCents: 20 }],
  netCents: 99,
  vatCents: 20,
  grossCents: 119,
};

// 1 500,00 $ of services for a company outside the EU, from a company registered for VAT.
const OUTSIDE_THE_EU: UblDocument = {
  ...INVOICE,
  number: '0000000104',
  currency: 'USD',
  orderReference: null,
  buyer: ACME,
  lines: [{ description: 'Консултация', unitCode: 'HUR', quantity: '10', unitPrice: '150', netCents: 150_000, vat: OUTSIDE_EU }],
  vatTotals: [{ vat: OUTSIDE_EU, netCents: 150_000, vatCents: 0 }],
  netCents: 150_000,
  vatCents: 0,
  grossCents: 150_000,
  vatEurCents: 0,
};

const LISTS = new Set(['Note', 'TaxTotal', 'TaxSubtotal', 'InvoiceLine', 'CreditNoteLine', 'PartyTaxScheme']);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  // Every value stays the text of the file: "0000000107" is not 107.
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) => LISTS.has(name),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tree of a parsed file has no type
type Tree = any;

// The file of a document the standard has a file for, read back: its root and the tree under it.
function read(document: UblDocument): { root: string; doc: Tree; xml: string } {
  const answer = ublOf(document);
  if (!answer.ok) throw new Error(`no file: ${answer.code}`);
  const tree = parser.parse(answer.xml) as Record<string, Tree>;
  const root = Object.keys(tree).find((key) => key !== '?xml') ?? '';
  return { root, doc: tree[root], xml: answer.xml };
}

// An amount with its currency: "2.97 EUR".
function amount(node: Tree): string {
  return `${node['#text']} ${node['@currencyID']}`;
}

describe('the file of an invoice at 20 %', () => {
  const { root, doc, xml } = read(INVOICE);

  test('is a UBL 2.1 Invoice by EN 16931, a commercial invoice (380)', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(root).toBe('Invoice');
    expect(xml).toContain('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"');
    expect(doc.CustomizationID).toBe('urn:cen.eu:en16931:2017');
    expect(doc.InvoiceTypeCode).toBe('380');
    expect(doc.BillingReference).toBeUndefined();
  });

  test('carries its number with the leading zeros, its dates, its currency and the order of the client', () => {
    expect(doc.ID).toBe('0000000107');
    expect(doc.IssueDate).toBe('2026-12-02');
    expect(doc.DueDate).toBe('2026-12-16');
    expect(doc.TaxPointDate).toBe('2026-12-01');
    expect(doc.DocumentCurrencyCode).toBe('EUR');
    expect(doc.TaxCurrencyCode).toBeUndefined();
    expect(doc.OrderReference.ID).toBe('PO-4471');
  });

  test('carries the company with its address, its VAT number and its ЕИК', () => {
    const seller = doc.AccountingSupplierParty.Party;
    expect(seller.PartyName.Name).toBe('Фючър Екс ЕООД');
    expect(seller.PostalAddress.StreetName).toBe('бул. Витоша 15');
    expect(seller.PostalAddress.CityName).toBe('София');
    expect(seller.PostalAddress.PostalZone).toBe('1000');
    expect(seller.PostalAddress.Country.IdentificationCode).toBe('BG');
    expect(seller.PartyTaxScheme).toHaveLength(1);
    expect(seller.PartyTaxScheme[0].CompanyID).toBe('BG206450255');
    expect(seller.PartyTaxScheme[0].TaxScheme.ID).toBe('VAT');
    expect(seller.PartyLegalEntity.RegistrationName).toBe('Фючър Екс ЕООД');
    expect(seller.PartyLegalEntity.CompanyID).toBe('206450255');
  });

  test('carries the counterparty with its address and its identifiers', () => {
    const buyer = doc.AccountingCustomerParty.Party;
    expect(buyer.PostalAddress.StreetName).toBe('ул. Шипка 7');
    expect(buyer.PostalAddress.CityName).toBe('Пловдив');
    expect(buyer.PostalAddress.Country.IdentificationCode).toBe('BG');
    expect(buyer.PartyTaxScheme[0].CompanyID).toBe('BG175074752');
    expect(buyer.PartyLegalEntity.RegistrationName).toBe('Алфа Софт ООД');
    expect(buyer.PartyLegalEntity.CompanyID).toBe('175074752');
  });

  test('is paid by credit transfer (30) to the IBAN of the company', () => {
    expect(doc.PaymentMeans.PaymentMeansCode).toBe('30');
    expect(doc.PaymentMeans.PayeeFinancialAccount.ID).toBe('BG80BNBG96611020345678');
  });

  test('each line has its quantity with the code of its unit, its value, its price and the VAT category S at 20 %', () => {
    expect(doc.InvoiceLine).toHaveLength(3);
    const [first, , third] = doc.InvoiceLine;
    expect(first.ID).toBe('1');
    expect(third.ID).toBe('3');
    expect(first.InvoicedQuantity['#text']).toBe('3');
    expect(first.InvoicedQuantity['@unitCode']).toBe('HUR');
    expect(amount(first.LineExtensionAmount)).toBe('0.99 EUR');
    expect(first.Item.Name).toBe('Поддръжка, част 1');
    expect(first.Item.ClassifiedTaxCategory.ID).toBe('S');
    expect(first.Item.ClassifiedTaxCategory.Percent).toBe('20');
    expect(first.Item.ClassifiedTaxCategory.TaxScheme.ID).toBe('VAT');
    expect(amount(first.Price.PriceAmount)).toBe('0.33 EUR');
  });

  test('the VAT is once for the category: base 2,97 € and VAT 0,59 €, with no ground', () => {
    expect(doc.TaxTotal).toHaveLength(1);
    expect(amount(doc.TaxTotal[0].TaxAmount)).toBe('0.59 EUR');
    expect(doc.TaxTotal[0].TaxSubtotal).toHaveLength(1);
    const [subtotal] = doc.TaxTotal[0].TaxSubtotal;
    expect(amount(subtotal.TaxableAmount)).toBe('2.97 EUR');
    expect(amount(subtotal.TaxAmount)).toBe('0.59 EUR');
    expect(subtotal.TaxCategory.ID).toBe('S');
    expect(subtotal.TaxCategory.Percent).toBe('20');
    expect(subtotal.TaxCategory.TaxExemptionReasonCode).toBeUndefined();
    expect(subtotal.TaxCategory.TaxExemptionReason).toBeUndefined();
  });

  test('the sums: the lines 2,97 €, without VAT 2,97 €, with VAT 3,56 €, to pay 3,56 €', () => {
    const totals = doc.LegalMonetaryTotal;
    expect(amount(totals.LineExtensionAmount)).toBe('2.97 EUR');
    expect(amount(totals.TaxExclusiveAmount)).toBe('2.97 EUR');
    expect(amount(totals.TaxInclusiveAmount)).toBe('3.56 EUR');
    expect(amount(totals.PayableAmount)).toBe('3.56 EUR');
  });
});

describe('the file of an invoice to the EU with reverse charge', () => {
  const { root, doc } = read(TO_THE_EU);

  test('is an Invoice (380) to the company of the EU with its VAT number', () => {
    expect(root).toBe('Invoice');
    expect(doc.InvoiceTypeCode).toBe('380');
    const buyer = doc.AccountingCustomerParty.Party;
    expect(buyer.PostalAddress.Country.IdentificationCode).toBe('DE');
    expect(buyer.PartyTaxScheme[0].CompanyID).toBe('DE811907980');
    expect(buyer.PartyLegalEntity.RegistrationName).toBe('Nordwind Logistik GmbH');
    expect(buyer.PartyLegalEntity.CompanyID).toBeUndefined();
    expect(doc.OrderReference).toBeUndefined();
  });

  test('the line is of category AE with a rate of 0', () => {
    expect(doc.InvoiceLine[0].Item.ClassifiedTaxCategory.ID).toBe('AE');
    expect(doc.InvoiceLine[0].Item.ClassifiedTaxCategory.Percent).toBe('0');
    expect(amount(doc.InvoiceLine[0].LineExtensionAmount)).toBe('2400.00 EUR');
    expect(doc.InvoiceLine[0].InvoicedQuantity['#text']).toBe('40');
  });

  test('the category carries its base, no VAT, and the ground with its code', () => {
    expect(amount(doc.TaxTotal[0].TaxAmount)).toBe('0.00 EUR');
    const [subtotal] = doc.TaxTotal[0].TaxSubtotal;
    expect(amount(subtotal.TaxableAmount)).toBe('2400.00 EUR');
    expect(amount(subtotal.TaxAmount)).toBe('0.00 EUR');
    expect(subtotal.TaxCategory.ID).toBe('AE');
    expect(subtotal.TaxCategory.Percent).toBe('0');
    expect(subtotal.TaxCategory.TaxExemptionReasonCode).toBe('VATEX-EU-AE');
    expect(subtotal.TaxCategory.TaxExemptionReason).toBe('чл. 21, ал. 2 ЗДДС, обратно начисляване');
  });

  test('to pay is the base: 2 400,00 €', () => {
    expect(amount(doc.LegalMonetaryTotal.LineExtensionAmount)).toBe('2400.00 EUR');
    expect(amount(doc.LegalMonetaryTotal.TaxExclusiveAmount)).toBe('2400.00 EUR');
    expect(amount(doc.LegalMonetaryTotal.TaxInclusiveAmount)).toBe('2400.00 EUR');
    expect(amount(doc.LegalMonetaryTotal.PayableAmount)).toBe('2400.00 EUR');
  });
});

describe('the file of an invoice in dollars', () => {
  const { root, doc } = read(IN_DOLLARS);

  test('is an Invoice (380) in dollars with the euro as the currency of the VAT', () => {
    expect(root).toBe('Invoice');
    expect(doc.InvoiceTypeCode).toBe('380');
    expect(doc.DocumentCurrencyCode).toBe('USD');
    expect(doc.TaxCurrencyCode).toBe('EUR');
  });

  test('the sums are in dollars: base 1 000,00 $, VAT 200,00 $, to pay 1 200,00 $', () => {
    expect(amount(doc.InvoiceLine[0].LineExtensionAmount)).toBe('1000.00 USD');
    expect(amount(doc.InvoiceLine[0].Price.PriceAmount)).toBe('1000 USD');
    const [inDollars] = doc.TaxTotal;
    expect(amount(inDollars.TaxAmount)).toBe('200.00 USD');
    expect(amount(inDollars.TaxSubtotal[0].TaxableAmount)).toBe('1000.00 USD');
    expect(amount(inDollars.TaxSubtotal[0].TaxAmount)).toBe('200.00 USD');
    expect(inDollars.TaxSubtotal[0].TaxCategory.ID).toBe('S');
    expect(amount(doc.LegalMonetaryTotal.LineExtensionAmount)).toBe('1000.00 USD');
    expect(amount(doc.LegalMonetaryTotal.TaxInclusiveAmount)).toBe('1200.00 USD');
    expect(amount(doc.LegalMonetaryTotal.PayableAmount)).toBe('1200.00 USD');
  });

  test('the VAT is also in euro, as the document keeps it: 182,35 €, in a second total with no rows', () => {
    expect(doc.TaxTotal).toHaveLength(2);
    expect(amount(doc.TaxTotal[1].TaxAmount)).toBe('182.35 EUR');
    expect(doc.TaxTotal[1].TaxSubtotal).toBeUndefined();
  });
});

describe('the file of a credit note', () => {
  const { root, doc, xml } = read(CREDIT_NOTE);

  test('is a UBL 2.1 CreditNote (381)', () => {
    expect(root).toBe('CreditNote');
    expect(xml).toContain('<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(doc.CustomizationID).toBe('urn:cen.eu:en16931:2017');
    expect(doc.CreditNoteTypeCode).toBe('381');
    expect(doc.InvoiceTypeCode).toBeUndefined();
    expect(doc.DueDate).toBeUndefined();
  });

  test('without a due date says so in the terms of payment, as its sheet does: EN 16931 asks for one of the two when there is something to pay (BR-CO-25)', () => {
    expect(doc.PaymentMeans?.PaymentDueDate).toBeUndefined();
    expect(doc.PaymentTerms.Note).toEqual(['Срок за плащане: без срок']);
  });

  test('points to its invoice with the number and the date of it', () => {
    expect(doc.BillingReference.InvoiceDocumentReference.ID).toBe('0000000107');
    expect(doc.BillingReference.InvoiceDocumentReference.IssueDate).toBe('2026-12-02');
  });

  test('says why it is issued', () => {
    expect(doc.Note).toEqual(['Върната услуга']);
  });

  test('its lines are credit note lines with the credited quantity', () => {
    expect(doc.InvoiceLine).toBeUndefined();
    expect(doc.CreditNoteLine).toHaveLength(1);
    expect(doc.CreditNoteLine[0].CreditedQuantity['#text']).toBe('3');
    expect(doc.CreditNoteLine[0].CreditedQuantity['@unitCode']).toBe('HUR');
    expect(doc.CreditNoteLine[0].Item.ClassifiedTaxCategory.ID).toBe('S');
  });

  test('its sums are positive: base 0,99 €, VAT 0,20 €, to pay 1,19 €', () => {
    expect(amount(doc.CreditNoteLine[0].LineExtensionAmount)).toBe('0.99 EUR');
    expect(amount(doc.TaxTotal[0].TaxAmount)).toBe('0.20 EUR');
    expect(amount(doc.TaxTotal[0].TaxSubtotal[0].TaxableAmount)).toBe('0.99 EUR');
    expect(amount(doc.TaxTotal[0].TaxSubtotal[0].TaxAmount)).toBe('0.20 EUR');
    expect(doc.TaxTotal[0].TaxSubtotal[0].TaxCategory.ID).toBe('S');
    expect(amount(doc.LegalMonetaryTotal.LineExtensionAmount)).toBe('0.99 EUR');
    expect(amount(doc.LegalMonetaryTotal.TaxInclusiveAmount)).toBe('1.19 EUR');
    expect(amount(doc.LegalMonetaryTotal.PayableAmount)).toBe('1.19 EUR');
  });
});

describe('the file of a debit note', () => {
  test('is an Invoice with the code of a debit note (383) that points to its invoice', () => {
    const { root, doc } = read({ ...CREDIT_NOTE, kind: 'debit_note', number: '0000000113' });
    expect(root).toBe('Invoice');
    expect(doc.InvoiceTypeCode).toBe('383');
    expect(doc.BillingReference.InvoiceDocumentReference.ID).toBe('0000000107');
    expect(doc.InvoiceLine).toHaveLength(1);
  });
});

describe('a document outside the scope of VAT (category O)', () => {
  test('of a company registered for VAT carries no VAT number of either side: the company is named by its ЕИК', () => {
    const { doc } = read({ ...OUTSIDE_THE_EU, buyer: { ...ACME, vatNumber: 'US123456789' } });
    const seller = doc.AccountingSupplierParty.Party;
    expect(seller.PartyTaxScheme).toBeUndefined();
    expect(seller.PartyLegalEntity.CompanyID).toBe('206450255');
    expect(doc.AccountingCustomerParty.Party.PartyTaxScheme).toBeUndefined();
  });

  test('has no rate on the line or on the category, and the ground with its code', () => {
    const { doc } = read(OUTSIDE_THE_EU);
    expect(doc.InvoiceLine[0].Item.ClassifiedTaxCategory.ID).toBe('O');
    expect(doc.InvoiceLine[0].Item.ClassifiedTaxCategory.Percent).toBeUndefined();
    const [subtotal] = doc.TaxTotal[0].TaxSubtotal;
    expect(subtotal.TaxCategory.ID).toBe('O');
    expect(subtotal.TaxCategory.Percent).toBeUndefined();
    expect(subtotal.TaxCategory.TaxExemptionReasonCode).toBe('VATEX-EU-O');
    expect(subtotal.TaxCategory.TaxExemptionReason).toBe('чл. 21, ал. 2 ЗДДС');
    expect(amount(doc.TaxTotal[1].TaxAmount)).toBe('0.00 EUR');
  });

  test('of a company not registered for VAT has the ground as a text, with no code', () => {
    const { doc } = read({
      ...TO_THE_EU,
      seller: { ...FUTURE_X, vatNumber: null },
      buyer: ALFA_SOFT,
      lines: TO_THE_EU.lines.map((line) => ({ ...line, vat: NOT_REGISTERED })),
      vatTotals: [{ vat: NOT_REGISTERED, netCents: 240_000, vatCents: 0 }],
    });
    const [subtotal] = doc.TaxTotal[0].TaxSubtotal;
    expect(subtotal.TaxCategory.TaxExemptionReasonCode).toBeUndefined();
    expect(subtotal.TaxCategory.TaxExemptionReason).toBe('чл. 113, ал. 9 ЗДДС');
    expect(doc.AccountingCustomerParty.Party.PartyTaxScheme).toBeUndefined();
    expect(doc.AccountingCustomerParty.Party.PartyLegalEntity.CompanyID).toBe('175074752');
  });

  test('together with a line of another category has no file: EN 16931 does not allow the two in one invoice', () => {
    const answer = ublOf({
      ...OUTSIDE_THE_EU,
      lines: [...OUTSIDE_THE_EU.lines, { description: 'Лиценз', unitCode: 'H87', quantity: '1', unitPrice: '100', netCents: 10_000, vat: STANDARD }],
      vatTotals: [...OUTSIDE_THE_EU.vatTotals, { vat: STANDARD, netCents: 10_000, vatCents: 2_000 }],
      netCents: 160_000,
      vatCents: 2_000,
      grossCents: 162_000,
    });
    expect(answer).toMatchObject({ ok: false, code: 'NO_UBL' });
    expect(!answer.ok && answer.message).toContain('BR-O-11');
  });
});

describe('what else a file carries', () => {
  test('an intra-community supply of goods has the day and the country of the delivery', () => {
    const { doc } = read({
      ...TO_THE_EU,
      lines: TO_THE_EU.lines.map((line) => ({ ...line, vat: INTRA_COMMUNITY })),
      vatTotals: [{ vat: INTRA_COMMUNITY, netCents: 240_000, vatCents: 0 }],
    });
    expect(doc.Delivery.ActualDeliveryDate).toBe('2026-12-01');
    expect(doc.Delivery.DeliveryLocation.Address.Country.IdentificationCode).toBe('DE');
    expect(doc.TaxTotal[0].TaxSubtotal[0].TaxCategory.ID).toBe('K');
    expect(doc.TaxTotal[0].TaxSubtotal[0].TaxCategory.Percent).toBe('0');
    expect(doc.TaxTotal[0].TaxSubtotal[0].TaxCategory.TaxExemptionReasonCode).toBe('VATEX-EU-IC');
  });

  test('no other document has a delivery', () => {
    expect(read(INVOICE).doc.Delivery).toBeUndefined();
  });

  test('two rates are two rows of category S, each with its base and its VAT', () => {
    const reduced: UblVat = { ...STANDARD, rateBp: 900 };
    const { doc } = read({
      ...INVOICE,
      lines: [
        { description: 'Лиценз', unitCode: 'H87', quantity: '1', unitPrice: '100', netCents: 10_000, vat: STANDARD },
        { description: 'Книга', unitCode: 'H87', quantity: '2', unitPrice: '10.5', netCents: 2_100, vat: reduced },
      ],
      vatTotals: [
        { vat: STANDARD, netCents: 10_000, vatCents: 2_000 },
        { vat: reduced, netCents: 2_100, vatCents: 189 },
      ],
      netCents: 12_100,
      vatCents: 2_189,
      grossCents: 14_289,
    });
    expect(amount(doc.TaxTotal[0].TaxAmount)).toBe('21.89 EUR');
    expect(doc.TaxTotal[0].TaxSubtotal.map((row: Tree) => `${row.TaxCategory.Percent}: ${amount(row.TaxableAmount)} + ${amount(row.TaxAmount)}`)).toEqual([
      '20: 100.00 EUR + 20.00 EUR',
      '9: 21.00 EUR + 1.89 EUR',
    ]);
    expect(doc.InvoiceLine[1].Item.ClassifiedTaxCategory.Percent).toBe('9');
  });

  test('two exempt grounds are one row of category E, as the standard asks, with both grounds', () => {
    const { doc } = read({
      ...INVOICE,
      lines: [
        { description: 'Наем на жилище', unitCode: 'MON', quantity: '1', unitPrice: '500', netCents: 50_000, vat: HOUSING_RENT },
        { description: 'Стара сграда', unitCode: 'H87', quantity: '1', unitPrice: '1000', netCents: 100_000, vat: OLD_BUILDING },
      ],
      vatTotals: [
        { vat: HOUSING_RENT, netCents: 50_000, vatCents: 0 },
        { vat: OLD_BUILDING, netCents: 100_000, vatCents: 0 },
      ],
      netCents: 150_000,
      vatCents: 0,
      grossCents: 150_000,
    });
    expect(doc.TaxTotal[0].TaxSubtotal).toHaveLength(1);
    const [subtotal] = doc.TaxTotal[0].TaxSubtotal;
    expect(amount(subtotal.TaxableAmount)).toBe('1500.00 EUR');
    expect(subtotal.TaxCategory.ID).toBe('E');
    expect(subtotal.TaxCategory.Percent).toBe('0');
    expect(subtotal.TaxCategory.TaxExemptionReason).toBe('чл. 45, ал. 4 ЗДДС; чл. 45, ал. 1 и 3 ЗДДС');
  });

  test('a payment in cash is code 10 and by card code 48, with no account', () => {
    const cash = read({ ...INVOICE, paymentMethod: 'cash' }).doc;
    expect(cash.PaymentMeans.PaymentMeansCode).toBe('10');
    expect(cash.PaymentMeans.PayeeFinancialAccount).toBeUndefined();
    expect(read({ ...INVOICE, paymentMethod: 'card' }).doc.PaymentMeans.PaymentMeansCode).toBe('48');
  });

  test('a payment by bank of a document with no account says nothing of the payment: code 30 asks for the account', () => {
    expect(read({ ...INVOICE, iban: null }).doc.PaymentMeans).toBeUndefined();
  });

  test('the note of the document comes after the reason of a note', () => {
    expect(read({ ...CREDIT_NOTE, note: 'Благодарим!' }).doc.Note).toEqual(['Върната услуга', 'Благодарим!']);
    expect(read(INVOICE).doc.Note).toBeUndefined();
  });

  test('a person has no identifiers, and a side with no street has none in its address', () => {
    const person = { name: 'Иван Георгиев', eik: null, vatNumber: null, street: null, streetNumber: null, postalCode: null, city: 'Варна', country: 'BG' };
    const buyer = read({ ...INVOICE, buyer: person }).doc.AccountingCustomerParty.Party;
    expect(buyer.PartyTaxScheme).toBeUndefined();
    expect(buyer.PartyLegalEntity).toEqual({ RegistrationName: 'Иван Георгиев' });
    expect(buyer.PostalAddress).toEqual({ CityName: 'Варна', Country: { IdentificationCode: 'BG' } });
  });

  test('a text with the signs of XML is read back as it was written', () => {
    const { doc } = read({ ...INVOICE, buyer: { ...ALFA_SOFT, name: 'Иванов & синове <ООД> "А"' }, lines: [{ description: 'Болтове < 5 мм & гайки', unitCode: 'H87', quantity: '3', unitPrice: '0.33', netCents: 99, vat: STANDARD }], vatTotals: [{ vat: STANDARD, netCents: 99, vatCents: 20 }], netCents: 99, vatCents: 20, grossCents: 119 });
    expect(doc.AccountingCustomerParty.Party.PartyLegalEntity.RegistrationName).toBe('Иванов & синове <ООД> "А"');
    expect(doc.InvoiceLine[0].Item.Name).toBe('Болтове < 5 мм & гайки');
  });
});

describe('a document with no file', () => {
  test('a proforma has no UBL', () => {
    expect(ublOf({ ...INVOICE, kind: 'proforma' })).toMatchObject({ ok: false, code: 'NO_UBL', message: 'Проформата няма UBL файл' });
  });

  test('a draft is not issued yet', () => {
    expect(ublOf({ ...INVOICE, status: 'draft' })).toMatchObject({ ok: false, code: 'NOT_ISSUED' });
  });

  test('a void document has none', () => {
    expect(ublOf({ ...INVOICE, status: 'void' })).toMatchObject({ ok: false, code: 'DOCUMENT_VOID' });
  });

  test('a document issued before the treatments had a category has none', () => {
    const old: UblVat = { ...STANDARD, category: null };
    expect(ublOf({ ...INVOICE, lines: INVOICE.lines.map((line) => ({ ...line, vat: old })), vatTotals: [{ vat: old, netCents: 297, vatCents: 59 }] })).toMatchObject({ ok: false, code: 'NO_UBL' });
  });
});
