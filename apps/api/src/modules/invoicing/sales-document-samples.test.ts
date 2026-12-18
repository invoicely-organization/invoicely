// The checks against regressions of the sales documents: one set of sample documents, each kind and each VAT treatment
// of a sale, as the database keeps an issued document. For every sample:
//   the sums: the rule gives the base, the VAT and the total of each treatment, the same in euro, and „дължи“;
//   the PDF: its text carries everything its sheet carries, and the numbers written here by hand;
//   the UBL file: it passes the UBL 2.1 schema and the rules of EN 16931, and its sums are the ones of the document.
// The treatments are read from the migrations, so a rate, a category or a ground changed there is checked too. The
// sums of every sample are written by hand, never worked out here.
// With a test database (the end of the file) every sample is also issued through the api, and what the database then
// keeps, and the PDF and the UBL file the api makes of it, pass the same checks.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import { PDFParse } from 'pdf-parse';
import { Client } from 'pg';
// @ts-expect-error -- saxon-js ships no types; what is used of it is typed below
import SaxonJS from 'saxon-js';
import { validateXML } from 'xmllint-wasm';
import { owedEurCents } from '@invoicely/domain/register';
import { type SheetLine, documentSheet, voidedNumberSheet, voidingProtocol } from '@invoicely/domain/sheet';
import { ublOf } from '@invoicely/domain/ubl';
import { invoiceEuroTotals, invoiceTotals } from '@invoicely/domain/vat';
import {
  type DocumentSheet,
  type RateBasis,
  type SalesDocument,
  type UnitCode,
  createBankAccountSchema,
  createCompanySchema,
  createCounterpartySchema,
  createProductSchema,
  createSalesDocumentSchema,
  issueSalesDocumentSchema,
  updateSalesDocumentSchema,
  voidNumberSchema,
  voidSalesDocumentSchema,
} from '@invoicely/shared';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/index.ts';
import { Clock } from '../../common/clock/index.ts';
import { Database, runMigrations } from '../../common/db/index.ts';
import { Jobs } from '../../common/jobs/index.ts';
import { ViesClient } from '../../common/registry/index.ts';
import { BankAccountsService, CompaniesService } from '../companies/index.ts';
import { CounterpartiesService } from '../counterparties/index.ts';
import { DocumentsService, IssuedDocumentsService } from '../documents/index.ts';
import { FilesService } from '../files/index.ts';
import { FxService } from '../fx/index.ts';
import { WorkspacesService } from '../workspaces/index.ts';
import { renderDocumentPdf, renderVoidingProtocolPdf } from './document-pdf.ts';
import { type IssuedDocumentRecord, type TreatmentOfDocument, type UblRecord, type VatTotalRecord, partyOf, partySnapshotSchema, sheetDocumentOf, ublDocumentOf, vatBreakdownOf } from './invoice-snapshots.ts';
import { SalesDocumentsService } from './sales-documents.service.ts';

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
// A person: the only kind of counterparty a home is let to without VAT (ЗДДС чл. 45, ал. 4).
const IVAN = { name: 'Иван Георгиев', eik: null, vatNumber: null, street: 'ул. Капитан Райчо', streetNumber: '8', postalCode: '4000', city: 'Пловдив', country: 'BG' };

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
  /**
   * Which rate turned its sums into euro: a note takes the one of its invoice, unless „за датата на известието“ was
   * chosen for it; every other document the one for the date of its tax event.
   */
  readonly rateBasis: RateBasis;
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
  /** Of a note: „за датата на известието“ was chosen. */
  readonly rateBasis?: RateBasis;
  readonly owedEurCents: number;
  readonly printed: readonly string[];
  readonly notPrinted?: readonly string[];
  readonly ubl: Sample['ubl'];
}

// 1,0733 USD for a euro: the rate of the ECB for 15.12.2026.
const USD = { currency: 'USD', fxRate: '1.073300', fxRateDate: '2026-12-15' } as const;

