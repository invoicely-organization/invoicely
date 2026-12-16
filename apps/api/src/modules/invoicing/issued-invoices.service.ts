import { Injectable } from '@nestjs/common';
import {
  invoiceAccountingPeriod,
  invoiceTotals,
  invoiceVatPeriod,
  isVatRegisteredOn,
  lateInvoiceDays,
  missingIssuerInvoiceData,
  missingRecipientInvoiceData,
  treatmentProblems,
} from '@invoicely/domain/vat';
import {
  DATE_IN_FUTURE_MESSAGE,
  type DocumentKind,
  type FieldError,
  INVOICE_CURRENCY,
  INVOICE_NOT_FOUND_MESSAGE,
  INVOICE_VERSION_CONFLICT_MESSAGE,
  ISSUED_INVOICES_PAGE_SIZE,
  type InvoicePreview,
  type InvoiceVatRow,
  type InvoiceWarning,
  type IssueInvoice,
  type IssuedInvoice,
  type IssuedInvoiceListItem,
  type IssuedInvoicePdf,
  type IssuedInvoicesQuery,
  NO_SUCH_BANK_ACCOUNT_MESSAGE,
  NO_SUCH_COUNTERPARTY_MESSAGE,
  NO_SUCH_PRODUCT_MESSAGE,
  NOT_ISSUED_MESSAGE,
  type SaveIssuedInvoice,
  type SequenceKind,
  sequenceNumberOf,
  type UpdateIssuedInvoice,
  VALIDATION_FAILED_MESSAGE,
  VAT_TREATMENT_NOT_ALLOWED_MESSAGE,
  alreadyIssuedMessage,
  counterpartyDataMissingMessage,
  counterpartyTypeOf,
  invoiceDateOutOfOrderMessage,
  issuableInvoiceSchema,
  issuerDataMissingMessage,
  lateInvoiceMessage,
  treatmentNotForCounterpartyMessage,
  vatNumberRequiredMessage,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { type DocumentPdfData, Jobs } from '../../common/jobs/index.js';
import { afterIdOfCursor, validationFailedOf } from '../../common/validation/index.js';
import { companiesQueries } from '../companies/index.js';
import { counterpartiesQueries } from '../counterparties/index.js';
import { type IssuedDocument, type IssuedDraft, IssuedDocumentsService, documentsQueries } from '../documents/index.js';
import { FilesService } from '../files/index.js';
import { type InvoicePdfData, renderInvoicePdf } from './invoice-pdf.js';
import {
  type IssuerSnapshot,
  invoicePdfDataOf,
  issuerOf,
  issuerSnapshotSchema,
  partyOf,
  partySnapshotSchema,
} from './invoice-snapshots.js';
import * as repository from './invoicing.repository.js';
import { InvoicingService } from './invoicing.service.js';

// An invoice is a document of kind `invoice` and takes its number from the sequence of the invoices (ADR-0001).
const KIND: DocumentKind = 'invoice';
const SEQUENCE: SequenceKind = 'invoice';
const PDF_MIME = 'application/pdf';

// The name of the PDF of an invoice: „faktura-0000000034.pdf“.
function pdfFileName(number: string): string {
  return `faktura-${number}.pdf`;
}

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: INVOICE_NOT_FOUND_MESSAGE });
}

function wrongFields(fields: FieldError[]): AppError {
  return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
}

function alreadyIssued(document: IssuedDocument): AppError {
  return new AppError({ code: 'ALREADY_ISSUED', status: 409, message: alreadyIssuedMessage(document.number ?? '') });
}

// The status of the contract: the database keeps an issued document as ready, posted or exported.
function statusOf(status: string): IssuedInvoice['status'] {
  if (status === 'draft' || status === 'void') return status;
  return 'issued';
}

function warningsOf(invoice: { issueDate: string; taxEventDate: string }): InvoiceWarning[] {
  const days = lateInvoiceDays(invoice.issueDate, invoice.taxEventDate);
  return days === null ? [] : [{ code: 'LATE_INVOICE', message: lateInvoiceMessage(days) }];
}

