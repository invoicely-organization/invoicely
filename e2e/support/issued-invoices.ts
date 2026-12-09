// INV-219 "Издавам фактура: от „Нова фактура“ до PDF": the seed and the helpers of its tests.
//
// Contract these tests assume (packages/shared/src/api/issued-invoices.ts; ADR-009; ADR-003 §7, §8):
// - Under /api/v1/companies/{companyId}/issued-invoices: GET (the list with `totals`), POST (a draft, Idempotency-Key),
//   POST /preview (the sums, nothing written), GET and PATCH /{invoiceId}, POST /{invoiceId}/issue ({ version },
//   Idempotency-Key) and GET /{invoiceId}/pdf ({ status: "pending" } or { status: "ready", url, expiresAt }).
// - Tables app.documents and app.document_lines; an issued invoice has `number`, `issued_at` and a row in
//   app.issued_numbers with origin `platform`.
import { randomUUID } from 'node:crypto';
import { PDFParse } from 'pdf-parse';
import { call, createCompany, FIRMA_A, type Answer } from './companies';
import { createBankAccount, IBAN } from './bank-accounts';
import { createCounterparty, KLIENT_DVE, KLIENT_EDNO } from './counterparties';
import { query } from './db';
import type { Kantora, KantoraOptions } from './kantora';
import { createProduct, LAPTOP, USLUGI } from './products';
import { accessToken } from './registration';
import { setStartNumber } from './sequences';
import { getVatTreatments, treatmentsOf } from './vat-treatments';