function sample(input: SampleInput): Sample {
  const { name, lines, vatTotals, sums, euroSums, corrects, basedOn, rateBasis, owedEurCents: owed, printed, notPrinted, ubl, ...fields } = input;
  const [netCents, vatCents, grossCents] = sums;
  const [netEurCents, vatEurCents, grossEurCents] = euroSums ?? sums;
  const fxRate = fields.fxRate ?? null;
  const fxRateDate = fields.fxRateDate ?? null;
  return {
    name,
    corrects: corrects ?? null,
    basedOn: basedOn ?? null,
    rateBasis: rateBasis ?? (fields.kind === 'credit_note' || fields.kind === 'debit_note' ? 'invoice' : 'tax_event_date'),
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
      freeLegalBasis: null,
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
  // An exempt supply on two lines, to a person: two months of rent of 400,00 €. One basis for the document, as
  // Yoan decided (spec „Черновата с „От / До“…“): the lines without VAT have the same one.
  sample({
    name: 'an invoice with an exempt supply on two lines',
    number: '0000000209',
    counterpartySnapshot: IVAN,
    lines: [
      ['Наем на жилище, януари', 'MON', '1', '400', 'sale_exempt_housing_rent', 40000],
      ['Наем на жилище, февруари', 'MON', '1', '400', 'sale_exempt_housing_rent', 40000],
    ],
    vatTotals: [['sale_exempt_housing_rent', 80000, 0]],
    sums: [80000, 0, 80000],
    owedEurCents: 80000,
    printed: ['Иван Георгиев', 'Освободена: наем на жилище на физическо лице: 800,00', 'Сума за плащане: 800,00 EUR', 'Основание за неначисляване на ДДС: чл. 45, ал. 4 ЗДДС'],
    ubl: [['E 0', 80000, 0]],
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

// The notes of the next day, 16.12.2026, to invoice 206 in dollars of 15.12.2026. The ECB published 1,0801 USD for a
// euro that day, and the invoice was issued with 1,0733.
const NEXT_DAY = { issueDate: '2026-12-16', taxEventDate: '2026-12-16', dueDate: '2026-12-30', issuedAt: new Date('2026-12-16T08:00:00Z') } as const;
const LATER_NOTES: readonly Sample[] = [
  // The whole of invoice 206 given back: 1 600,00 $ with 320,00 $ of VAT. A note takes the rate of its invoice (ЗДДС
  // чл. 115, ал. 1 and чл. 26, ал. 6), so its euro are the euro of the invoice to the cent: 1 490,73 €, 298,15 € and
  // 1 788,88 €. By the 1,0801 of its own day they would be 1 481,34 € and 296,27 €.
  sample({
    name: 'a credit note for the whole of the invoice in dollars, a day later',
    kind: 'credit_note',
    number: '0000000220',
    ...USD,
    ...NEXT_DAY,
    reason: 'Отказана поръчка',
    corrects: INVOICE_206,
    lines: [['Лиценз', 'H87', '1', '1600', 'sale_standard_20', 160000]],
    vatTotals: [['sale_standard_20', 160000, 32000, 149073, 29815]],
    sums: [160000, 32000, 192000],
    euroSums: [149073, 29815, 178888],
    owedEurCents: -178888,
    printed: ['КРЕДИТНО ИЗВЕСТИЕ', 'Към фактура № 0000000206 от 15.12.2026', 'Дата на издаване: 16.12.2026', 'Сума за плащане: 1 920,00 USD', 'Данъчна основа в евро: 1 490,73 EUR', 'ДДС в евро: 298,15 EUR', 'Курс на ЕЦБ за 15.12.2026: 1 EUR = 1,0733 USD'],
    notPrinted: ['1,0801'],
    ubl: [['S 20', 160000, 32000]],
  }),
  // 100,00 $ of invoice 206 given back, with 20,00 $ of VAT, and „за датата на известието“ chosen: by the 1,0801 $ for
  // a euro of 16.12.2026 the base is 92,5840… €, so 92,58 €, and the VAT 18,5168… €, so 18,52 €; together 111,10 €.
  sample({
    name: 'a credit note in dollars by the rate for its own date',
    kind: 'credit_note',
    number: '0000000221',
    currency: 'USD',
    fxRate: '1.080100',
    fxRateDate: '2026-12-16',
    rateBasis: 'tax_event_date',
    ...NEXT_DAY,
    reason: 'Отстъпка',
    corrects: INVOICE_206,
    lines: [['Лиценз, отстъпка', 'H87', '1', '100', 'sale_standard_20', 10000]],
    vatTotals: [['sale_standard_20', 10000, 2000, 9258, 1852]],
    sums: [10000, 2000, 12000],
    euroSums: [9258, 1852, 11110],
    owedEurCents: -11110,
    printed: ['КРЕДИТНО ИЗВЕСТИЕ', 'Към фактура № 0000000206 от 15.12.2026', 'Сума за плащане: 120,00 USD', 'Данъчна основа в евро: 92,58 EUR', 'ДДС в евро: 18,52 EUR', 'Курс на ЕЦБ за 16.12.2026: 1 EUR = 1,0801 USD'],
    notPrinted: ['1,0733'],
    ubl: [['S 20', 10000, 2000]],
  }),
  // An hour of advice at 100,00 € with 20 % and an exempt supply the list of cases does not name, with the basis the
  // person wrote (spec „Черновата с „От / До“…“): the document prints it and the e-invoice carries it as the reason.
  sample({
    name: 'an invoice with 20 % and an exempt supply on a basis written by hand',
    number: '0000000222',
    ...NEXT_DAY,
    freeLegalBasis: 'чл. 41, т. 2 ЗДДС',
    lines: [
      ['Консултация', 'HUR', '1', '100', 'sale_standard_20', 10000],
      ['Учебен курс', 'H87', '1', '200', 'sale_other_exempt', 20000],
    ],
    vatTotals: [
      ['sale_standard_20', 10000, 2000],
      ['sale_other_exempt', 20000, 0],
    ],
    sums: [30000, 2000, 32000],
    owedEurCents: 32000,
    printed: ['Данъчна основа 20%: 100,00', 'ДДС 20%: 20,00', 'Освободена: друго основание: 200,00', 'Сума за плащане: 320,00 EUR', 'Основание за неначисляване на ДДС: чл. 41, т. 2 ЗДДС'],
    ubl: [
      ['S 20', 10000, 2000],
      ['E 0', 20000, 0],
    ],
  }),
  // A bottle of wine sold for cash, with no term of payment: ЗДДС чл. 114 asks for none. 12,00 € and 2,40 € of VAT.
  // The sheet prints „без срок“ and the e-invoice says the same in its terms of payment (BT-20), so it meets BR-CO-25.
  sample({
    name: 'an invoice paid in cash without a term of payment',
    number: '0000000223',
    ...NEXT_DAY,
    dueDate: null,
    paymentMethod: 'cash',
    lines: [['Бутилка вино', 'H87', '1', '12', 'sale_standard_20', 1200]],
    vatTotals: [['sale_standard_20', 1200, 240]],
    sums: [1200, 240, 1440],
    owedEurCents: 1440,
    printed: ['Срок за плащане: без срок', 'Начин на плащане: В брой', 'Сума за плащане: 14,40 EUR'],
    ubl: [['S 20', 1200, 240]],
  }),
];

const CASES = [...SAMPLES, ...LATER_NOTES].map((one) => [one.name, one] as const);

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
  return documentSheet(sheetDocumentOf(document, vatBreakdownOf(document.vatTotals, BY_ID, document.freeLegalBasis), { corrects, basedOn }));
}

const INFO = { title: 'Примерен документ', author: 'Фючър Екс ЕООД', createdAt: new Date('2026-12-15T09:00:00Z') };

// The PDF of a sample carries everything its sheet carries, and the numbers written by hand.
async function expectPdf(bytes: Uint8Array, sheet: DocumentSheet, one: Sample): Promise<void> {
  const text = await textOf(bytes);
  for (const part of [...textsOf(sheet), ...one.printed]) expect(text, `the PDF has no „${part}“`).toContain(part);
  for (const part of one.notPrinted) expect(text, `the PDF has „${part}“`).not.toContain(part);
}

// What the protocol of the voiding of the void sample carries, with the day of the voiding.
const PROTOCOL = ['ПРОТОКОЛ ЗА АНУЛИРАНЕ', 'по чл. 116, ал. 4 от ЗДДС', 'Дата на протокола: 16.12.2026', 'Анулиран документ: Фактура № 0000000215 от 15.12.2026', 'Основание за анулирането: Сгрешен получател', 'Фючър Екс ЕООД', 'Алфа Софт ООД', 'За доставчика', 'За получателя'];

describe('the PDF of each sample carries everything its sheet carries, and the numbers written by hand', () => {
  test.each(CASES)('%s', async (_name, one) => {
    const sheet = sheetOf(one);
    await expectPdf(await renderDocumentPdf(sheet, INFO), sheet, one);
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
    for (const part of [...PROTOCOL, 'Нов документ: не е издаден']) {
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

// The UBL file of a sample passes UBL 2.1 and EN 16931, with the sums of the document.
async function expectUbl(xml: string, one: Sample): Promise<void> {
  const { document } = one;
  expect(await brokenBy(xml)).toEqual([]);

  const tree = parser.parse(xml) as Record<string, Tree>;
  const file = tree.Invoice ?? tree.CreditNote;
  const money = (value: number): string => `${value} ${document.currency}`;
  expect(file.ID).toBe(document.number);
  expect(file.DocumentCurrencyCode).toBe(document.currency);
  // BR-CO-25 of EN 16931, which the release of the rules no longer runs: a file with a sum to pay above zero carries
  // the term of payment (BT-9), the one its sheet prints, or the terms of payment (BT-20). A credit note has the term
  // with the payment. A document without a term (ЗДДС чл. 114 asks for none) says so in the terms, as its sheet does.
  expect(file.DueDate ?? file.PaymentMeans?.PaymentDueDate ?? null).toBe(document.dueDate);
  expect(file.PaymentTerms?.Note ?? null).toBe(document.dueDate === null ? 'Срок за плащане: без срок' : null);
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
    const answer = ublOfSample(one);
    if (!answer.ok) throw new Error(`no file: ${answer.code}`);
    await expectUbl(answer.xml, one);
  });

  test.each(CASES.filter(([, one]) => typeof one.ubl === 'string'))('%s: has no file', (_name, one) => {
    const answer = ublOfSample(one);
    expect(answer.ok ? 'a file' : answer.code).toBe(one.ubl);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// „Издай“ into a real database: every sample is made as a person makes it (the draft, its fields, „Издай“), through the
// services of the api, as the role app_api under RLS, in a Postgres with the migrations of the project. Then what the
// database keeps is read with plain SQL, as app_owner, and is the sample written by hand above; and the PDF and the UBL
// file the api makes of it pass the checks above. The day is 15.12.2026; on 16.12.2026 one invoice is paid, one is made
// void and a new one is issued in its place, two numbers on, and „Анулирай номера“ fills the gap left between them.
//
// It runs with the two addresses of a test database, and CI gives them (.github/workflows/ci.yml):
//   TEST_MIGRATIONS_DATABASE_URL: as app_owner, for the migrations and for the reading;
//   TEST_DATABASE_URL: as app_api, for the api.
// The rates of the ECB are written into app.fx_rates here; nothing asks the network.

const OWNER_URL = process.env['TEST_MIGRATIONS_DATABASE_URL'] ?? '';
const API_URL = process.env['TEST_DATABASE_URL'] ?? '';
const HAS_DATABASE = OWNER_URL !== '' && API_URL !== '';

test.runIf(process.env['CI'] !== undefined)('in CI the checks against the database run: its two addresses are set', () => {
  expect(HAS_DATABASE).toBe(true);
});

class SetClock extends Clock {
  at = new Date('2026-12-15T09:00:00Z');
  override now(): Date {
    return this.at;
  }
}

const YOAN: AuthUser = { id: randomUUID(), email: `yoan-${randomUUID()}@futurex.test`, sessionId: null, fullName: 'Йоан Димитров' };
// A person with a workspace of her own and no access to the companies of Йоан.
const IVA: AuthUser = { id: randomUUID(), email: `iva-${randomUUID()}@nikolova.test`, sessionId: null, fullName: 'Ива Николова' };

// The companies and their counterparties as the samples print them, each with what a snapshot keeps of it besides
// what is printed: the day a company is registered for VAT from; the kind of a counterparty and the kind of its
// identifier for SAF-T (10 a Bulgarian company, 11 a company of the EU with a VAT number, 15 a company outside the EU
// without a registration number and a person).
const COMPANIES = [
  { party: FUTURE_X, vatRegisteredFrom: '2026-09-01' },
  { party: DIMI_CONSULT, vatRegisteredFrom: null },
] as const;
const COUNTERPARTIES = [
  { party: ALFA_SOFT, type: 'bg_company', idType: 10, isPerson: false },
  { party: NORDWIND, type: 'eu_company', idType: 11, isPerson: false },
  { party: ACME, type: 'non_eu_company', idType: 15, isPerson: false },
  { party: IVAN, type: 'person', idType: 15, isPerson: true },
] as const;

function recordOf<T extends { readonly party: { readonly name: string } }>(records: readonly T[], snapshot: unknown): T {
  const found = records.find((record) => record.party.name === nameOfParty(snapshot));
  if (found === undefined) throw new Error(`No record of ${nameOfParty(snapshot)}`);
  return found;
}

// The code of each kind in the VAT journals (ППЗДДС: 01 фактура, 02 дебитно известие, 03 кредитно известие); a
// proforma is not a tax document and has none.
const DOC_TYPE_CODE = { invoice: '01', debit_note: '02', credit_note: '03', proforma: null } as const;
// Paid on 16.12.2026.
const PAID = '0000000202';

interface World {
  readonly owner: Client;
  readonly db: Database;
  readonly sales: SalesDocumentsService;
  readonly documents: DocumentsService;
  readonly companies: CompaniesService;
  /** The id of each company by its name, and of each counterparty by the name of its company and its own. */
  readonly companyIds: Map<string, string>;
  readonly counterpartyIds: Map<string, string>;
  /** The id of each issued document by its number and the id of its company. */
  readonly documentIds: Map<string, string>;
}

function idOf(ids: ReadonlyMap<string, string>, key: string): string {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`Nothing was made for ${key}`);
  return id;
}

const nameOfParty = (snapshot: unknown): string => (snapshot as { name: string }).name;

// The invoice issued on 16.12.2026 in the place of the void sample: the same 10 hours at 100,00 € with 20 %.
const REPLACED = '0000000215';
const REPLACEMENT = sample({
  name: 'the invoice in the place of the void one',
  number: '0000000219',
  issueDate: '2026-12-16',
  taxEventDate: '2026-12-16',
  dueDate: '2026-12-30',
  issuedAt: new Date('2026-12-16T08:00:00Z'),
  lines: [['Консултантски услуги', 'HUR', '10', '100', 'sale_standard_20', 100000]],
  vatTotals: [['sale_standard_20', 100000, 20000]],
  sums: [100000, 20000, 120000],
  owedEurCents: 120000,
  printed: ['ФАКТУРА', 'Номер: 0000000219', 'Дата на издаване: 16.12.2026', 'Сума за плащане: 1 200,00 EUR'],
  notPrinted: ['АНУЛИРАН'],
  ubl: [['S 20', 100000, 20000]],
});
// The number left free under it, which „Анулирай номера“ fills on 16.12.2026.
const GAP = '0000000218';
// The documents the database holds at the end besides the void number: the samples and the invoice in the place of
// the void one.
const ISSUED = [...CASES, [REPLACEMENT.name, REPLACEMENT] as const];

describe.runIf(HAS_DATABASE)('„Издай“ writes each sample into the database as it is written by hand', () => {
  let world: World;
  const companyIdOf = (one: Sample): string => idOf(world.companyIds, nameOfParty(one.document.issuerSnapshot));
  const documentIdOf = (one: Sample): string => idOf(world.documentIds, `${companyIdOf(one)}:${one.document.number}`);

  beforeAll(async () => {
    // Nothing asks the network: the rates are in the table, and VIES is not asked by what is done here.
    vi.stubGlobal('fetch', () => Promise.reject(new Error('The checks against the database ask no network')));

    const failures: string[] = [];
    const migrated = await runMigrations(OWNER_URL, { log: () => undefined, warn: () => undefined, error: (message: string) => failures.push(message) });
    expect(failures).toEqual([]);
    expect(migrated).toBe(true);

    const owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    // 1,0733 USD for a euro on 15.12.2026, the day of the samples; the next day has another rate, which no sample takes.
    await owner.query(
      `insert into app.fx_rates (currency, rate_date, rate, source, created_at)
       values ('USD', '2026-12-15', 1.0733, 'ecb', now()), ('USD', '2026-12-16', 1.0801, 'ecb', now())
       on conflict do nothing`,
    );

    const clock = new SetClock();
    const db = new Database(API_URL, 1);
    const jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    const vies = new ViesClient('http://127.0.0.1:9');
    const workspaces = new WorkspacesService(db, clock, 'http://localhost:5173');
    const companies = new CompaniesService(db, clock, workspaces, vies, { exist: () => Promise.resolve(false) });
    const bankAccounts = new BankAccountsService(db, clock);
    const counterparties = new CounterpartiesService(db, clock, vies);
    // An api without Storage: no archive copy of the PDF is made, the PDF is drawn at each download.
    const refuse = () => Promise.reject(new Error('No Storage'));
    const noStorage = { configured: false, put: refuse, signedUrl: refuse, signedUrls: refuse, get: refuse, remove: refuse };
    const documents = new DocumentsService(db, clock, new FxService(db, clock));
    const sales = new SalesDocumentsService(db, clock, jobs, new IssuedDocumentsService(clock), documents, new FilesService(db, clock, noStorage), new FxService(db, clock));

    const [workspace] = (await workspaces.me(YOAN)).workspaces;
    if (workspace === undefined) throw new Error('The first login made no workspace');
    await workspaces.me(IVA);

    const companyIds = new Map<string, string>();
    const bankAccountIds = new Map<string, string>();
    const counterpartyIds = new Map<string, string>();
    for (const { party, vatRegisteredFrom } of COMPANIES) {
      const { street, streetNumber: streetNo, iban, bankName, ...fields } = party;
      const body = createCompanySchema.parse({ ...fields, street, streetNo, vatRegisteredFrom, startDate: '2026-09-01' });
      // What the form leaves out is null, as the controller passes it.
      const input = { ...body, vatNumber: body.vatNumber ?? null, vatRegisteredFrom: body.vatRegisteredFrom ?? null, street: body.street ?? null, streetNo: body.streetNo ?? null, city: body.city ?? null, postalCode: body.postalCode ?? null, region: null, phone: null, email: null, registeredOn: null };
      const company = (await companies.create(YOAN, workspace.id, input, randomUUID())) as { id: string };
      companyIds.set(party.name, company.id);
      const account = (await bankAccounts.create(YOAN, company.id, createBankAccountSchema.parse({ iban, bankName }), randomUUID())) as { id: string };
      bankAccountIds.set(party.name, account.id);
      for (const counterparty of COUNTERPARTIES) {
        const made = (await counterparties.create(YOAN, company.id, createCounterpartySchema.parse({ ...counterparty.party, type: counterparty.type }), randomUUID())) as { id: string };
        counterpartyIds.set(`${party.name}:${counterparty.party.name}`, made.id);
      }
    }

    const documentIds = new Map<string, string>();
    // A document as a person makes it: the draft („Фактура“, „Проформа“, „КИ“ or „ДИ“ of an invoice, „Фактура по
    // нея“, „Нов документ на негово място“), its fields as typed, and „Издай“.
    const issue = async (
      one: { readonly document: Pick<Stored, 'kind' | 'number' | 'issuerSnapshot' | 'counterpartySnapshot' | 'issueDate' | 'taxEventDate' | 'dueDate' | 'currency' | 'paymentMethod' | 'orderReference' | 'note' | 'reason' | 'freeLegalBasis' | 'lines'>; readonly corrects: Link | null; readonly basedOn: Link | null; readonly rateBasis?: RateBasis },
      replaces: string | null = null,
    ): Promise<string> => {
      const { document } = one;
      const companyName = nameOfParty(document.issuerSnapshot);
      const companyId = idOf(companyIds, companyName);
      const from = (number: string): string => idOf(documentIds, `${companyId}:${number}`);
      const draft = (
        replaces !== null
          ? await sales.draftFrom(YOAN, companyId, from(replaces), { type: 'replacement' }, randomUUID())
          : one.corrects !== null && (document.kind === 'credit_note' || document.kind === 'debit_note')
            ? await sales.draftFrom(YOAN, companyId, from(one.corrects.number), { type: 'note', kind: document.kind }, randomUUID())
            : one.basedOn !== null
              ? await sales.draftFrom(YOAN, companyId, from(one.basedOn.number), { type: 'invoiceByProforma' }, randomUUID())
              : await sales.create(YOAN, companyId, createSalesDocumentSchema.parse({ kind: document.kind }), randomUUID())
      ) as SalesDocument;
      const typed = updateSalesDocumentSchema.parse({
        number: document.number,
        counterpartyId: idOf(counterpartyIds, `${companyName}:${nameOfParty(document.counterpartySnapshot)}`),
        issueDate: document.issueDate,
        taxEventDate: document.taxEventDate,
        dueDate: document.dueDate,
        currency: document.currency,
        paymentMethod: document.paymentMethod,
        orderReference: document.orderReference,
        bankAccountId: idOf(bankAccountIds, companyName),
        note: document.note,
        reason: document.reason,
        freeLegalBasis: document.freeLegalBasis,
        // A note keeps the rate of its invoice, which it starts with, unless the sample chose the one for its own date.
        ...(one.rateBasis === 'tax_event_date' && one.corrects !== null ? { rateBasis: one.rateBasis } : {}),
        lines: document.lines.map(({ description, unitCode, quantity, unitPrice, vatTreatmentId }) => ({ productId: null, description, unitCode, quantity, unitPrice, vatTreatmentId })),
        version: draft.version,
      });
      const saved = await sales.update(YOAN, companyId, draft.id, typed);
      expect(saved.problems, `${document.number} is not ready for „Издай“`).toEqual([]);
      // The api moves a written line to another treatment when the new counterparty may not carry the one typed, and
      // says so: no sample asks it.
      expect(saved.vatChanges, `the VAT of ${document.number} moved with its counterparty`).toEqual([]);
      expect(saved.lines.map((line) => line.vatTreatmentId), `the treatments of ${document.number} as typed`).toEqual(typed.lines.map((line) => line.vatTreatmentId));
      await sales.issue(YOAN, companyId, draft.id, issueSalesDocumentSchema.parse({ version: saved.version }), randomUUID());
      documentIds.set(`${companyId}:${document.number}`, draft.id);
      return draft.id;
    };

    for (const one of SAMPLES) await issue(one);
    expect(REPLACED).toBe(SAMPLES.find((one) => one.document.status === 'void')?.document.number);

    // The next day: one invoice is paid; one is paid and then not; the void sample is made void, and a new invoice is
    // issued in its place.
    clock.at = new Date('2026-12-16T08:00:00Z');
    const futureX = idOf(companyIds, FUTURE_X.name);
    await sales.setPayment(YOAN, futureX, idOf(documentIds, `${futureX}:${PAID}`), { paid: true });
    await sales.setPayment(YOAN, futureX, idOf(documentIds, `${futureX}:0000000203`), { paid: true });
    await sales.setPayment(YOAN, futureX, idOf(documentIds, `${futureX}:0000000203`), { paid: false });
    for (const { document } of SAMPLES.filter((one) => one.document.status === 'void')) {
      const companyId = idOf(companyIds, nameOfParty(document.issuerSnapshot));
      await sales.void(YOAN, companyId, idOf(documentIds, `${companyId}:${document.number}`), voidSalesDocumentSchema.parse({ reason: document.voidReason }), randomUUID());
    }
    await issue(REPLACEMENT, REPLACED);
    for (const one of LATER_NOTES) await issue(one);
    const filled = (await sales.voidNumber(YOAN, futureX, voidNumberSchema.parse({ number: GAP }), randomUUID())) as SalesDocument;
    documentIds.set(`${futureX}:${GAP}`, filled.id);

    world = { owner, db, sales, documents, companies, companyIds, counterpartyIds, documentIds };
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await world?.db.onModuleDestroy();
    await world?.owner.end();
  });

  test('the api works as a role that RLS holds: not a superuser, no BYPASSRLS', async () => {
    const [role] = await world.db.withSystemTx((tx) => tx.query<{ name: string; superuser: boolean; bypassesRls: boolean }>('select rolname as name, rolsuper as superuser, rolbypassrls as "bypassesRls" from pg_roles where rolname = current_user'));
    expect(role).toEqual({ name: 'app_api', superuser: false, bypassesRls: false });
  });

  test.each(ISSUED)('%s: the rows of the database', async (_name, one) => {
    const { document } = one;
    const companyId = companyIdOf(one);
    const counterparty = recordOf(COUNTERPARTIES, document.counterpartySnapshot);
    const counterpartyId = idOf(world.counterpartyIds, `${nameOfParty(document.issuerSnapshot)}:${counterparty.party.name}`);
    const isVoid = document.status === 'void';
    expect(await storedOf(world.owner, documentIdOf(one))).toEqual({
      document: {
        companyId,
        direction: 'sale',
        source: 'issued',
        kind: document.kind,
        docTypeCode: DOC_TYPE_CODE[document.kind as keyof typeof DOC_TYPE_CODE],
        status: isVoid ? 'void' : 'ready',
        number: document.number,
        issueDate: document.issueDate,
        taxEventDate: document.taxEventDate,
        dueDate: document.dueDate,
        // The months of the VAT and of the accounting, by the date of the tax event. A proforma has neither: it is not
        // a tax document, so it is in no sales journal, and nothing of it is posted.
        vatPeriod: document.kind === 'proforma' ? null : '2026-12',
        accountingPeriod: document.kind === 'proforma' ? null : '2026-12',
        currency: document.currency,
        fxRate: document.fxRate,
        fxRateDate: document.fxRateDate,
        fxRateSource: document.fxRate === null ? null : 'ecb',
        rateBasis: one.rateBasis,
        netCents: document.netCents,
        vatCents: document.vatCents,
        grossCents: document.grossCents,
        netEurCents: document.netEurCents,
        vatEurCents: document.vatEurCents,
        grossEurCents: document.grossEurCents,
        totalsSource: 'lines',
        paymentMethod: document.paymentMethod,
        orderReference: document.orderReference,
        note: document.note,
        reason: document.reason,
        counterpartyId,
        // The two sides as they were at „Издай“: what the sample prints of each, and the rest a snapshot keeps.
        counterpartySnapshot: {
          ...counterparty.party,
          id: counterpartyId,
          type: counterparty.type,
          idType: counterparty.idType,
          isPerson: counterparty.isPerson,
          nameLatin: null,
          region: null,
          registrationNumber: null,
          lastViesCheck: null,
        },
        issuerSnapshot: { ...(document.issuerSnapshot as object), vatRegisteredFrom: recordOf(COMPANIES, document.issuerSnapshot).vatRegisteredFrom, issuedByName: document.issuedByName },
        issuedAt: document.issuedAt,
        issuedBy: YOAN.id,
        paidOn: document.number === PAID ? '2026-12-16' : null,
        voidReason: document.voidReason,
        voidedAt: isVoid ? new Date('2026-12-16T08:00:00Z') : null,
        voidedBy: isVoid ? YOAN.id : null,
        corrects: one.corrects?.number ?? null,
        basedOn: one.basedOn?.number ?? null,
        replaces: one === REPLACEMENT ? REPLACED : null,
      },
      lines: document.lines.map((line, index) => ({
        lineNo: index + 1,
        description: line.description,
        unitCode: line.unitCode,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        vatTreatmentId: line.vatTreatmentId,
        rateBp: line.rateBp,
        netCents: line.netCents,
        // In euro the value of a line is its value. A sample in another currency has one line, so the value of the
        // line in euro is the base of its treatment in euro.
        netEurCents: document.currency === 'EUR' ? line.netCents : document.netEurCents,
        // The VAT of a sale is of its treatment, never of a line (ADR-0006).
        vatCents: 0,
        vatEurCents: 0,
        // „Издай“ keeps a line typed with no product as a product of the company, with the name of the line.
        product: line.description,
      })),
      vatTotals: byTreatment(document.vatTotals.map(({ vatTreatmentId, rateBp, netCents, vatCents, netEurCents, vatEurCents }) => ({ vatTreatmentId, rateBp, netCents, vatCents, netEurCents, vatEurCents }))),
      // The number among the issued ones (ADR-0001): of the sequence of its kind, void with the document.
      issuedNumber: {
        sequence: document.kind === 'proforma' ? 'proforma' : 'invoice',
        number: Number(document.number),
        origin: 'platform',
        status: isVoid ? 'void' : 'issued',
        voidReason: document.voidReason,
        voidedAt: isVoid ? new Date('2026-12-16T08:00:00Z') : null,
        voidedBy: isVoid ? YOAN.id : null,
      },
    });
  });

  test.each(ISSUED)('%s: the sheet and the PDF the api makes of what the database keeps', async (_name, one) => {
    const sheet = await world.sales.sheet(YOAN, companyIdOf(one), documentIdOf(one));
    expect(sheet).toEqual(sheetOf(one));
    const pdf = await world.sales.pdf(YOAN, companyIdOf(one), documentIdOf(one));
    await expectPdf(Buffer.from(pdf.contentBase64, 'base64'), sheet, one);
  });

  test.each(ISSUED.filter(([, one]) => typeof one.ubl !== 'string'))('%s: the UBL file the api makes of what the database keeps', async (_name, one) => {
    const file = await world.sales.ubl(YOAN, companyIdOf(one), documentIdOf(one));
    await expectUbl(Buffer.from(file.contentBase64, 'base64').toString('utf8'), one);
  });

  test.each(ISSUED.filter(([, one]) => typeof one.ubl === 'string'))('%s: the api gives no UBL file', async (_name, one) => {
    await expect(world.sales.ubl(YOAN, companyIdOf(one), documentIdOf(one))).rejects.toMatchObject({ code: one.ubl });
  });

  // The flat let to Иван Георгиев without VAT (ЗДДС чл. 45, ал. 4: only to a person), then the counterparty of the
  // draft becomes „Алфа Софт“: the line is at 20% and the answer says so. The draft is deleted at the end.
  test('a new counterparty that moves the VAT of a written line says so; the same VAT typed for a counterparty it is not for stays and stops „Издай“', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const rent = treatment('sale_exempt_housing_rent');
    const standard = treatment('sale_standard_20');
    const side = (one: Treatment) => ({ vatTreatmentId: one.id, title: one.title });
    const draft = (await world.sales.create(YOAN, futureX, createSalesDocumentSchema.parse({ kind: 'invoice' }), randomUUID())) as SalesDocument;
    try {
      const written = { productId: null, description: 'Наем на жилище', unitCode: 'MON', quantity: '1', unitPrice: '400', vatTreatmentId: rent.id };
      // A line as „Ред“ adds it, with nothing written in it.
      const untouched = { productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: standard.id };
      const typed = (counterparty: { readonly name: string }, version: number, lines: readonly unknown[]) =>
        updateSalesDocumentSchema.parse({
          counterpartyId: idOf(world.counterpartyIds, `${FUTURE_X.name}:${counterparty.name}`),
          issueDate: '2026-12-16',
          taxEventDate: '2026-12-16',
          dueDate: '2026-12-30',
          currency: 'EUR',
          paymentMethod: 'bank_transfer',
          orderReference: null,
          bankAccountId: draft.bankAccountId,
          note: null,
          lines,
          version,
        });
      const toIvan = await world.sales.update(YOAN, futureX, draft.id, typed(IVAN, draft.version, [written, untouched]));
      // The first counterparty of the draft: the written line keeps the rent, which is for a person; the untouched one
      // starts again with what a line for a person starts with, and nothing is said of it.
      expect(toIvan.vatChanges).toEqual([]);
      expect(toIvan.lines.map((line) => line.vatTreatmentId)).toEqual([rent.id, standard.id]);
      expect(toIvan.totals).toEqual({ netCents: 40000, vatCents: 0, grossCents: 40000 });

      // 400,00 € at 20% now: 80,00 € of VAT. Only the written line is named; the untouched one, added under it with its
      // VAT, follows without a word.
      const toAlfa = await world.sales.update(YOAN, futureX, draft.id, typed(ALFA_SOFT, toIvan.version, [written, { ...untouched, vatTreatmentId: rent.id }]));
      expect(toAlfa.vatChanges).toEqual([{ line: 0, from: side(rent), to: side(standard) }]);
      expect(toAlfa.lines.map((line) => line.vatTreatmentId)).toEqual([standard.id, standard.id]);
      expect(toAlfa.totals).toEqual({ netCents: 40000, vatCents: 8000, grossCents: 48000 });
      // The next answer does not say it again.
      expect((await world.sales.get(YOAN, futureX, draft.id)).vatChanges).toEqual([]);

      // The same counterparty, and the rent without VAT typed again: the api keeps what is typed, moves nothing, and
      // „Издай“ is refused with the line named.
      const again = await world.sales.update(YOAN, futureX, draft.id, typed(ALFA_SOFT, toAlfa.version, [written]));
      expect(again.vatChanges).toEqual([]);
      expect(again.lines.map((line) => line.vatTreatmentId)).toEqual([rent.id]);
      expect(again.totals).toEqual({ netCents: 40000, vatCents: 0, grossCents: 40000 });
      expect(again.problems).toEqual([{ field: 'line-0', text: `Ред 1: „${rent.title}“ не е за този вид контрагент.` }]);
      await expect(world.sales.issue(YOAN, futureX, draft.id, issueSalesDocumentSchema.parse({ version: again.version }), randomUUID())).rejects.toMatchObject({ code: 'NOT_READY_TO_ISSUE' });
    } finally {
      await world.sales.remove(YOAN, futureX, draft.id);
    }
  });

  // INV-268: the credit note 220 of 16.12.2026 gives back the whole of invoice 206 of 15.12.2026, in dollars. It keeps
  // the rate of the invoice and not the 1,0801 of its own day, so in euro it is the invoice to the cent, and with
  // „за датата на известието“ the same note would be worth 1 777,61 € (1 481,34 € and 296,27 €).
  test('a credit note for the whole of an invoice in dollars keeps in euro exactly the sums of the invoice, and by the rate for its own date it would not', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const euroOf = async (number: string): Promise<unknown> => {
      const [row] = (
        await world.owner.query(
          `select d.fx_rate::text as "fxRate", d.fx_rate_date::text as "fxRateDate", d.net_eur_cents::int as "netEurCents", d.vat_eur_cents::int as "vatEurCents",
                  d.gross_eur_cents::int as "grossEurCents",
                  (select json_agg(json_build_array(t.net_eur_cents::int, t.vat_eur_cents::int)) from app.document_vat_totals t where t.document_id = d.id) as "byTreatment",
                  (select json_agg(l.net_eur_cents::int order by l.line_no) from app.document_lines l where l.document_id = d.id) as lines
             from app.documents d where d.id = $1`,
          [idOf(world.documentIds, `${futureX}:${number}`)],
        )
      ).rows;
      return row;
    };
    const ofInvoice = { fxRate: '1.073300', fxRateDate: '2026-12-15', netEurCents: 149073, vatEurCents: 29815, grossEurCents: 178888, byTreatment: [[149073, 29815]], lines: [149073] };
    expect(await euroOf('0000000206')).toEqual(ofInvoice);
    expect(await euroOf('0000000220')).toEqual(ofInvoice);

    // The form of a new note to the same invoice: it starts with the rate of the invoice and offers the one for its own
    // date; chosen, the sums follow the 1,0801 of 16.12.2026, and chosen back they are the ones of the invoice again.
    const draft = (await world.sales.draftFrom(YOAN, futureX, idOf(world.documentIds, `${futureX}:0000000206`), { type: 'note', kind: 'debit_note' }, randomUUID())) as SalesDocument;
    try {
      expect(draft).toMatchObject({ kind: 'debit_note', currency: 'USD', rateBasis: 'invoice', invoiceRate: { rate: '1.073300', rateDate: '2026-12-15' } });
      const typed = (version: number, rateBasis?: RateBasis) =>
        updateSalesDocumentSchema.parse({
          counterpartyId: draft.counterpartyId,
          issueDate: draft.issueDate,
          taxEventDate: draft.taxEventDate,
          dueDate: draft.dueDate,
          currency: 'USD',
          paymentMethod: 'bank_transfer',
          orderReference: null,
          bankAccountId: draft.bankAccountId,
          note: null,
          reason: 'Допълнителен лиценз',
          ...(rateBasis === undefined ? {} : { rateBasis }),
          lines: [{ productId: null, description: 'Лиценз', unitCode: 'H87', quantity: '1', unitPrice: '1600', vatTreatmentId: treatment('sale_standard_20').id }],
          version,
        });
      // A change that says nothing of the rate keeps the one the draft has.
      const kept = await world.sales.update(YOAN, futureX, draft.id, typed(draft.version));
      expect(kept).toMatchObject({ rateBasis: 'invoice', problems: [], euro: { rate: '1.073300', rateDate: '2026-12-15', netCents: 149073, vatCents: 29815, grossCents: 178888 } });
      const ownDate = await world.sales.update(YOAN, futureX, draft.id, typed(kept.version, 'tax_event_date'));
      expect(ownDate).toMatchObject({ rateBasis: 'tax_event_date', invoiceRate: { rate: '1.073300', rateDate: '2026-12-15' }, euro: { rate: '1.080100', rateDate: '2026-12-16', netCents: 148134, vatCents: 29627, grossCents: 177761 } });
      const back = await world.sales.update(YOAN, futureX, draft.id, typed(ownDate.version, 'invoice'));
      expect(back).toMatchObject({ rateBasis: 'invoice', euro: { rate: '1.073300', rateDate: '2026-12-15', grossCents: 178888 } });
    } finally {
      await world.sales.remove(YOAN, futureX, draft.id);
    }
  });

  test('what the credit notes took of an invoice and what is left: a new one starts with the rest, takes no more, and none is made to an invoice credited in full (ЗДДС чл. 115)', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const id = (number: string) => idOf(world.documentIds, `${futureX}:${number}`);
    // Invoice 206: 1 920,00 $; credit notes 212, 220 and 221 for 120,00 $, 1 920,00 $ and 120,00 $, debit note 213 for
    // 240,00 $: 2 160,00 $ credited and nothing left.
    expect(await world.sales.get(YOAN, futureX, id('0000000206'))).toMatchObject({ balance: { doneCents: 216_000, remainingCents: 0 } });
    await expect(world.sales.draftFrom(YOAN, futureX, id('0000000206'), { type: 'note', kind: 'credit_note' }, randomUUID())).rejects.toMatchObject({ code: 'FULLY_CREDITED' });
    // Invoice 201: 3,56 € (a base of 2,97 €), credit note 210 for 1,19 € (0,99 €), debit note 211 for 60,00 € (50,00 €):
    // 1,19 € credited, 62,37 € left, a base of 51,98 €.
    const invoice = await world.sales.get(YOAN, futureX, id('0000000201'));
    expect(invoice.balance).toEqual({ doneCents: 119, remainingCents: 6237 });
    const draft = (await world.sales.draftFrom(YOAN, futureX, id('0000000201'), { type: 'note', kind: 'credit_note' }, randomUUID())) as SalesDocument;
    try {
      expect(draft).toMatchObject({ kind: 'credit_note', treatmentDate: '2026-12-15', totals: { netCents: 5198 }, lines: [{ description: 'Остатък по фактура № 0000000201', unitPrice: '51.98' }] });
      const over = await world.sales.update(
        YOAN,
        futureX,
        draft.id,
        updateSalesDocumentSchema.parse({
          counterpartyId: draft.counterpartyId,
          issueDate: draft.issueDate,
          taxEventDate: draft.taxEventDate,
          dueDate: draft.dueDate,
          currency: 'EUR',
          paymentMethod: draft.paymentMethod,
          orderReference: null,
          bankAccountId: draft.bankAccountId,
          note: null,
          reason: 'Върната стока',
          lines: [{ productId: null, description: 'Всичко', unitCode: 'H87', quantity: '1', unitPrice: '1000', vatTreatmentId: treatment('sale_standard_20').id }],
          version: draft.version,
        }),
      );
      expect(over.problems).toEqual([
        { field: 'corrected', text: 'Кредитното известие намалява данъчната основа с 1 000,00 EUR, а по фактура № 0000000201 остават 51,98 EUR: вече има КИ № 0000000210 за 0,99 EUR. Намали сумата или анулирай предишното известие.' },
      ]);
      await expect(world.sales.issue(YOAN, futureX, draft.id, issueSalesDocumentSchema.parse({ version: over.version }), randomUUID())).rejects.toMatchObject({ code: 'NOT_READY_TO_ISSUE' });
    } finally {
      await world.sales.remove(YOAN, futureX, draft.id);
    }
  });

  test('a proforma invoiced in full by its invoice shows it and gets no other invoice', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const proforma = idOf(world.documentIds, `${futureX}:0000000030`);
    expect(await world.sales.get(YOAN, futureX, proforma)).toMatchObject({ balance: { doneCents: 60_000, remainingCents: 0 } });
    await expect(world.sales.draftFrom(YOAN, futureX, proforma, { type: 'invoiceByProforma' }, randomUUID())).rejects.toMatchObject({
      code: 'FULLY_INVOICED',
      message: 'Проформа № 0000000030 е фактурирана изцяло с фактура № 0000000214.',
    });
  });

  test('a line with a VAT whose version does not hold on the date of the document says until when or from when it holds', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const draft = (await world.sales.create(YOAN, futureX, createSalesDocumentSchema.parse({ kind: 'invoice' }), randomUUID())) as SalesDocument;
    try {
      const typed = (taxEventDate: string, version: number) =>
        updateSalesDocumentSchema.parse({
          counterpartyId: draft.counterpartyId,
          issueDate: draft.issueDate,
          taxEventDate,
          dueDate: null,
          currency: 'EUR',
          paymentMethod: 'bank_transfer',
          orderReference: null,
          bankAccountId: null,
          note: null,
          lines: [{ productId: null, description: 'Консултация', unitCode: 'HUR', quantity: '1', unitPrice: '100', vatTreatmentId: treatment('sale_standard_20').id }],
          version,
        });
      const saved = await world.sales.update(YOAN, futureX, draft.id, typed(draft.issueDate, draft.version));
      // The versions of the reference table hold from 1.1.2026: a date before it has none of them.
      await expect(world.sales.update(YOAN, futureX, draft.id, typed('2025-12-20', saved.version))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ path: 'lines.0.vatTreatmentId', code: 'NOT_ALLOWED', message: 'ДДС „20%“ важи от 01.01.2026. За документ от 20.12.2025 избери друго.' }] },
      });
    } finally {
      await world.sales.remove(YOAN, futureX, draft.id);
    }
  });

  test('the price of a product in dollars in a document in euro is turned by the rate of the ECB for the day, and not guessed for a day without one', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const product = (await world.documents.createProduct(
      YOAN,
      futureX,
      createProductSchema.parse({ code: 'USD-1', name: 'Лиценз в долари', kind: 'service', defaultUnitPrice: '214.66', priceCurrency: 'USD' }),
      randomUUID(),
    )) as { id: string };
    // 214,66 USD at 1,0733 USD for a euro on 15.12.2026 are 200,00 €; in dollars it is the same price.
    expect(await world.documents.getProductPrice(YOAN, futureX, product.id, { currency: 'EUR', date: '2026-12-15' })).toEqual({
      unitPrice: '200.00',
      currency: 'EUR',
      productPrice: '214.66',
      productCurrency: 'USD',
      rates: [{ currency: 'USD', rate: '1.073300', rateDate: '2026-12-15' }],
      missingRate: null,
    });
    expect((await world.documents.getProductPrice(YOAN, futureX, product.id, { currency: 'USD', date: '2026-12-15' })).unitPrice).toBe('214.66');
    // A day after today has no rate yet: no price, and the currency without it.
    expect(await world.documents.getProductPrice(YOAN, futureX, product.id, { currency: 'EUR', date: '2026-12-31' })).toMatchObject({ unitPrice: null, missingRate: 'USD', rates: [] });
  });

  test('the protocol of the voiding names the invoice issued in the place of the void one', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const protocol = await world.sales.voidingProtocol(YOAN, futureX, idOf(world.documentIds, `${futureX}:${REPLACED}`));
    const text = await textOf(Buffer.from(protocol.contentBase64, 'base64'));
    for (const part of [...PROTOCOL, 'Нов документ: Фактура № 0000000219 от 16.12.2026']) expect(text, `the protocol has no „${part}“`).toContain(part);
  });

  // „Анулирай номера“ (ADR-0001): a void invoice of the day, with the number and the reason and nothing of an issued
  // document but the snapshot of the issuer, without a bank account; its sheet and its PDF name the company from it.
  test('the void number that fills the gap: the rows of the database, the answer of the api, its sheet and its PDF', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const id = idOf(world.documentIds, `${futureX}:${GAP}`);
    const at = new Date('2026-12-16T08:00:00Z');
    expect(await storedOf(world.owner, id)).toEqual({
      document: {
        companyId: futureX,
        direction: 'sale',
        source: 'issued',
        kind: 'invoice',
        docTypeCode: '01',
        status: 'void',
        number: GAP,
        issueDate: '2026-12-16',
        taxEventDate: '2026-12-16',
        dueDate: null,
        vatPeriod: null,
        accountingPeriod: null,
        currency: 'EUR',
        fxRate: null,
        fxRateDate: null,
        fxRateSource: null,
        rateBasis: 'tax_event_date',
        netCents: 0,
        vatCents: 0,
        grossCents: 0,
        netEurCents: 0,
        vatEurCents: 0,
        grossEurCents: 0,
        totalsSource: 'lines',
        paymentMethod: null,
        orderReference: null,
        note: null,
        reason: null,
        counterpartyId: null,
        counterpartySnapshot: null,
        issuerSnapshot: { ...FUTURE_X, iban: null, bankName: null, vatRegisteredFrom: '2026-09-01' },
        issuedAt: null,
        issuedBy: null,
        paidOn: null,
        voidReason: 'Анулиран номер, запълва пропуск',
        voidedAt: at,
        voidedBy: YOAN.id,
        corrects: null,
        basedOn: null,
        replaces: null,
      },
      lines: [],
      vatTotals: [],
      issuedNumber: { sequence: 'invoice', number: Number(GAP), origin: 'platform', status: 'void', voidReason: 'Анулиран номер, запълва пропуск', voidedAt: at, voidedBy: YOAN.id },
    });

    const answer = await world.sales.get(YOAN, futureX, id);
    expect(answer).toMatchObject({ status: 'void', state: 'voided', fillsGap: true, replaceable: false, counterparty: null, lines: [], voidedOn: '2026-12-16', voidedBy: { id: YOAN.id, name: 'Йоан Димитров' } });
    expect(answer.issuer).toMatchObject({ name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' });

    const sheet = await world.sales.sheet(YOAN, futureX, id);
    expect(sheet).toEqual(voidedNumberSheet({ kind: 'invoice', number: GAP, voidedOn: '2026-12-16', voidReason: 'Анулиран номер, запълва пропуск', issuer: partyOf(partySnapshotSchema.parse(FUTURE_X)) }));
    const pdf = await world.sales.pdf(YOAN, futureX, id);
    expect(pdf.fileName).toBe(`faktura-${GAP}.pdf`);
    const text = await textOf(Buffer.from(pdf.contentBase64, 'base64'));
    for (const part of [...textsOf(sheet), 'АНУЛИРАНА', `Номер: ${GAP}`, 'Дата на анулиране: 16.12.2026', 'Причина за анулиране: Анулиран номер, запълва пропуск', 'Фючър Екс ЕООД']) expect(text, `the PDF has no „${part}“`).toContain(part);
    for (const part of ['Получател', 'Сума за плащане', '999999999']) expect(text, `the PDF has „${part}“`).not.toContain(part);

    // Nothing was issued with the number: no UBL file, no protocol, no document in its place.
    await expect(world.sales.ubl(YOAN, futureX, id)).rejects.toMatchObject({ code: 'DOCUMENT_VOID' });
    await expect(world.sales.voidingProtocol(YOAN, futureX, id)).rejects.toMatchObject({ code: 'FILLS_GAP' });
    await expect(world.sales.draftFrom(YOAN, futureX, id, { type: 'replacement' }, randomUUID())).rejects.toMatchObject({ code: 'FILLS_GAP' });
  });

  test('the void number keeps the company as it was at „Анулирай номера“: a new name of the company changes nothing of it', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const id = idOf(world.documentIds, `${futureX}:${GAP}`);
    const before = { answer: await world.sales.get(YOAN, futureX, id), sheet: await world.sales.sheet(YOAN, futureX, id) };
    const rename = async (name: string): Promise<void> => {
      await world.companies.update(YOAN, futureX, { fields: { name }, version: (await world.companies.get(YOAN, futureX)).version });
    };
    await rename('Фючър Екс Груп АД');
    try {
      expect((await world.companies.get(YOAN, futureX)).name).toBe('Фючър Екс Груп АД');
      const answer = await world.sales.get(YOAN, futureX, id);
      expect(answer.issuer.name).toBe('Фючър Екс ЕООД');
      expect(answer).toEqual(before.answer);
      expect(await world.sales.sheet(YOAN, futureX, id)).toEqual(before.sheet);
      const text = await textOf(Buffer.from((await world.sales.pdf(YOAN, futureX, id)).contentBase64, 'base64'));
      expect(text).toContain('Фючър Екс ЕООД');
      expect(text).not.toContain('Фючър Екс Груп АД');
    } finally {
      await rename(FUTURE_X.name);
    }
  });

  test('„дължи“ of each counterparty is its unpaid documents, as the database keeps them', async () => {
    const owedIn = async (company: string): Promise<Record<string, number>> => {
      const { items } = await world.sales.owed(YOAN, idOf(world.companyIds, company));
      const names = new Map([...world.counterpartyIds].map(([key, id]) => [id, key]));
      return Object.fromEntries(items.map((item) => [names.get(item.counterpartyId), item.owedEurCents]));
    };
    expect(await owedIn(FUTURE_X.name)).toEqual({
      // 201, 203, 206 in euro, 211, 213 in euro, 214, 217, 219, 222 and 223, less the credit notes 210, 212, 220 and 221
      // in euro: 3,56 + 1 308,99 + 1 788,88 + 60,00 + 223,61 + 600,00 + 3 001,20 + 1 200,00 + 320,00 + 14,40 − 1,19
      // − 111,80 − 1 788,88 − 111,10.
      // 202 is paid, 215 is void, and 218 is a void number. The credit note 220 for the whole of invoice 206 takes the
      // rate of the invoice, so the two leave nothing owed.
      'Фючър Екс ЕООД:Алфа Софт ООД': 650767,
      // 204 and 207.
      'Фючър Екс ЕООД:Nordwind Logistik GmbH': 300000,
      // 205, 208 and 216.
      'Фючър Екс ЕООД:Acme Corp.': 390000,
      // 209.
      'Фючър Екс ЕООД:Иван Георгиев': 80000,
    });
    expect(await owedIn(DIMI_CONSULT.name)).toEqual({ 'Дими Консулт ООД:Алфа Софт ООД': 50000 });
  });

  // ADR-0005. Йоан has an access to both companies; Ива has her own workspace and no access to either.
  test('a document of one company is not seen from another, nor by a person without an access', async () => {
    const futureX = idOf(world.companyIds, FUTURE_X.name);
    const dimi = idOf(world.companyIds, DIMI_CONSULT.name);
    const ofFutureX = idOf(world.documentIds, `${futureX}:0000000201`);
    expect((await world.sales.get(YOAN, futureX, ofFutureX)).number).toBe('0000000201');

    // Through the api: the same answer as for a document that does not exist.
    for (const [user, companyId] of [[YOAN, dimi], [IVA, futureX], [IVA, dimi]] as const) {
      await expect(world.sales.get(user, companyId, ofFutureX)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(world.sales.pdf(user, companyId, ofFutureX)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(world.sales.ubl(user, companyId, ofFutureX)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect((await world.sales.register(YOAN, dimi, {})).items.map((item) => (item.type === 'document' ? item.number : 'gap'))).toEqual(['0000000001']);

    // Under RLS itself, with no filter of the api: the transaction of a company shows the rows of that company only,
    // and only to a person with an access to it.
    const seen = (user: AuthUser, companyId: string, table: string): Promise<{ companyId: string; rows: number }[]> =>
      world.db.withCompanyTx({ userId: user.id, companyId }, (tx) => tx.query(`select company_id::text as "companyId", count(*)::int as rows from app.${table} group by 1`));
    // „Фючър Екс“: 18 samples, the two notes and the three invoices of 16.12.2026 and the void number, with 29 lines and
    // 26 sums by treatment.
    // „Дими Консулт“: one.
    for (const [table, rowsOfFutureX] of [['documents', 24], ['document_lines', 29], ['document_vat_totals', 26], ['issued_numbers', 24]] as const) {
      expect(await seen(YOAN, futureX, table), table).toEqual([{ companyId: futureX, rows: rowsOfFutureX }]);
      expect(await seen(YOAN, dimi, table), table).toEqual([{ companyId: dimi, rows: 1 }]);
      expect(await seen(IVA, futureX, table), table).toEqual([]);
      expect(await seen(IVA, dimi, table), table).toEqual([]);
    }
  });
});

function byTreatment<T extends { readonly vatTreatmentId: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.vatTreatmentId.localeCompare(b.vatTreatmentId));
}

// What the database keeps of the document `id`, read with plain SQL as app_owner, past RLS and past the queries of
// the api: its row, its lines, the sums of its treatments and its number among the issued ones.
async function storedOf(owner: Client, id: string): Promise<unknown> {
  const one = async (text: string): Promise<unknown[]> => (await owner.query(text, [id])).rows;
  const [document] = await one(
    `select d.company_id::text as "companyId", d.direction, d.source, d.kind, d.doc_type_code as "docTypeCode", d.status, d.number,
            d.issue_date::text as "issueDate", d.tax_event_date::text as "taxEventDate", d.due_date::text as "dueDate",
            d.vat_period as "vatPeriod", d.accounting_period as "accountingPeriod", d.currency, d.fx_rate::text as "fxRate",
            d.fx_rate_date::text as "fxRateDate", d.fx_rate_source as "fxRateSource", d.fx_rate_basis as "rateBasis",
            d.net_cents::int as "netCents", d.vat_cents::int as "vatCents", d.gross_cents::int as "grossCents",
            d.net_eur_cents::int as "netEurCents", d.vat_eur_cents::int as "vatEurCents", d.gross_eur_cents::int as "grossEurCents",
            d.totals_source as "totalsSource", d.payment_method as "paymentMethod", d.order_reference as "orderReference", d.note, d.reason,
            d.counterparty_id::text as "counterpartyId", d.counterparty_snapshot as "counterpartySnapshot", d.issuer_snapshot as "issuerSnapshot",
            d.issued_at as "issuedAt", d.issued_by::text as "issuedBy", d.paid_on::text as "paidOn",
            d.void_reason as "voidReason", d.voided_at as "voidedAt", d.voided_by::text as "voidedBy",
            (select o.number from app.documents o where o.id = d.corrects_document_id) as corrects,
            (select o.number from app.documents o where o.id = d.based_on_document_id) as "basedOn",
            (select o.number from app.documents o where o.id = d.replaces_document_id) as replaces
       from app.documents d where d.id = $1`,
  );
  const lines = await one(
    `select l.line_no as "lineNo", l.description, l.unit_code as "unitCode", l.quantity::float8 as quantity, l.unit_price::float8 as "unitPrice",
            l.vat_treatment_id::text as "vatTreatmentId", l.rate_bp as "rateBp", l.net_cents::int as "netCents",
            l.net_eur_cents::int as "netEurCents", l.vat_cents::int as "vatCents", l.vat_eur_cents::int as "vatEurCents",
            (select p.name from app.products p where p.id = l.product_id) as product
       from app.document_lines l where l.document_id = $1 order by l.line_no`,
  );
  const vatTotals = await one(
    `select t.vat_treatment_id::text as "vatTreatmentId", t.rate_bp as "rateBp", t.net_cents::int as "netCents", t.vat_cents::int as "vatCents",
            t.net_eur_cents::int as "netEurCents", t.vat_eur_cents::int as "vatEurCents"
       from app.document_vat_totals t where t.document_id = $1 order by t.vat_treatment_id`,
  );
  const numbers = await one(
    `select s.kind as sequence, n.number::int as number, n.origin, n.status, n.void_reason as "voidReason", n.voided_at as "voidedAt",
            n.voided_by::text as "voidedBy"
       from app.issued_numbers n join app.number_sequences s on s.id = n.sequence_id where n.document_id = $1`,
  );
  expect(numbers).toHaveLength(1);
  return { document, lines, vatTotals, issuedNumber: numbers[0] };
}