// The saved draft as the body of a request: what „Издай“ checks with the schema of the contract.
function inputOf(document: IssuedDocument): SaveIssuedInvoice {
  return {
    counterpartyId: document.counterpartyId,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    currency: INVOICE_CURRENCY,
    bankAccountId: document.bankAccountId,
    note: document.note,
    lines: document.lines.map((line) => ({
      productId: line.productId,
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      vatTreatmentId: line.vatTreatmentId,
    })),
    requestedNumber: document.requestedNumber,
  };
}

// The issued invoices of a company: a draft, „Издай“ and the PDF. The rows are `documents` and
// `document_lines` of module documents, written through IssuedDocumentsService; the numbers are of this module. The
// sums are made here, from the lines, by packages/domain; the web only shows them.
@Injectable()
export class IssuedInvoicesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly jobs: Jobs,
    private readonly documents: IssuedDocumentsService,
    private readonly files: FilesService,
    private readonly invoicing: InvoicingService,
  ) {}

  // GET /companies/{companyId}/issued-invoices: the drafts first, then the issued ones by number, the largest
  // first, 100 a page; `totals` are the sums of the issued invoices of the whole filter.
  async list(
    user: AuthUser,
    companyId: string,
    query: IssuedInvoicesQuery,
  ): Promise<{ items: IssuedInvoiceListItem[]; nextCursor: string | null; totals: documentsQueries.IssuedDocumentsTotals }> {
    const afterId = afterIdOfCursor(query.cursor);
    const filter: documentsQueries.IssuedDocumentsFilter = {
      kind: KIND,
      status: query.status ?? null,
      q: (query.q ?? '').toLocaleLowerCase('bg'),
      from: query.from ?? null,
      to: query.to ?? null,
    };
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rows = await documentsQueries.listIssuedDocuments(tx, filter, { afterId, limit: ISSUED_INVOICES_PAGE_SIZE + 1 });
      const items = rows.slice(0, ISSUED_INVOICES_PAGE_SIZE).map((row) => ({ ...row, status: statusOf(row.status) }));
      const last = items.at(-1);
      return {
        items,
        nextCursor: rows.length > ISSUED_INVOICES_PAGE_SIZE && last !== undefined ? last.id : null,
        totals: await documentsQueries.issuedDocumentsTotals(tx, filter),
      };
    });
  }

  // POST /companies/{companyId}/issued-invoices/preview: the sums of the form, nothing is written.
  async preview(user: AuthUser, companyId: string, input: SaveIssuedInvoice): Promise<InvoicePreview> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const draft = await this.checked(tx, input);
      return {
        lines: draft.lines.map((line) => ({ netCents: line.netCents })),
        netCents: draft.netCents,
        vatCents: draft.vatCents,
        grossCents: draft.grossCents,
        vatBreakdown: await this.vatBreakdown(tx, draft.vatTotals),
        warnings: warningsOf(input),
      };
    });
  }

  // POST /companies/{companyId}/issued-invoices with Idempotency-Key: a draft, saved as it is, without a number.
  async create(user: AuthUser, companyId: string, input: SaveIssuedInvoice, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/issued-invoices`, body: input, companyId, at }, 201, async () => {
        const id = await this.documents.createDraft(tx, await this.checked(tx, input));
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  async get(user: AuthUser, companyId: string, id: string): Promise<IssuedInvoice> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => this.view(tx, await this.found(tx, id)));
  }

  // PATCH /companies/{companyId}/issued-invoices/{invoiceId} with the version the user saw: the whole
  // draft again. An issued invoice is not changed: 409 ALREADY_ISSUED.
  async update(user: AuthUser, companyId: string, id: string, input: UpdateIssuedInvoice): Promise<IssuedInvoice> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const before = await this.found(tx, id, true);
      if (before.status !== 'draft') throw alreadyIssued(before);
      if (before.version !== input.version) throw await this.versionConflict(tx, before);
      if (!(await this.documents.changeDraft(tx, id, input.version, await this.checked(tx, input)))) throw notFound();
      return this.view(tx, await this.found(tx, id));
    });
  }

  // POST /companies/{companyId}/issued-invoices/{invoiceId}/issue with Idempotency-Key: one
  // transaction checks the draft, takes its number under the lock of the sequence (the one written in it, else the next
  // one), writes the snapshots of the two sides and sends the job of the PDF. A check that fails leaves the
  // draft as it was and takes no number.
  async issue(user: AuthUser, companyId: string, id: string, input: IssueInvoice, key: string): Promise<unknown> {
    const at = this.clock.now();
    const action = `POST /companies/${companyId}/issued-invoices/${id}/issue`;
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action, body: input, companyId, at }, 200, async () => {
        // Every issuing of the sequence waits here for the one before it: the order of the dates is checked against
        // the last number, and no other number comes in between (ADR-0001).
        await repository.lockSequence(tx, SEQUENCE);
        const before = await this.found(tx, id, true);
        if (before.status !== 'draft') throw alreadyIssued(before);
        if (before.version !== input.version) throw await this.versionConflict(tx, before);

        const saved = inputOf(before);
        const parsed = issuableInvoiceSchema.safeParse(saved);
        if (!parsed.success) throw validationFailedOf(issuableInvoiceSchema, parsed.error, saved);
        if (saved.issueDate > sofiaDate(at)) {
          throw wrongFields([{ path: 'issueDate', code: 'DATE_IN_FUTURE', message: DATE_IN_FUTURE_MESSAGE }]);
        }
        // The products, the VAT treatments and the sums again, as they are on the day of „Издай“.
        const draft = await this.checked(tx, saved);
        const issuerSnapshot = await this.issuerSnapshot(tx, saved.bankAccountId);
        const counterpartySnapshot = await this.counterpartySnapshot(tx, saved.counterpartyId);
        await this.refuseTreatmentsNotForCounterparty(tx, saved, counterpartySnapshot);

        await this.refuseDateBeforeLast(tx, saved.issueDate);

        if (!(await this.documents.changeDraft(tx, id, before.version, draft))) throw notFound();
        // The number written in the draft, or the next one; the first invoice starts the sequence.
        const number = await this.invoicing.takeIssueNumber(tx, SEQUENCE, saved.requestedNumber);
        await repository.insertIssuedNumber(tx, { id: uuidV7(at.getTime()), kind: SEQUENCE, number, documentId: id, at });
        const issued = await this.documents.markIssued(tx, {
          id,
          version: before.version + 1,
          number,
          vatPeriod: invoiceVatPeriod(saved.issueDate, saved.taxEventDate),
          accountingPeriod: invoiceAccountingPeriod(saved.taxEventDate),
          counterpartySnapshot,
          issuerSnapshot,
        });
        if (!issued) throw notFound();
        // The archive copy of the PDF, only where Storage is set up; nobody waits for it.
        if (this.files.canStore) await this.jobs.enqueueDocumentPdf(tx, id);
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  // GET /companies/{companyId}/issued-invoices/{invoiceId}/pdf: the PDF made now from the snapshots
  // of the issued invoice, so two downloads carry the same data. It is drawn after the transaction: no row is held
  // while the file is drawn.
  async pdf(user: AuthUser, companyId: string, id: string): Promise<IssuedInvoicePdf> {
    const data = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id);
      if (document.issuedAt === null) throw new AppError({ code: 'NOT_ISSUED', status: 409, message: NOT_ISSUED_MESSAGE });
      return this.pdfDataOf(tx, document);
    });
    const bytes = await renderInvoicePdf(data);
    return { fileName: pdfFileName(data.number), contentBase64: Buffer.from(bytes).toString('base64') };
  }

  // The job invoicing.pdf: the archive copy of the PDF of an issued document in Storage (the copy
  // is an archive, the numbering is checked by issued_numbers). A second run for the same document finds the
  // file and does nothing; an api without Storage keeps nothing and does not fail the job.
  async makePdf({ companyId, documentId }: DocumentPdfData): Promise<void> {
    if (!this.files.canStore) return;
    await this.db.withSystemCompanyTx(companyId, async (tx) => {
      const document = await documentsQueries.getIssuedDocument(tx, documentId, true);
      if (document === null || document.issuedAt === null || document.issuedById === null) {
        throw new Error('invoicing.pdf: the company has no such issued document');
      }
      if (document.pdfFileId !== null) return;
      const data = await this.pdfDataOf(tx, document);
      const bytes = await renderInvoicePdf(data);
      const stored = await this.files.storeForJob(
        tx,
        { bytes, mime: PDF_MIME, originalName: pdfFileName(data.number) },
        document.issuedById,
      );
      await this.documents.setPdfFile(tx, documentId, stored.id);
    });
  }

  // What the PDF shows: the snapshots of the two sides, the lines and the sums as they were at „Издай“.
  private async pdfDataOf(tx: CompanyTx | SystemCompanyTx, document: IssuedDocument): Promise<InvoicePdfData> {
    const { issuedAt, number } = document;
    if (issuedAt === null || number === null) throw new Error('the PDF of a document that is not issued');
    return invoicePdfDataOf({ ...document, issuedAt, number }, await this.vatBreakdown(tx, document.vatTotals));
  }

  private async found(tx: CompanyTx, id: string, lock = false): Promise<IssuedDocument> {
    const document = await documentsQueries.getIssuedDocument(tx, id, lock);
    if (document === null || document.kind !== KIND) throw notFound();
    return document;
  }

  private async versionConflict(tx: CompanyTx, current: IssuedDocument): Promise<AppError> {
    return new AppError({
      code: 'VERSION_CONFLICT',
      status: 409,
      message: INVOICE_VERSION_CONFLICT_MESSAGE,
      details: { current: await this.view(tx, current) },
    });
  }

  // The draft as it is written: every record it points to is of the company and may be used (else 400 on its field),
  // and the sums are made from the lines with the rate of each VAT treatment: the value on each line, the VAT once for
  // each treatment (ADR-0006).
  private async checked(tx: CompanyTx, input: SaveIssuedInvoice): Promise<IssuedDraft> {
    const fields: FieldError[] = [];
    if (input.counterpartyId !== null && !(await counterpartiesQueries.exists(tx, input.counterpartyId))) {
      fields.push({ path: 'counterpartyId', code: 'NOT_FOUND', message: NO_SUCH_COUNTERPARTY_MESSAGE });
    }
    if (input.bankAccountId !== null) {
      const account = await companiesQueries.bankAccount(tx, input.bankAccountId);
      if (account === null || account.currency !== INVOICE_CURRENCY) {
        fields.push({ path: 'bankAccountId', code: 'NOT_FOUND', message: NO_SUCH_BANK_ACCOUNT_MESSAGE });
      }
    }
    const productIds = [...new Set(input.lines.flatMap((line) => (line.productId === null ? [] : [line.productId])))];
    const products = productIds.length === 0 ? [] : await documentsQueries.listProductsByIds(tx, productIds);
    const active = new Set(products.filter((product) => product.isActive).map((product) => product.id));
    const allowed = await this.allowedTreatments(tx, input.taxEventDate);
    const rates = new Map(allowed.map((treatment) => [treatment.id, treatment.rateBp]));
    input.lines.forEach((line, index) => {
      if (line.productId !== null && !active.has(line.productId)) {
        fields.push({ path: `lines.${index}.productId`, code: 'NOT_FOUND', message: NO_SUCH_PRODUCT_MESSAGE });
      }
      if (!rates.has(line.vatTreatmentId)) {
        fields.push({ path: `lines.${index}.vatTreatmentId`, code: 'NOT_ALLOWED', message: VAT_TREATMENT_NOT_ALLOWED_MESSAGE });
      }
    });
    if (fields.length > 0) throw wrongFields(fields);

    const lines = input.lines.map((line) => ({ ...line, rateBp: rates.get(line.vatTreatmentId) ?? null }));
    const totals = invoiceTotals(lines);
    return {
      kind: KIND,
      counterpartyId: input.counterpartyId,
      issueDate: input.issueDate,
      taxEventDate: input.taxEventDate,
      dueDate: input.dueDate,
      bankAccountId: input.bankAccountId,
      note: input.note,
      requestedNumber: input.requestedNumber === null ? null : sequenceNumberOf(input.requestedNumber),
      netCents: totals.netCents,
      vatCents: totals.vatCents,
      grossCents: totals.grossCents,
      lines: lines.map((line, index) => ({ ...line, netCents: totals.lines[index]?.netCents ?? 0 })),
      vatTotals: totals.byTreatment,
    };
  }

  // The treatments an invoice of this company may carry on the date of its tax event: a company that is not registered
  // for VAT that day has only the one for it.
  private async allowedTreatments(tx: CompanyTx, taxEventDate: string): Promise<documentsQueries.VatTreatmentVersion[]> {
    const registration = await companiesQueries.vatRegistration(tx);
    return documentsQueries.listSalesTreatments(tx, {
      documentKind: KIND,
      date: taxEventDate,
      vatRegistered: registration !== null && isVatRegisteredOn(registration, taxEventDate),
    });
  }

  // „Издай“ stops at a line whose VAT is not for the counterparty: an intra-community supply or a reverse charge to
  // one without a VAT number, or a treatment that is not for its kind (treatmentProblems of packages/domain). Each is
  // said under the VAT of its line.
  private async refuseTreatmentsNotForCounterparty(
    tx: CompanyTx,
    invoice: SaveIssuedInvoice,
    counterparty: counterpartiesQueries.CounterpartySnapshot,
  ): Promise<void> {
    const problems = treatmentProblems(
      invoice.lines.map((line) => line.vatTreatmentId),
      await this.allowedTreatments(tx, invoice.taxEventDate),
      { type: counterpartyTypeOf(counterparty), vatNumber: counterparty.vatNumber },
    );
    if (problems.length === 0) return;
    throw wrongFields(
      problems.map(({ line, code, treatment }) => ({
        path: `lines.${line}.vatTreatmentId`,
        code,
        message: code === 'VAT_NUMBER_REQUIRED' ? vatNumberRequiredMessage(treatment.title) : treatmentNotForCounterpartyMessage(treatment.title),
      })),
    );
  }

  // The date of issue is not before the date of the last number of the sequence. A number that came
  // from elsewhere has no document here and so no date to compare with.
  private async refuseDateBeforeLast(tx: CompanyTx, issueDate: string): Promise<void> {
    const last = await repository.findLargestIssued(tx, SEQUENCE);
    if (last === null || last.documentId === null) return;
    const lastDate = await documentsQueries.getIssueDate(tx, last.documentId);
    if (lastDate === null || issueDate >= lastDate) return;
    throw new AppError({
      code: 'INVOICE_DATE_OUT_OF_ORDER',
      status: 422,
      message: invoiceDateOutOfOrderMessage(last.number, lastDate),
    });
  }

  // The company as it is now, with the bank account of the invoice: what an issued invoice keeps of its issuer.
  // `strict`: a company without the data an invoice carries (ЗДДС чл. 114) is 422 ISSUER_DATA_MISSING.
  private async issuerSnapshot(tx: CompanyTx, bankAccountId: string | null, strict = true): Promise<IssuerSnapshot> {
    const company = await companiesQueries.issuer(tx);
    if (company === null) throw notFound();
    if (strict) {
      const missingFields = missingIssuerInvoiceData(company);
      if (missingFields.length > 0) {
        throw new AppError({
          code: 'ISSUER_DATA_MISSING',
          status: 422,
          message: issuerDataMissingMessage(missingFields),
          details: { missingFields },
        });
      }
    }
    const account = bankAccountId === null ? null : await companiesQueries.bankAccount(tx, bankAccountId);
    return {
      name: company.name ?? '',
      eik: company.eik,
      vatNumber: company.vatNumber,
      street: company.street,
      streetNumber: company.streetNumber,
      postalCode: company.postalCode,
      city: company.city,
      country: company.country,
      iban: account?.iban ?? null,
      bankName: account?.bankName ?? null,
    };
  }

  // The counterparty as it is now: what an issued invoice keeps of its recipient. One without a name or
  // an address is 422 COUNTERPARTY_DATA_MISSING.
  private async counterpartySnapshot(
    tx: CompanyTx,
    counterpartyId: string | null,
  ): Promise<counterpartiesQueries.CounterpartySnapshot> {
    const counterparty = counterpartyId === null ? null : await counterpartiesQueries.getForSnapshot(tx, counterpartyId);
    if (counterparty === null) {
      throw wrongFields([{ path: 'counterpartyId', code: 'NOT_FOUND', message: NO_SUCH_COUNTERPARTY_MESSAGE }]);
    }
    const missingFields = missingRecipientInvoiceData(counterparty);
    if (missingFields.length > 0) {
      throw new AppError({
        code: 'COUNTERPARTY_DATA_MISSING',
        status: 422,
        message: counterpartyDataMissingMessage(missingFields),
        details: { counterpartyId: counterparty.id, missingFields },
      });
    }
    return counterparty;
  }

  // The base and the VAT of each VAT treatment with its title and its ground, in the order the treatments first appear.
  private async vatBreakdown(
    tx: CompanyTx | SystemCompanyTx,
    vatTotals: readonly documentsQueries.DocumentVatTotalRow[],
  ): Promise<InvoiceVatRow[]> {
    const rows: InvoiceVatRow[] = [];
    for (const sums of vatTotals) {
      const treatment = await documentsQueries.getVatTreatment(tx, sums.vatTreatmentId);
      rows.push({
        vatTreatmentId: sums.vatTreatmentId,
        title: treatment?.title ?? '',
        vatRateBp: sums.rateBp,
        legalBasis: treatment?.legalBasis ?? null,
        netCents: sums.netCents,
        vatCents: sums.vatCents,
      });
    }
    return rows;
  }

  // The invoice of an answer. The two sides of a draft are as they are now; of an issued invoice, its snapshots.
  private async view(tx: CompanyTx, document: IssuedDocument): Promise<IssuedInvoice> {
    const issued = document.issuedAt !== null;
    const counterparty = issued
      ? partySnapshotSchema.parse(document.counterpartySnapshot)
      : document.counterpartyId === null
        ? null
        : await counterpartiesQueries.getForSnapshot(tx, document.counterpartyId);
    const issuer = issued
      ? issuerSnapshotSchema.parse(document.issuerSnapshot)
      : await this.issuerSnapshot(tx, document.bankAccountId, false);
    return {
      id: document.id,
      status: statusOf(document.status),
      number: document.number,
      requestedNumber: document.requestedNumber,
      counterpartyId: document.counterpartyId,
      counterparty: counterparty === null ? null : partyOf(counterparty),
      issuer: issuerOf(issuer),
      issueDate: document.issueDate,
      taxEventDate: document.taxEventDate,
      dueDate: document.dueDate,
      currency: INVOICE_CURRENCY,
      bankAccountId: document.bankAccountId,
      note: document.note,
      lines: document.lines.map((line) => ({
        productId: line.productId,
        description: line.description,
        unitCode: line.unitCode,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        vatTreatmentId: line.vatTreatmentId,
        vatRateBp: line.rateBp,
        netCents: line.netCents,
      })),
      totals: { netCents: document.netCents, vatCents: document.vatCents, grossCents: document.grossCents },
      vatBreakdown: await this.vatBreakdown(tx, document.vatTotals),
      warnings: warningsOf(document),
      vatPeriod: document.vatPeriod,
      issuedAt: document.issuedAt?.toISOString() ?? null,
      issuedBy:
        document.issuedById === null || document.issuedByName === null
          ? null
          : { id: document.issuedById, name: document.issuedByName },
      version: document.version,
    };
  }
}
