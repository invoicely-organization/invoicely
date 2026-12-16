// The checks against regressions of the sales documents: one set of sample documents, each kind and each VAT treatment
// of a sale, as the database keeps an issued document. For every sample:
//   the sums: the rule gives the base, the VAT and the total of each treatment, the same in euro, and „дължи“;
//   the PDF: its text carries everything its sheet carries, and the numbers written here by hand;
//   the UBL file: it passes the UBL 2.1 schema and the rules of EN 16931, and its sums are the ones of the document.
// The treatments are read from the migrations, so a rate, a category or a ground changed there is checked too. The
// sums of every sample are written by hand, never worked out here.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import { PDFParse } from 'pdf-parse';
// @ts-expect-error -- saxon-js ships no types; what is used of it is typed below
import SaxonJS from 'saxon-js';
import { validateXML } from 'xmllint-wasm';
import { owedEurCents } from '@invoicely/domain/register';
import { type SheetLine, documentSheet, voidedNumberSheet, voidingProtocol } from '@invoicely/domain/sheet';
import { ublOf } from '@invoicely/domain/ubl';
import { invoiceEuroTotals, invoiceTotals } from '@invoicely/domain/vat';
import type { DocumentSheet, UnitCode } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { renderDocumentPdf, renderVoidingProtocolPdf } from './document-pdf.ts';
import { type IssuedDocumentRecord, type TreatmentOfDocument, type UblRecord, type VatTotalRecord, partyOf, partySnapshotSchema, sheetDocumentOf, ublDocumentOf, vatBreakdownOf } from './invoice-snapshots.ts';

// ---------------------------------------------------------------------------------------------------------------------
// The VAT treatments of a sale, as the reference table keeps them: the newest version of each code in the migrations.

const MIGRATIONS = join(__dirname, '../../../../../packages/db/migrations');
type Treatment = TreatmentOfDocument & { readonly id: string; readonly code: string; readonly rateBp: number | null };

const TREATMENTS = new Map<string, Treatment>();
for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
  for (const [, json] of readFileSync(join(MIGRATIONS, file), 'utf8').matchAll(/INSERT INTO app\.vat_treatments[\s\S]*?\$json\$(\[[\s\S]*?\])\$json\$/g)) {
    const rows = JSON.parse(json ?? '[]') as { id: string; code: string; title: string; legal_basis: string | null; rate_bp: number | null; en16931_category?: Treatment['vatCategory']; exemption_reason_code?: string | null }[];
    for (const row of rows) {
      TREATMENTS.set(row.code, { id: row.id, code: row.code, title: row.title, legalBasis: row.legal_basis, rateBp: row.rate_bp, vatCategory: row.en16931_category ?? null, exemptionReasonCode: row.exemption_reason_code ?? null });
    }
  }
}
const BY_ID = new Map([...TREATMENTS.values()].map((treatment) => [treatment.id, treatment]));

