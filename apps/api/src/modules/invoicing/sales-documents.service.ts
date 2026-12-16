import { Injectable } from '@nestjs/common';
import { voidNumber } from '@invoicely/domain/numbering';
import { issuedEurCents, owedEurCents, paymentOf, registerRows, showsGaps } from '@invoicely/domain/register';
import {
  type DocumentKind,
  type IssuedInvoice,
  type Owed,
  SALES_DOCUMENTS_PAGE_SIZE,
  SALES_DOCUMENT_NOT_FOUND_MESSAGE,
  type SalesDocumentKindFilter,
  type SalesDocumentPayment,
  type SalesDocumentsQuery,
  type SalesRegister,
  type SequenceKind,
  type VoidNumber,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { afterIdOfCursor } from '../../common/validation/index.js';
import { type IssuedDocument, IssuedDocumentsService, documentsQueries } from '../documents/index.js';
import * as repository from './invoicing.repository.js';
import { IssuedInvoicesService, statusOf } from './issued-invoices.service.js';

// The sequence of the invoices and the notes, the only one with gaps (ADR-0001).
const SEQUENCE: SequenceKind = 'invoice';
const SEQUENCE_DOCUMENT_KINDS: readonly DocumentKind[] = ['invoice', 'debit_note', 'credit_note'];

// The kinds of documents of each filter by kind of the register.
const KINDS_OF: Readonly<Record<SalesDocumentKindFilter, readonly DocumentKind[]>> = {
  invoice: ['invoice'],
  notes: ['credit_note', 'debit_note'],
  proforma: ['proforma'],
};

// The same refusal for a document the company does not have and for one of another company: RLS shows neither.
function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: SALES_DOCUMENT_NOT_FOUND_MESSAGE });
}

