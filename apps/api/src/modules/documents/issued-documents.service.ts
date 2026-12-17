import { Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { findDocumentKind } from './documents.repository.js';
import * as repository from './issued-documents.repository.js';

// A draft of a document the company issues, as module invoicing gives it: checked, with the value of every line and the
// base and the VAT of every VAT treatment, in the order the treatments first appear on the lines.
export interface IssuedDraft extends Omit<repository.DraftFields, 'docTypeCode'> {
  readonly lines: readonly repository.IssuedDocumentLineRow[];
  readonly vatTotals: readonly repository.DocumentVatTotalRow[];
}

export type IssuedMark = Omit<repository.IssuedFields, 'at'>;

export type VoidedNumber = Omit<repository.VoidedNumberFields, 'id' | 'at' | 'docTypeCode'>;

// The documents a company issues: the only writer of `documents`, `document_lines` and `document_vat_totals`
// (ADR-0004). Module invoicing decides what is written (the checks, the sums, the number); every method works in the
// transaction of its caller, so a draft, its lines, its number and its job are one change.
@Injectable()
export class IssuedDocumentsService {
  constructor(private readonly clock: Clock) {}

  // A new draft with its lines; its id.
  async createDraft(tx: CompanyTx, draft: IssuedDraft): Promise<string> {
    const at = this.clock.now();
    const id = uuidV7(at.getTime());
    await repository.insertDraft(tx, { ...draft, id, at, docTypeCode: await this.docTypeCode(tx, draft) });
    await repository.replaceLines(tx, id, this.withIds(draft.lines, at), at);
    await repository.replaceVatTotals(tx, id, this.withIds(draft.vatTotals, at), at);
    return id;
  }

  // Writes the draft `id` and its lines again; false when it is not a draft at `version` any more.
  async changeDraft(tx: CompanyTx, id: string, version: number, draft: IssuedDraft): Promise<boolean> {
    const at = this.clock.now();
    const changed = await repository.updateDraft(tx, { ...draft, id, version, at, docTypeCode: await this.docTypeCode(tx, draft) });
    if (changed) {
      await repository.replaceLines(tx, id, this.withIds(draft.lines, at), at);
      await repository.replaceVatTotals(tx, id, this.withIds(draft.vatTotals, at), at);
    }
    return changed;
  }

  // „Изтрий“: the draft goes with its lines; false when the company has no such draft.
  async deleteDraft(tx: CompanyTx, id: string): Promise<boolean> {
    return repository.deleteDraft(tx, id);
  }

  // „Издай“: the number, the months and the snapshots of the two sides on the draft; false when it is not a draft at
  // `version` any more.
  async markIssued(tx: CompanyTx, issued: IssuedMark): Promise<boolean> {
    return repository.markIssued(tx, { ...issued, at: this.clock.now() });
  }

  // „Платена“ and „Неплатена“: the day an issued document was paid, or none; false when the company has no such
  // issued document.
  async setPayment(tx: CompanyTx, id: string, paidOn: string | null): Promise<boolean> {
    return repository.setPaidOn(tx, id, paidOn, this.clock.now());
  }

  // „Анулирай“: the issued document is void from the moment `at`, with its reason; false when the company has no
  // such issued document that is not void yet. The moment is the caller's: the number of the document is made void
  // with the same one.
  async markVoid(tx: CompanyTx, id: string, reason: string, at: Date): Promise<boolean> {
    return repository.markVoid(tx, id, reason, at);
  }

  // The void invoice that fills a gap of the sequence, as the rule of the numbering gives it, with the snapshot of its
  // issuer, void from the moment `at`, the one its number is written with; its id.
  async createVoidedNumber(tx: CompanyTx, document: VoidedNumber, at: Date): Promise<string> {
    const id = uuidV7(at.getTime());
    const docTypeCode = (await findDocumentKind(tx, document.kind, document.issueDate))?.napDocTypeCode ?? null;
    await repository.insertVoidedNumber(tx, { ...document, id, at, docTypeCode });
    return id;
  }

  // The PDF of an issued document, written by its job; false when the document has one already.
  async setPdfFile(tx: SystemCompanyTx, documentId: string, fileId: string): Promise<boolean> {
    return repository.setPdfFile(tx, documentId, fileId, this.clock.now());
  }

  // The code of the kind in the VAT journals, in the version in force on the date of the tax event.
  private async docTypeCode(tx: CompanyTx, draft: IssuedDraft): Promise<string | null> {
    return (await findDocumentKind(tx, draft.kind, draft.taxEventDate))?.napDocTypeCode ?? null;
  }

  private withIds<T>(rows: readonly T[], at: Date): (T & { id: string })[] {
    return rows.map((row) => ({ ...row, id: uuidV7(at.getTime()) }));
  }
}