function treatment(code: string): Treatment {
  const found = TREATMENTS.get(code);
  if (found === undefined) throw new Error(`The migrations have no VAT treatment ${code}`);
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// The samples.

const FUTURE_X = { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255', street: 'бул. Витоша', streetNumber: '15', postalCode: '1000', city: 'София', country: 'BG', iban: 'BG80BNBG96611020345678', bankName: 'Българска народна банка' };
// Not registered for VAT.
const DIMI_CONSULT = { name: 'Дими Консулт ООД', eik: '131071587', vatNumber: null, street: 'ул. Раковски', streetNumber: '98', postalCode: '1000', city: 'София', country: 'BG', iban: 'BG18RZBB91550123456789', bankName: 'Обединена българска банка' };
const ALFA_SOFT = { name: 'Алфа Софт ООД', eik: '175074752', vatNumber: 'BG175074752', street: 'ул. Шипка', streetNumber: '7', postalCode: '4000', city: 'Пловдив', country: 'BG' };
const NORDWIND = { name: 'Nordwind Logistik GmbH', eik: null, vatNumber: 'DE811907980', street: 'Hafenstraße', streetNumber: '12', postalCode: '20457', city: 'Hamburg', country: 'DE' };
const ACME = { name: 'Acme Corp.', eik: null, vatNumber: null, street: 'Market Street', streetNumber: '500', postalCode: '94105', city: 'San Francisco', country: 'US' };

// An issued document as the database keeps it: what its sheet and its UBL file read of it, its sums in euro and the
// rate they were turned by (null for a document in euro, whose sums in euro are its sums).
type Stored = Omit<IssuedDocumentRecord, 'lines'> &
  Omit<UblRecord, 'lines' | 'vatTotals'> & {
    readonly lines: readonly (SheetLine & { readonly vatTreatmentId: string })[];
    readonly vatTotals: readonly (VatTotalRecord & { readonly netEurCents: number; readonly vatEurCents: number })[];
    readonly fxRate: string | null;
    readonly fxRateDate: string | null;
    readonly netEurCents: number;
    readonly grossEurCents: number;
  };
type Link = { readonly number: string; readonly issueDate: string };

interface Sample {
  readonly name: string;
  readonly document: Stored;
  readonly corrects: Link | null;
  readonly basedOn: Link | null;
  /** What the document adds to „дължи“ of its counterparty while it is unpaid, in euro cents. */
  readonly owedEurCents: number;
  /** Texts its PDF carries, written by hand. */
  readonly printed: readonly string[];
  /** Texts its PDF does not carry. */
  readonly notPrinted: readonly string[];
  /**
   * The rows of the VAT in its UBL file, one for each category and rate (BG-23): the category with its rate, the base
   * and the VAT in cents. Or why the document has no file.
   */
  readonly ubl: readonly UblVatRow[] | 'NO_UBL' | 'DOCUMENT_VOID';
}
type UblVatRow = readonly [category: string, netCents: number, vatCents: number];

// A line: what is sold, how many of which unit at what price, the code of its treatment and its value in cents.
type Line = readonly [description: string, unitCode: UnitCode, quantity: string, unitPrice: string, code: string, netCents: number];
// The base and the VAT of a treatment, in cents; for a document in another currency also in euro.
type VatTotal = readonly [code: string, netCents: number, vatCents: number, netEurCents?: number, vatEurCents?: number];

interface SampleInput extends Partial<Omit<Stored, 'lines' | 'vatTotals'>> {
  readonly name: string;
  readonly number: string;
  readonly lines: readonly Line[];
  readonly vatTotals: readonly VatTotal[];
  readonly sums: readonly [netCents: number, vatCents: number, grossCents: number];
  /** For a document in another currency: the base, the VAT and the total in euro. */
  readonly euroSums?: readonly [netEurCents: number, vatEurCents: number, grossEurCents: number];
  readonly corrects?: Link;
  readonly basedOn?: Link;
  readonly owedEurCents: number;
  readonly printed: readonly string[];
  readonly notPrinted?: readonly string[];
  readonly ubl: Sample['ubl'];
}

// 1,0733 USD for a euro: the rate of the ECB for 15.12.2026.
const USD = { currency: 'USD', fxRate: '1.073300', fxRateDate: '2026-12-15' } as const;

function sample(input: SampleInput): Sample {
  const { name, lines, vatTotals, sums, euroSums, corrects, basedOn, owedEurCents: owed, printed, notPrinted, ubl, ...fields } = input;
  const [netCents, vatCents, grossCents] = sums;
  const [netEurCents, vatEurCents, grossEurCents] = euroSums ?? sums;
  const fxRate = fields.fxRate ?? null;
  const fxRateDate = fields.fxRateDate ?? null;
  return {
    name,
    corrects: corrects ?? null,
    basedOn: basedOn ?? null,
    owedEurCents: owed,
    printed,
    notPrinted: notPrinted ?? [],
    ubl,
    document: {
      kind: 'invoice',
      status: 'issued',
      issuedAt: new Date('2026-12-15T09:00:00Z'),
      voidReason: null,
      issueDate: '2026-12-15',
      taxEventDate: '2026-12-15',
      dueDate: '2026-12-29',
      paymentMethod: 'bank_transfer',
      orderReference: null,
      issuedByName: 'Йоан Димитров',
      issuerSnapshot: FUTURE_X,
      counterpartySnapshot: ALFA_SOFT,
      currency: 'EUR',
      fxRate,
      fxRateDate,
      reason: null,
      note: null,
      ...fields,
      lines: lines.map(([description, unitCode, quantity, unitPrice, code, lineNetCents]) => ({
        description,
        unitCode,
        quantity,
        unitPrice,
        vatTreatmentId: treatment(code).id,
        rateBp: treatment(code).rateBp,
        netCents: lineNetCents,
      })),
      vatTotals: vatTotals.map(([code, net, vat, netEur, vatEur]) => ({
        vatTreatmentId: treatment(code).id,
        rateBp: treatment(code).rateBp,
        netCents: net,
        vatCents: vat,
        netEurCents: netEur ?? net,
        vatEurCents: vatEur ?? vat,
      })),
      netCents,
      vatCents,
      grossCents,
      netEurCents,
      vatEurCents,
      grossEurCents,
      euro: fxRate === null || fxRateDate === null ? null : { rate: fxRate, rateDate: fxRateDate, netCents: netEurCents, vatCents: vatEurCents, grossCents: grossEurCents },
    },
  };
}

const INVOICE_201: Link = { number: '0000000201', issueDate: '2026-12-15' };
const INVOICE_206: Link = { number: '0000000206', issueDate: '2026-12-15' };

const SAMPLES: readonly Sample[] = [
  // Three lines of 3 × 0,33 €: the base is 2,97 € and the VAT 0,594 €, so 0,59 €, once for the rate (ADR-0006), not
  // three times 0,20 €.
  sample({
    name: 'an invoice at 20 %',
    number: '0000000201',
    orderReference: 'PO-4471',
    note: 'Благодарим ви.',
    lines: [1, 2, 3].map((part) => [`Поддръжка, част ${part}`, 'HUR', '3', '0.33', 'sale_standard_20', 99] as const),
    vatTotals: [['sale_standard_20', 297, 59]],
    sums: [297, 59, 356],
    owedEurCents: 356,
    printed: ['ФАКТУРА', 'ОРИГИНАЛ', 'Номер: 0000000201', 'Дата на издаване: 15.12.2026', 'Дата на данъчното събитие: 15.12.2026', 'Срок за плащане: 29.12.2026', 'Поръчка №: PO-4471', 'Фючър Екс ЕООД', 'ДДС №: BG206450255', 'Алфа Софт ООД', 'ЕИК: 175074752', 'Поддръжка, част 3', '0,33', '20%', 'Данъчна основа 20%: 2,97', 'ДДС 20%: 0,59', 'Общо ДДС: 0,59', 'Сума за плащане: 3,56 EUR', 'BG80BNBG96611020345678', 'Благодарим ви.', 'Съставил: Йоан Димитров'],
    notPrinted: ['АНУЛИРАН'],
    ubl: [['S 20', 297, 59]],
  }),
  // Two nights at 85,50 €: 171,00 €, and 9 % of it is 15,39 €.
  sample({
    name: 'an invoice at 9 %',
    number: '0000000202',
    lines: [['Нощувка', 'DAY', '2', '85.50', 'sale_reduced_9', 17100]],
    vatTotals: [['sale_reduced_9', 17100, 1539]],
    sums: [17100, 1539, 18639],
    owedEurCents: 18639,
    printed: ['9%', 'Данъчна основа 9%: 171,00', 'ДДС 9%: 15,39', 'Общо ДДС: 15,39', 'Сума за плащане: 186,39 EUR'],
    ubl: [['S 9', 17100, 1539]],
  }),
  // 10 hours at 100,00 € with 20 %: 1 000,00 € and 200,00 €. Three nights at 33,33 € with 9 %: 99,99 € and 8,9991 €,
  // so 9,00 €.
  sample({
    name: 'an invoice with two treatments',
    number: '0000000203',
    lines: [
      ['Консултантски услуги', 'HUR', '10', '100', 'sale_standard_20', 100000],
      ['Нощувка', 'DAY', '3', '33.33', 'sale_reduced_9', 9999],
    ],
    vatTotals: [
      ['sale_standard_20', 100000, 20000],
      ['sale_reduced_9', 9999, 900],
    ],
    sums: [109999, 20900, 130899],
    owedEurCents: 130899,
    printed: ['Данъчна основа 20%: 1 000,00', 'ДДС 20%: 200,00', 'Данъчна основа 9%: 99,99', 'ДДС 9%: 9,00', 'Общо ДДС: 209,00', 'Сума за плащане: 1 308,99 EUR'],
    ubl: [['S 20', 100000, 20000], ['S 9', 9999, 900]],
  }),
  // 40 hours at 60,00 € for a company of the EU: no VAT, the recipient charges it.
  sample({
    name: 'an invoice to a company of the EU with reverse charge',
    number: '0000000204',
    counterpartySnapshot: NORDWIND,
    lines: [['Разработка на софтуер', 'HUR', '40', '60', 'sale_eu_services', 240000]],
    vatTotals: [['sale_eu_services', 240000, 0]],
    sums: [240000, 0, 240000],
    owedEurCents: 240000,
    printed: ['Nordwind Logistik GmbH', 'ДДС №: DE811907980', 'Без ДДС: услуга за фирма от ЕС: 2 400,00', 'Общо ДДС: 0,00', 'Сума за плащане: 2 400,00 EUR', 'Основание за неначисляване на ДДС: чл. 21, ал. 2 ЗДДС, обратно начисляване'],
    notPrinted: ['ДДС 20%'],
    ubl: [['AE 0', 240000, 0]],
  }),
  // 10 hours at 150,00 € for a company outside the EU: outside the scope of the Bulgarian VAT.
  sample({
    name: 'an invoice for a service outside the EU',
    number: '0000000205',
    counterpartySnapshot: ACME,
    lines: [['Консултация', 'HUR', '10', '150', 'sale_non_eu_services', 150000]],
    vatTotals: [['sale_non_eu_services', 150000, 0]],
    sums: [150000, 0, 150000],
    owedEurCents: 150000,
    printed: ['Acme Corp.', 'Без ДДС: услуга за клиент извън ЕС: 1 500,00', 'Сума за плащане: 1 500,00 EUR', 'Основание за неначисляване на ДДС: чл. 21, ал. 2 ЗДДС'],
    ubl: [['O', 150000, 0]],
  }),
  // 1 600,00 $ at 20 %: 320,00 $ of VAT. By 1,0733 $ for a euro the base is 1 490,7295… €, so 1 490,73 €, and the VAT
  // 298,1459… €, so 298,15 €; the total in euro is their sum (ADR-0006), 1 788,88 €.
  sample({
    name: 'an invoice in dollars',
    number: '0000000206',
    ...USD,
    lines: [['Лиценз', 'H87', '1', '1600', 'sale_standard_20', 160000]],
    vatTotals: [['sale_standard_20', 160000, 32000, 149073, 29815]],
    sums: [160000, 32000, 192000],
    euroSums: [149073, 29815, 178888],
    owedEurCents: 178888,
    printed: ['Данъчна основа 20%: 1 600,00', 'ДДС 20%: 320,00', 'Сума за плащане: 1 920,00 USD', 'Сумите са в USD.', 'Данъчна основа в евро: 1 490,73 EUR', 'ДДС в евро: 298,15 EUR', 'Курс на ЕЦБ за 15.12.2026: 1 EUR = 1,0733 USD'],
    notPrinted: ['Всички суми са в евро'],
    ubl: [['S 20', 160000, 32000]],
  }),
  // A company that is not registered for VAT charges none and says why (ЗДДС чл. 113, ал. 9).
  sample({
    name: 'an invoice of a company that is not registered for VAT',
    number: '0000000001',
    issuerSnapshot: DIMI_CONSULT,
    lines: [['Обучение', 'H87', '1', '500', 'sale_not_registered', 50000]],
    vatTotals: [['sale_not_registered', 50000, 0]],
    sums: [50000, 0, 50000],
    owedEurCents: 50000,
    printed: ['Дими Консулт ООД', 'ЕИК: 131071587', 'Без ДДС: фирмата не е регистрирана по ДДС: 500,00', 'Сума за плащане: 500,00 EUR', 'Основание за неначисляване на ДДС: чл. 113, ал. 9 ЗДДС'],
    notPrinted: ['ДДС №: BG131071587'],
    ubl: [['O', 50000, 0]],
  }),
  // 5 pieces at 120,00 € sent to a company of the EU.
  sample({
    name: 'an invoice for an intra-community supply of goods',
    number: '0000000207',
    counterpartySnapshot: NORDWIND,
    lines: [['Сървърен шкаф', 'H87', '5', '120', 'sale_icd_goods', 60000]],
    vatTotals: [['sale_icd_goods', 60000, 0]],
    sums: [60000, 0, 60000],
    owedEurCents: 60000,
    printed: ['0%: вътреобщностна доставка на стоки: 600,00', 'Сума за плащане: 600,00 EUR', 'Основание за неначисляване на ДДС: чл. 53, ал. 1 във връзка с чл. 7 ЗДДС'],
    ubl: [['K 0', 60000, 0]],
  }),
  // 2 pieces at 300,00 € sent outside the EU.
  sample({
    name: 'an invoice for an export of goods',
    number: '0000000208',
    counterpartySnapshot: ACME,
    lines: [['Сървърен шкаф', 'H87', '2', '300', 'sale_export_goods', 60000]],
    vatTotals: [['sale_export_goods', 60000, 0]],
    sums: [60000, 0, 60000],
    owedEurCents: 60000,
    printed: ['0%: износ на стоки извън ЕС: 600,00', 'Сума за плащане: 600,00 EUR', 'Основание за неначисляване на ДДС: чл. 28 ЗДДС'],
    ubl: [['G 0', 60000, 0]],
  }),
  // Two exempt supplies with two grounds: a month of rent of 400,00 € and an old building of 50 000,00 €.
  sample({
    name: 'an invoice with two exempt supplies',
    number: '0000000209',
    lines: [
      ['Наем на жилище', 'MON', '1', '400', 'sale_exempt_housing_rent', 40000],
      ['Стара сграда', 'H87', '1', '50000', 'sale_exempt_land_buildings', 5000000],
    ],
    vatTotals: [
      ['sale_exempt_housing_rent', 40000, 0],
      ['sale_exempt_land_buildings', 5000000, 0],
    ],
    sums: [5040000, 0, 5040000],
    owedEurCents: 5040000,
    printed: ['Освободена: наем на жилище на физическо лице: 400,00', 'Освободена: земя и стари сгради: 50 000,00', 'Сума за плащане: 50 400,00 EUR', 'Основание за неначисляване на ДДС: чл. 45, ал. 4 ЗДДС', 'Основание за неначисляване на ДДС: чл. 45, ал. 1 и 3 ЗДДС'],
    ubl: [['E 0', 5040000, 0]],
  }),
  // One line of invoice 201 given back: 0,99 € and 0,198 €, so 0,20 € of VAT. It takes 1,19 € off what is owed.
  sample({
    name: 'a credit note',
    kind: 'credit_note',
    number: '0000000210',
    reason: 'Върната услуга',
    corrects: INVOICE_201,
    lines: [['Поддръжка, част 1', 'HUR', '3', '0.33', 'sale_standard_20', 99]],
    vatTotals: [['sale_standard_20', 99, 20]],
    sums: [99, 20, 119],
    owedEurCents: -119,
    printed: ['КРЕДИТНО ИЗВЕСТИЕ', 'ОРИГИНАЛ', 'Номер: 0000000210', 'Към фактура № 0000000201 от 15.12.2026', 'Основание: Върната услуга', 'Срок за плащане: 29.12.2026', 'Данъчна основа 20%: 0,99', 'ДДС 20%: 0,20', 'Сума за плащане: 1,19 EUR'],
    notPrinted: ['ФАКТУРА'],
    ubl: [['S 20', 99, 20]],
  }),
  // One more hour to invoice 201: 50,00 € and 10,00 € of VAT.
  sample({
    name: 'a debit note',
    kind: 'debit_note',
    number: '0000000211',
    reason: 'Допълнителен час',
    corrects: INVOICE_201,
    lines: [['Поддръжка, допълнителен час', 'HUR', '1', '50', 'sale_standard_20', 5000]],
    vatTotals: [['sale_standard_20', 5000, 1000]],
    sums: [5000, 1000, 6000],
    owedEurCents: 6000,
    printed: ['ДЕБИТНО ИЗВЕСТИЕ', 'ОРИГИНАЛ', 'Към фактура № 0000000201 от 15.12.2026', 'Основание: Допълнителен час', 'Срок за плащане: 29.12.2026', 'Данъчна основа 20%: 50,00', 'ДДС 20%: 10,00', 'Сума за плащане: 60,00 EUR'],
    ubl: [['S 20', 5000, 1000]],
  }),
  // 100,00 $ of invoice 206 given back, with 20,00 $ of VAT. By 1,0733 $ for a euro: 93,1706… €, so 93,17 €, and
  // 18,6341… €, so 18,63 €; together 111,80 €.
  sample({
    name: 'a credit note in dollars',
    kind: 'credit_note',
    number: '0000000212',
    ...USD,
    reason: 'Отстъпка',
    corrects: INVOICE_206,
    lines: [['Лиценз, отстъпка', 'H87', '1', '100', 'sale_standard_20', 10000]],
    vatTotals: [['sale_standard_20', 10000, 2000, 9317, 1863]],
    sums: [10000, 2000, 12000],
    euroSums: [9317, 1863, 11180],
    owedEurCents: -11180,
    printed: ['КРЕДИТНО ИЗВЕСТИЕ', 'Към фактура № 0000000206 от 15.12.2026', 'Срок за плащане: 29.12.2026', 'Сума за плащане: 120,00 USD', 'Данъчна основа в евро: 93,17 EUR', 'ДДС в евро: 18,63 EUR', 'Курс на ЕЦБ за 15.12.2026: 1 EUR = 1,0733 USD'],
    ubl: [['S 20', 10000, 2000]],
  }),
  // 200,00 $ more to invoice 206, with 40,00 $ of VAT. By 1,0733 $ for a euro: 186,3412… €, so 186,34 €, and
  // 37,2682… €, so 37,27 €; together 223,61 €.
  sample({
    name: 'a debit note in dollars',
    kind: 'debit_note',
    number: '0000000213',
    ...USD,
    reason: 'Допълнителен лиценз',
    corrects: INVOICE_206,
    lines: [['Лиценз, допълнителен', 'H87', '1', '200', 'sale_standard_20', 20000]],
    vatTotals: [['sale_standard_20', 20000, 4000, 18634, 3727]],
    sums: [20000, 4000, 24000],
    euroSums: [18634, 3727, 22361],
    owedEurCents: 22361,
    printed: ['ДЕБИТНО ИЗВЕСТИЕ', 'Сума за плащане: 240,00 USD', 'Данъчна основа в евро: 186,34 EUR', 'ДДС в евро: 37,27 EUR'],
    ubl: [['S 20', 20000, 4000]],
  }),
  // 2 pieces at 250,00 € offered: 500,00 € and 100,00 € of VAT. Nothing is owed on a proforma, and it has no UBL file.
  sample({
    name: 'a proforma',
    kind: 'proforma',
    number: '0000000030',
    lines: [['Сървърен шкаф', 'H87', '2', '250', 'sale_standard_20', 50000]],
    vatTotals: [['sale_standard_20', 50000, 10000]],
    sums: [50000, 10000, 60000],
    owedEurCents: 0,
    printed: ['ПРОФОРМА ФАКТУРА', 'Номер: 0000000030', 'Срок за плащане: 29.12.2026', 'Данъчна основа 20%: 500,00', 'ДДС 20%: 100,00', 'Сума за плащане: 600,00 EUR'],
    notPrinted: ['ОРИГИНАЛ', 'данъчното събитие'],
    ubl: 'NO_UBL',
  }),
  // The invoice by that proforma names it.
  sample({
    name: 'an invoice by a proforma',
    number: '0000000214',
    basedOn: { number: '0000000030', issueDate: '2026-12-15' },
    lines: [['Сървърен шкаф', 'H87', '2', '250', 'sale_standard_20', 50000]],
    vatTotals: [['sale_standard_20', 50000, 10000]],
    sums: [50000, 10000, 60000],
    owedEurCents: 60000,
    printed: ['По проформа № 0000000030 от 15.12.2026', 'Сума за плащане: 600,00 EUR'],
    ubl: [['S 20', 50000, 10000]],
  }),
  // A void invoice keeps its sums on its sheet; nothing is owed on it and it has no UBL file.
  sample({
    name: 'a void invoice',
    status: 'void',
    voidReason: 'Сгрешен получател',
    number: '0000000215',
    lines: [['Консултантски услуги', 'HUR', '10', '100', 'sale_standard_20', 100000]],
    vatTotals: [['sale_standard_20', 100000, 20000]],
    sums: [100000, 20000, 120000],
    owedEurCents: 0,
    printed: ['ФАКТУРА', 'АНУЛИРАНА', 'Причина за анулиране: Сгрешен получател', 'Номер: 0000000215', 'Данъчна основа 20%: 1 000,00', 'ДДС 20%: 200,00', 'Сума за плащане: 1 200,00 EUR'],
    ubl: 'DOCUMENT_VOID',
  }),
  // A service outside the EU together with goods at 20 %: the document is issued and printed, but EN 16931 does not
  // hold a line outside the scope of VAT (category O) next to another category (BR-O-11 to BR-O-14), so it has no
  // UBL file. This is by decision, not a defect.
  sample({
    name: 'an invoice with a service outside the EU and a line at 20 %',
    number: '0000000216',
    counterpartySnapshot: ACME,
    lines: [
      ['Консултация', 'HUR', '10', '150', 'sale_non_eu_services', 150000],
      ['Сървърен шкаф', 'H87', '1', '250', 'sale_standard_20', 25000],
    ],
    vatTotals: [
      ['sale_non_eu_services', 150000, 0],
      ['sale_standard_20', 25000, 5000],
    ],
    sums: [175000, 5000, 180000],
    owedEurCents: 180000,
    printed: ['Без ДДС: услуга за клиент извън ЕС: 1 500,00', 'Данъчна основа 20%: 250,00', 'ДДС 20%: 50,00', 'Сума за плащане: 1 800,00 EUR'],
    ubl: 'NO_UBL',
  }),
  // 2 pieces at 1 250,50 €: 2 501,00 € and 500,20 € of VAT. The price of a unit is printed like the other amounts.
  sample({
    name: 'an invoice with a price of a unit above a thousand',
    number: '0000000217',
    lines: [['Сървър', 'H87', '2', '1250.5', 'sale_standard_20', 250100]],
    vatTotals: [['sale_standard_20', 250100, 50020]],
    sums: [250100, 50020, 300120],
    owedEurCents: 300120,
    printed: ['1 250,50', 'Данъчна основа 20%: 2 501,00', 'ДДС 20%: 500,20', 'Сума за плащане: 3 001,20 EUR'],
    notPrinted: ['1250,50'],
    ubl: [['S 20', 250100, 50020]],
  }),
];

const CASES = SAMPLES.map((one) => [one.name, one] as const);

// ---------------------------------------------------------------------------------------------------------------------
// The sums.

describe('the sums of each sample are the ones the rule gives', () => {
  test.each(CASES)('%s', (_name, { document, owedEurCents: owed }) => {
    const totals = invoiceTotals(document.lines);
    expect(totals.lines.map((line) => line.netCents)).toEqual(document.lines.map((line) => line.netCents));
    expect(totals.byTreatment).toEqual(document.vatTotals.map(({ vatTreatmentId, rateBp, netCents, vatCents }) => ({ vatTreatmentId, rateBp, netCents, vatCents })));
    expect([totals.netCents, totals.vatCents, totals.grossCents]).toEqual([document.netCents, document.vatCents, document.grossCents]);

    if (document.fxRate !== null) {
      const euro = invoiceEuroTotals(totals, document.fxRate);
      expect(euro.byTreatment).toEqual(document.vatTotals.map(({ vatTreatmentId, netEurCents, vatEurCents }) => ({ vatTreatmentId, netEurCents, vatEurCents })));
      expect([euro.netEurCents, euro.vatEurCents, euro.grossEurCents]).toEqual([document.netEurCents, document.vatEurCents, document.grossEurCents]);
    }

    expect(owedEurCents([{ kind: document.kind, status: document.status, paidOn: null, grossEurCents: document.grossEurCents }])).toBe(owed);
    expect(owedEurCents([{ kind: document.kind, status: document.status, paidOn: '2026-12-16', grossEurCents: document.grossEurCents }])).toBe(0);
  });

  test('„дължи“ of a counterparty is its unpaid invoices and debit notes less its unpaid credit notes', () => {
    // Алфа Софт: invoice 201 of 3,56 €, less the credit note of 1,19 €, with the debit note of 60,00 €: 62,37 €.
    const ofAlfaSoft = SAMPLES.filter((one) => ['0000000201', '0000000210', '0000000211'].includes(one.document.number));
    expect(owedEurCents(ofAlfaSoft.map(({ document }) => ({ kind: document.kind, status: document.status, paidOn: null, grossEurCents: document.grossEurCents })))).toBe(6237);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The PDF.

async function textOf(bytes: Uint8Array): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    return (await parser.getText()).text.replace(/\s+/g, ' ');
  } finally {
    await parser.destroy();
  }
}

// Every text of the sheet, as the PDF must carry it: a fact and a sum as „name: value“, a row of the table cell by cell.
function textsOf(sheet: DocumentSheet): string[] {
  return [
    sheet.title,
    sheet.copy,
    sheet.stamp,
    sheet.voidReason,
    sheet.link,
    ...sheet.facts.map((fact) => `${fact.label}: ${fact.value}`),
    ...[sheet.supplier, sheet.recipient].flatMap((side) => (side === null ? [] : [side.label, side.name, ...side.details])),
    ...sheet.columns.map((column) => column.title),
    ...sheet.rows.flat(),
    ...sheet.sums.map((sum) => `${sum.label}: ${sum.value}`),
    ...sheet.grounds,
    ...sheet.remarks,
    sheet.reason,
    sheet.note,
    sheet.issuedBy,
  ].filter((text): text is string => text !== null && text !== '');
}

function sheetOf({ document, corrects, basedOn }: Sample): DocumentSheet {
  return documentSheet(sheetDocumentOf(document, vatBreakdownOf(document.vatTotals, BY_ID), { corrects, basedOn }));
}

const INFO = { title: 'Примерен документ', author: 'Фючър Екс ЕООД', createdAt: new Date('2026-12-15T09:00:00Z') };

describe('the PDF of each sample carries everything its sheet carries, and the numbers written by hand', () => {
  test.each(CASES)('%s', async (_name, one) => {
    const sheet = sheetOf(one);
    const text = await textOf(await renderDocumentPdf(sheet, INFO));
    for (const part of [...textsOf(sheet), ...one.printed]) expect(text, `the PDF has no „${part}“`).toContain(part);
    for (const part of one.notPrinted) expect(text, `the PDF has „${part}“`).not.toContain(part);
  });

  // The void number that fills a gap is not among the samples: it was never issued, so it has no sums and no UBL file.
  test('a void number that fills a gap: the company, the number, the day, the stamp and the reason, and nothing of an issued invoice', async () => {
    const sheet = voidedNumberSheet({ kind: 'invoice', number: '0000000108', voidedOn: '2026-12-17', voidReason: 'Анулиран номер, запълва пропуск', issuer: partyOf(partySnapshotSchema.parse(FUTURE_X)) });
    const text = await textOf(await renderDocumentPdf(sheet, INFO));
    const printed = ['ФАКТУРА', 'АНУЛИРАНА', 'Номер: 0000000108', 'Дата на анулиране: 17.12.2026', 'Причина за анулиране: Анулиран номер, запълва пропуск', 'Издател', 'Фючър Екс ЕООД', 'ЕИК: 206450255', 'ДДС №: BG206450255'];
    for (const part of [...textsOf(sheet), ...printed]) expect(text, `the PDF has no „${part}“`).toContain(part);
    for (const part of ['ОРИГИНАЛ', 'Получател', 'Доставчик', 'Описание', 'Стойност', 'Общо ДДС', 'Сума за плащане', '0,00', 'EUR', 'Дата на издаване', 'данъчното събитие', 'Начин на плащане', '999999999']) {
      expect(text, `the PDF has „${part}“`).not.toContain(part);
    }
  });

  test('the protocol of the voiding of the void invoice carries the invoice, the reason and the two sides', async () => {
    const { document } = SAMPLES.find((one) => one.document.status === 'void') ?? {};
    if (document === undefined) throw new Error('No void sample');
    const protocol = voidingProtocol({
      kind: document.kind,
      number: document.number,
      issueDate: document.issueDate,
      voidReason: document.voidReason ?? '',
      voidedOn: '2026-12-16',
      issuer: partyOf(partySnapshotSchema.parse(document.issuerSnapshot)),
      recipient: partyOf(partySnapshotSchema.parse(document.counterpartySnapshot)),
      replacements: [],
    });
    const text = await textOf(await renderVoidingProtocolPdf(protocol, INFO));
    for (const part of ['ПРОТОКОЛ ЗА АНУЛИРАНЕ', 'по чл. 116, ал. 4 от ЗДДС', 'Дата на протокола: 16.12.2026', 'Анулиран документ: Фактура № 0000000215 от 15.12.2026', 'Основание за анулирането: Сгрешен получател', 'Нов документ: не е издаден', 'Фючър Екс ЕООД', 'Алфа Софт ООД', 'За доставчика', 'За получателя']) {
      expect(text, `the protocol has no „${part}“`).toContain(part);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The UBL file: the UBL 2.1 schema and the rules of EN 16931, from the bundle tools/en16931/build.mjs makes.

const BUNDLE = join(__dirname, '../../../fixtures/en16931/ubl-validation.json.gz');
// Printed by tools/en16931/build.mjs: the bundle in the repository is the one that script made.
const BUNDLE_SHA256 = 'f212b6a35266e779ecbd760c3acc80b475f1773bbd898b0b55174001a24f2073';

const bundleBytes = readFileSync(BUNDLE);
const bundle = JSON.parse(gunzipSync(bundleBytes).toString('utf8')) as { readonly rules: string; readonly ubl: string; readonly sef: object; readonly xsd: Readonly<Record<string, string>> };
const saxon = SaxonJS as { transform(options: { stylesheetInternal: object; sourceText: string; destination: 'serialized' }, mode: 'sync'): { principalResult: string } };

/** What the file breaks: of the schema of its root, and each rule of EN 16931 with its text, a warning too. */
async function brokenBy(xml: string): Promise<string[]> {
  const root = /<(Invoice|CreditNote)[\s>]/.exec(xml)?.[1] ?? 'Invoice';
  const main = `UBL-${root}-2.1.xsd`;
  const schema = await validateXML({
    xml: [{ fileName: 'document.xml', contents: xml }],
    schema: [{ fileName: main, contents: bundle.xsd[main] ?? '' }],
    preload: Object.entries(bundle.xsd).flatMap(([fileName, contents]) => (fileName.startsWith('../') ? [{ fileName, contents }] : [])),
  });
  const report = saxon.transform({ stylesheetInternal: bundle.sef, sourceText: xml, destination: 'serialized' }, 'sync').principalResult;
  const rules = [...report.matchAll(/<svrl:failed-assert\b[^>]*>\s*<svrl:text>([\s\S]*?)<\/svrl:text>/g)].map(([, text]) => (text ?? '').trim());
  return [...schema.errors.map((error) => `XSD: ${error.message}`), ...rules];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) => ['TaxTotal', 'TaxSubtotal', 'InvoiceLine', 'CreditNoteLine'].includes(name),
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tree of a parsed file has no type
type Tree = any;

// An amount of the file in cents, with its currency: "2.97" in EUR is "297 EUR".
function cents(node: Tree): string {
  const [whole = '', fraction = ''] = String(node['#text']).split('.');
  return `${Number(whole) * 100 + Number(fraction.padEnd(2, '0'))} ${node['@currencyID']}`;
}

function ublOfSample({ document, corrects }: Sample): ReturnType<typeof ublOf> {
  return ublOf(ublDocumentOf(document, BY_ID, corrects));
}

describe('the UBL file of each sample', () => {
  test('the bundle of the schema and the rules is the one tools/en16931/build.mjs made', () => {
    expect(createHash('sha256').update(bundleBytes).digest('hex')).toBe(BUNDLE_SHA256);
    expect([bundle.rules, bundle.ubl]).toEqual(['validation-1.3.17', 'os-UBL-2.1']);
  });

  test('the check itself sees a broken file: no date of issue breaks the schema and BR-03', async () => {
    const answer = ublOfSample(SAMPLES[0] as Sample);
    if (!answer.ok) throw new Error(answer.code);
    const broken = await brokenBy(answer.xml.replace(/<cbc:IssueDate>[^<]*<\/cbc:IssueDate>/, ''));
    expect(broken.some((text) => text.startsWith('XSD: '))).toBe(true);
    expect(broken.some((text) => text.startsWith('[BR-03]'))).toBe(true);
  });

  test.each(CASES.filter(([, one]) => typeof one.ubl !== 'string'))('%s: passes UBL 2.1 and EN 16931, with the sums of the document', async (_name, one) => {
    const { document } = one;
    const answer = ublOfSample(one);
    if (!answer.ok) throw new Error(`no file: ${answer.code}`);
    expect(await brokenBy(answer.xml)).toEqual([]);

    const tree = parser.parse(answer.xml) as Record<string, Tree>;
    const file = tree.Invoice ?? tree.CreditNote;
    const money = (value: number): string => `${value} ${document.currency}`;
    expect(file.ID).toBe(document.number);
    expect(file.DocumentCurrencyCode).toBe(document.currency);
    // BR-CO-25 of EN 16931, which the release of the rules no longer runs: a file with a sum to pay above zero carries
    // the term of payment (BT-9), the one its sheet prints. A credit note has it with the payment.
    expect(file.DueDate ?? file.PaymentMeans?.PaymentDueDate).toBe(document.dueDate);
    expect((file.InvoiceLine ?? file.CreditNoteLine).map((line: Tree) => cents(line.LineExtensionAmount))).toEqual(document.lines.map((line) => money(line.netCents)));
    expect(cents(file.LegalMonetaryTotal.LineExtensionAmount)).toBe(money(document.netCents));
    expect(cents(file.LegalMonetaryTotal.TaxExclusiveAmount)).toBe(money(document.netCents));
    expect(cents(file.LegalMonetaryTotal.TaxInclusiveAmount)).toBe(money(document.grossCents));
    expect(cents(file.LegalMonetaryTotal.PayableAmount)).toBe(money(document.grossCents));
    expect(cents(file.TaxTotal[0].TaxAmount)).toBe(money(document.vatCents));
    // In another currency the VAT is also in euro, the currency it is accounted in (BT-111).
    expect(file.TaxTotal.slice(1).map((total: Tree) => cents(total.TaxAmount))).toEqual(document.currency === 'EUR' ? [] : [`${document.vatEurCents} EUR`]);

    // A row for each category and rate: two treatments that share them are one row.
    const rows = file.TaxTotal[0].TaxSubtotal.map((row: Tree) => [[row.TaxCategory.ID, row.TaxCategory.Percent].filter(Boolean).join(' '), cents(row.TaxableAmount), cents(row.TaxAmount)]);
    expect(rows).toEqual((one.ubl as readonly UblVatRow[]).map(([category, net, vat]) => [category, money(net), money(vat)]));
  });

  test.each(CASES.filter(([, one]) => typeof one.ubl === 'string'))('%s: has no file', (_name, one) => {
    const answer = ublOfSample(one);
    expect(answer.ok ? 'a file' : answer.code).toBe(one.ubl);
  });
});