// The sales documents of a company: the register, one document, „Платена“ and „Анулирай номера“. Every decision is a
// rule of packages/domain (register, numbering); here the documents are read and the answer of the rule is written,
// through IssuedDocumentsService (ADR-0004). The audit trail of every change is written by the triggers of the tables.
@Injectable()
export class SalesDocumentsService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly documents: IssuedDocumentsService,
    private readonly invoices: IssuedInvoicesService,
  ) {}

  // GET /companies/{companyId}/sales-documents: a page of the register with its gaps in their place, and the sum of
  // what was issued in each of its months, of the whole filter.
  async register(user: AuthUser, companyId: string, query: SalesDocumentsQuery): Promise<SalesRegister> {
    const afterId = afterIdOfCursor(query.cursor);
    const q = (query.q ?? '').toLocaleLowerCase('bg');
    const kind = query.kind ?? null;
    const state = query.state ?? null;
    const filter: documentsQueries.SalesDocumentsFilter = { kinds: kind === null ? null : KINDS_OF[kind], state, q };
    const today = sofiaDate(this.clock.now());
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const read = await documentsQueries.listSalesDocuments(tx, filter, { afterId, limit: SALES_DOCUMENTS_PAGE_SIZE + 1 });
      const page = read.slice(0, SALES_DOCUMENTS_PAGE_SIZE).map((row) => ({ ...row, status: statusOf(row.status) }));
      const rows = registerRows(page, { today, gaps: showsGaps({ q, kind, state }) });
      const months = [...new Set(rows.map((row) => row.month))];
      const sums = await documentsQueries.salesMonthSums(tx, filter, months);
      return {
        items: rows.map((row) =>
          row.type === 'gap'
            ? { type: 'gap', from: row.from, to: row.to }
            : {
                type: 'document',
                id: row.document.id,
                kind: row.document.kind,
                number: row.document.number,
                issueDate: row.document.issueDate,
                counterpartyName: row.document.counterpartyName,
                state: row.state,
                currency: row.document.currency,
                grossCents: row.grossCents,
              },
        ),
        nextCursor: read.length > SALES_DOCUMENTS_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
        months: months.map((month) => ({
          month,
          issuedEurCents: issuedEurCents(sums.filter((sum) => sum.month === month).map((sum) => ({ ...sum, status: statusOf(sum.status) }))),
        })),
        documentCount: await documentsQueries.salesDocumentCount(tx),
      };
    });
  }

  // GET /companies/{companyId}/owed: „дължи“ of every counterparty with a sum other than zero, by the rule of the
  // register over its unpaid documents.
  async owed(user: AuthUser, companyId: string): Promise<Owed> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const sums = await documentsQueries.unpaidSumsByCounterparty(tx);
      const items = [...new Set(sums.map((sum) => sum.counterpartyId))].map((counterpartyId) => ({
        counterpartyId,
        owedEurCents: owedEurCents(
          sums.filter((sum) => sum.counterpartyId === counterpartyId).map((sum) => ({ ...sum, status: statusOf(sum.status), paidOn: null })),
        ),
      }));
      return { items: items.filter((item) => item.owedEurCents !== 0) };
    });
  }

  // GET /companies/{companyId}/sales-documents/{documentId}.
  async get(user: AuthUser, companyId: string, id: string): Promise<IssuedInvoice> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => this.invoices.view(tx, await this.found(tx, id)));
  }

  // PUT /companies/{companyId}/sales-documents/{documentId}/payment: „Платена“ with today's day in Sofia, or
  // „Неплатена“. Only an issued document; said twice it is the same payment.
  async setPayment(user: AuthUser, companyId: string, id: string, input: SalesDocumentPayment): Promise<IssuedInvoice> {
    const today = sofiaDate(this.clock.now());
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id, true);
      const change = paymentOf({ status: statusOf(document.status) }, input.paid, today);
      if (!change.ok) throw new AppError({ code: change.code, status: change.code === 'NOT_ISSUED' ? 409 : 422, message: change.message });
      // A document already paid keeps the day it was paid.
      const paidOn = change.paidOn !== null && document.paidOn !== null ? document.paidOn : change.paidOn;
      if (paidOn !== document.paidOn && !(await this.documents.setPayment(tx, id, paidOn))) throw notFound();
      return this.invoices.view(tx, await this.found(tx, id));
    });
  }

  // POST /companies/{companyId}/sales-documents/void-number with Idempotency-Key: „Анулирай номера“ of a gap of the
  // sequence of the invoices, under the lock of the sequence: a void invoice with that number, and the number among
  // the issued ones as void, with the reason, who and when (ADR-0001).
  async voidNumber(user: AuthUser, companyId: string, input: VoidNumber, key: string): Promise<unknown> {
    const at = this.clock.now();
    const action = `POST /companies/${companyId}/sales-documents/void-number`;
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action, body: input, companyId, at }, 201, async () => {
        await repository.lockSequence(tx, SEQUENCE);
        const taken = await documentsQueries.sequenceNumbers(tx, {
          kinds: SEQUENCE_DOCUMENT_KINDS,
          exceptId: null,
          issuedOnly: false,
          around: input.number,
        });
        const voiding = voidNumber({ number: input.number, taken: taken.map((other) => other.number), today: sofiaDate(at) });
        if (!voiding.ok) throw new AppError({ code: voiding.code, status: 422, message: voiding.message });
        const { document } = voiding;
        const id = await this.documents.createVoidedNumber(tx, {
          kind: document.kind,
          number: document.number,
          issueDate: document.issueDate,
          voidReason: document.voidReason,
        });
        await repository.insertVoidedNumber(tx, {
          id: uuidV7(at.getTime()),
          sequenceId: uuidV7(at.getTime()),
          kind: SEQUENCE,
          number: document.number,
          documentId: id,
          reason: document.voidReason,
          at,
        });
        return this.invoices.view(tx, await this.found(tx, id));
      }),
    );
  }

  private async found(tx: CompanyTx, id: string, lock = false): Promise<IssuedDocument> {
    const document = await documentsQueries.getIssuedDocument(tx, id, lock);
    if (document === null) throw notFound();
    return document;
  }
}