export const MARIA = { name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
export const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

// The day of the stack: 30.11.2026 (e2e/support/clock.ts).
export const TODAY = '2026-11-30';

// The texts of the criteria of INV-219.
export const INV = {
  chooseCounterparty: 'Избери контрагент', // К8
  addLine: 'Добави поне един ред', // К8
  quantityPositive: 'Количеството е по-голямо от 0', // К8
  futureDate: 'Датата не може да е в бъдещето', // К9
  outOfOrder: (number: string, date: string) =>
    `Последният документ в поредицата е ${number} от ${date}. Датата на издаване не може да е преди нея.`, // К9
  late: (days: number) => `Фактурата се издава ${days} дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)`, // К10
  counterpartyMissing: 'На контрагента липсват данни за фактура: улица, град', // К11
  alreadyIssued: (number: string) => `Фактурата вече е издадена с № ${number}`, // К13
  noAccess: 'Нямаш достъп до тази фирма', // К14
} as const;

export interface SalesFirm extends Kantora {
  token: string;
  companyId: string;
  bankAccountId: string;
  klientEdno: string;
  klientDve: string;
  uslugi: string;
  laptop: string;
  // The treatment „20%“ of an invoice on 30.11.2026.
  standard20: string;
}

type KantoraFixture = (options?: KantoraOptions) => Promise<Kantora>;

// The seed „Кантора Продажби“ of the scenarios of M2: Мария Тестова with Фирма А ЕООД (registered for VAT, the bank
// account BG21STSA93000012345678 in euro), „Клиент Едно ООД“ with an address, „Клиент Две ЕООД“ without one, the
// products „Консултантски услуги“ (100,00 € an hour) and „Лаптоп“. `startNumber` sets the first number of the invoices.
export async function salesFirm(kantora: KantoraFixture, startNumber: string | null = '150'): Promise<SalesFirm> {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const account = await createBankAccount(token, companyId, { iban: IBAN.dsk, bankName: 'Банка ДСК', currency: 'EUR' });
  const klientEdno = await createCounterparty(token, companyId, KLIENT_EDNO);
  const klientDve = await createCounterparty(token, companyId, KLIENT_DVE);
  const uslugi = await createProduct(token, companyId, USLUGI);
  const laptop = await createProduct(token, companyId, LAPTOP);
  const treatments = treatmentsOf(await getVatTreatments(token, companyId, { documentKind: 'invoice', date: TODAY }));
  const standard20 = treatments.find((t) => t.code === 'sale_standard_20')?.id;
  if (standard20 === undefined) throw new Error('the seed has no treatment sale_standard_20 for an invoice');
  if (startNumber !== null) await setStartNumber(token, companyId, 'invoice', startNumber);
  return { ...k, token, companyId, bankAccountId: account.id, klientEdno: klientEdno.id, klientDve: klientDve.id, uslugi: uslugi.id, laptop: laptop.id, standard20 };
}

export interface InvoiceLineBody {
  productId: string | null;
  description: string;
  unitCode: string;
  quantity: string;
  unitPrice: string;
  vatTreatmentId: string;
}

export interface InvoiceBody {
  counterpartyId: string | null;
  issueDate: string;
  taxEventDate: string;
  dueDate: string | null;
  currency: string;
  bankAccountId: string | null;
  note: string | null;
  lines: InvoiceLineBody[];
  // INV-226: the number written in „Фактура №“, 1 to 10 digits; left out or null takes the next number.
  requestedNumber?: string | null;
}

// The invoice of К3: „Клиент Едно ООД“, „Консултантски услуги“ 10 × 100,00 € and „Лаптоп“ 1 × 200,00 €, both at 20%.
export function invoiceOf(s: SalesFirm, changes: Partial<InvoiceBody> = {}): InvoiceBody {
  return {
    counterpartyId: s.klientEdno,
    issueDate: TODAY,
    taxEventDate: TODAY,
    dueDate: null,
    currency: 'EUR',
    bankAccountId: s.bankAccountId,
    note: null,
    lines: [
      { productId: s.uslugi, description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', vatTreatmentId: s.standard20 },
      { productId: s.laptop, description: 'Лаптоп', unitCode: 'H87', quantity: '1', unitPrice: '200', vatTreatmentId: s.standard20 },
    ],
    ...changes,
  };
}

export interface InvoiceAnswer {
  id: string;
  status: string;
  number: string | null;
  requestedNumber: string | null;
  version: number;
  issuedAt: string | null;
  issuedBy: { id: string; name: string } | null;
  pdf: string;
  vatPeriod: string | null;
  totals: { netCents: number; vatCents: number; grossCents: number };
  warnings: { code: string; message: string }[];
  counterparty: { name: string; vatNumber: string | null; address: string | null } | null;
  issuer: { name: string; vatNumber: string | null; iban: string | null; bankName: string | null };
  lines: (InvoiceLineBody & { netCents: number; vatCents: number; grossCents: number })[];
}

export const invoicesPath = (companyId: string): string => `/companies/${companyId}/issued-invoices`;
export const invoicePath = (companyId: string, id: string): string => `${invoicesPath(companyId)}/${id}`;

const withKey = (key: string | null): Record<string, string> => (key === null ? {} : { 'Idempotency-Key': key });

export function postInvoice(token: string, companyId: string, body: unknown, key: string | null = randomUUID()): Promise<Answer> {
  return call(token, 'POST', invoicesPath(companyId), body, withKey(key));
}

// A draft made through the api (201), its answer.
export async function createDraft(s: SalesFirm, changes: Partial<InvoiceBody> = {}): Promise<InvoiceAnswer> {
  const r = await postInvoice(s.token, s.companyId, invoiceOf(s, changes));
  if (r.status !== 201) throw new Error(`creating a draft: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return r.body as InvoiceAnswer;
}

export function previewInvoice(token: string, companyId: string, body: unknown): Promise<Answer> {
  return call(token, 'POST', `${invoicesPath(companyId)}/preview`, body);
}

export function getInvoice(token: string, companyId: string, id: string): Promise<Answer> {
  return call(token, 'GET', invoicePath(companyId, id));
}

export function patchInvoice(token: string, companyId: string, id: string, body: unknown): Promise<Answer> {
  return call(token, 'PATCH', invoicePath(companyId, id), body);
}

export function listInvoices(token: string, companyId: string, params: Record<string, string> = {}): Promise<Answer> {
  const q = new URLSearchParams(params).toString();
  return call(token, 'GET', `${invoicesPath(companyId)}${q === '' ? '' : `?${q}`}`);
}

export function issueInvoice(token: string, companyId: string, id: string, version: number, key: string | null = randomUUID()): Promise<Answer> {
  return call(token, 'POST', `${invoicePath(companyId, id)}/issue`, { version }, withKey(key));
}

// A draft of the invoice of К3, issued (200), its answer.
export async function issueNew(s: SalesFirm, changes: Partial<InvoiceBody> = {}): Promise<InvoiceAnswer> {
  const draft = await createDraft(s, changes);
  const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  if (r.status !== 200) throw new Error(`issuing a draft: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return r.body as InvoiceAnswer;
}

export function getPdf(token: string, companyId: string, id: string): Promise<Answer> {
  return call(token, 'GET', `${invoicePath(companyId, id)}/pdf`);
}

// Asks for the PDF every half second until it is ready or `timeoutMs` pass (К6: "до 30 секунди"); the ready answer.
export async function waitForPdf(token: string, companyId: string, id: string, timeoutMs = 30_000): Promise<Answer> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const r = await getPdf(token, companyId, id);
    if (r.status !== 200 || (r.body as { status?: string }).status === 'ready') return r;
    if (Date.now() > until) throw new Error(`the PDF of ${id} is not ready after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// The text of a PDF with every run of white space as one space, so a value broken on two lines is still found.
export async function pdfTextOf(bytes: Uint8Array): Promise<string> {
  const parser = new PDFParse({ data: bytes });
  try {
    return (await parser.getText()).text.replace(/\s+/g, ' ');
  } finally {
    await parser.destroy();
  }
}

export async function downloadPdf(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`downloading the PDF: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export interface DocumentRow {
  id: string;
  status: string;
  number: string | null;
  direction: string;
  kind: string;
  source: string;
  issueDate: string | null;
  vatPeriod: string | null;
  accountingPeriod: string | null;
  netCents: number;
  vatCents: number;
  grossCents: number;
  issuedBy: string | null;
  pdfFileId: string | null;
  counterpartySnapshot: Record<string, unknown> | null;
  issuerSnapshot: Record<string, unknown> | null;
}

export function documentRowsOf(companyId: string): Promise<DocumentRow[]> {
  return query<DocumentRow>(
    `select id::text as id, status, number, direction, kind, source, issue_date::text as "issueDate",
            vat_period as "vatPeriod", accounting_period as "accountingPeriod", net_cents::float8 as "netCents",
            vat_cents::float8 as "vatCents", gross_cents::float8 as "grossCents", issued_by::text as "issuedBy",
            pdf_file_id::text as "pdfFileId", counterparty_snapshot as "counterpartySnapshot",
            issuer_snapshot as "issuerSnapshot"
       from app.documents where company_id = $1 order by id`,
    [companyId],
  );
}

export interface IssuedNumberRow {
  number: number;
  documentId: string | null;
  origin: string;
  status: string;
}

export function issuedNumberRowsOf(companyId: string): Promise<IssuedNumberRow[]> {
  return query<IssuedNumberRow>(
    `select number::float8 as number, document_id::text as "documentId", origin, status
       from app.issued_numbers where company_id = $1 order by number`,
    [companyId],
  );
}
