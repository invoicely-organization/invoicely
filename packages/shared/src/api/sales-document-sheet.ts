import { z } from 'zod';
import { salesDocumentParamsSchema } from './sales-documents.ts';
import type { ApiRoute } from './route.ts';

// The sheet of an issued sales document: everything that is printed on it, as ready texts in Bulgarian, made by one
// rule of packages/domain (sheet). The sheet on the screen („Покажи документа“) and the PDF are both drawn from it and
// from nothing else, so the two never differ. A draft has no sheet: nothing was issued. A void number that fills a gap
// has one, the document the company keeps for it: its issuer, its number, the day it was made void, the stamp and
// the reason, and nothing else, since nothing was issued with the number.

// A text with its name, printed „name: value“: a fact of the heading, a sum.
const sheetFactSchema = z.object({ label: z.string().min(1), value: z.string() });

// A side of the document: „Доставчик“ or „Получател“, its name and under it its ЕИК, VAT number and address, each a
// ready line.
export const sheetPartySchema = z.object({ label: z.string().min(1), name: z.string(), details: z.array(z.string()) });
export type SheetParty = z.infer<typeof sheetPartySchema>;

export const documentSheetSchema = z.object({
  // „ФАКТУРА“, „КРЕДИТНО ИЗВЕСТИЕ“, „ДЕБИТНО ИЗВЕСТИЕ“, „ПРОФОРМА ФАКТУРА“.
  title: z.string().min(1),
  // „ОРИГИНАЛ“ on a tax document; null on a proforma.
  copy: z.string().nullable(),
  // Of a void document: „АНУЛИРАНА“ and „Причина за анулиране: …“; both null on every other one.
  stamp: z.string().nullable(),
  voidReason: z.string().nullable(),
  // „Към фактура № … от …“ of a note, „По проформа № … от …“ of an invoice made by one.
  link: z.string().nullable(),
  // The number, the dates (a proforma has no tax event), how it is paid and until when, the order of the client.
  facts: z.array(sheetFactSchema),
  supplier: sheetPartySchema,
  // Null on a void number that fills a gap: it was issued to nobody. Such a sheet has no table (no columns), no sums
  // and no remarks either.
  recipient: sheetPartySchema.nullable(),
  // The table of the lines: the heads of its columns and a row of as many texts for each line.
  columns: z.array(z.object({ title: z.string(), align: z.enum(['left', 'right']) })),
  rows: z.array(z.array(z.string())),
  // The base of each VAT treatment, the VAT of each rate, the whole VAT and, strong, what is paid.
  sums: z.array(sheetFactSchema.extend({ strong: z.boolean() })),
  // „Основание за неначисляване на ДДС: …“ for each ground.
  grounds: z.array(z.string()),
  // The currency of the sums, for another currency the base and the VAT in euro with the rate of the ECB and its day,
  // and the bank account of a document paid by bank.
  remarks: z.array(z.string()),
  // „Основание: …“ of a note.
  reason: z.string().nullable(),
  note: z.string().nullable(),
  // „Съставил: …“.
  issuedBy: z.string().nullable(),
});
export type DocumentSheet = z.infer<typeof documentSheetSchema>;

// The protocol of the voiding of a document (ЗДДС чл. 116, ал. 4): the ground, the number and the date of the void
// document, the number and the date of the new one when it is issued, and a place for the signature of each side.
export const voidingProtocolSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().min(1),
  facts: z.array(sheetFactSchema),
  supplier: sheetPartySchema,
  recipient: sheetPartySchema,
  // „За доставчика“ and „За получателя“, each with what is written by hand under its line.
  signatures: z.array(z.object({ label: z.string().min(1), hint: z.string().min(1) })),
});
export type VoidingProtocol = z.infer<typeof voidingProtocolSchema>;

// A PDF made at the click: the name of the file and its bytes in base64, so the answer is JSON like every other one
// of the contract.
export const voidingProtocolPdfSchema = z.object({
  fileName: z.string().regex(/^protokol-za-anulirane-\d{10}\.pdf$/),
  contentBase64: z.base64(),
});
export type VoidingProtocolPdf = z.infer<typeof voidingProtocolPdfSchema>;

const ONE = '/companies/{companyId}/sales-documents/{documentId}';

// „Покажи документа“: the sheet of an issued or a void document, the void number that fills a gap too.
export const getSalesDocumentSheet = {
  name: 'getSalesDocumentSheet',
  method: 'GET',
  path: `${ONE}/sheet`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: documentSheetSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED'],
} as const satisfies ApiRoute;

// „Протокол за анулиране“ of a void document, as a PDF. Never for a void number that fills a gap: nothing was issued.
export const getVoidingProtocolPdf = {
  name: 'getVoidingProtocolPdf',
  method: 'GET',
  path: `${ONE}/voiding-protocol`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: voidingProtocolPdfSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_VOID', 'FILLS_GAP'],
} as const satisfies ApiRoute;
