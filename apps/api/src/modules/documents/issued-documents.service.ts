import { Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { findDocumentKind } from './documents.repository.js';
import * as repository from './issued-documents.repository.js';

// A draft of a document the company issues, as module invoicing gives it: checked, with the sums of every line.
export interface IssuedDraft extends Omit<repository.DraftFields, 'docTypeCode'> {
  readonly lines: readonly repository.IssuedDocumentLineRow[];
}

export type IssuedMark = Omit<repository.IssuedFields, 'at'>;

// The documents a company issues (INV-219; ADR-003 §7; ADR-009): the only writer of `documents` and `document_lines`
// (ADR-011). Module invoicing decides what is written (the checks, the sums, the number); every method works in the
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
    return id;
  }

  // Writes the draft `id` and its lines again; false when it is not a draft at `version` any more.
  async changeDraft(tx: CompanyTx, id: string, version: number, draft: IssuedDraft): Promise<boolean> {
    const at = this.clock.now();
    const changed = await repository.updateDraft(tx, { ...draft, id, version, at, docTypeCode: await this.docTypeCode(tx, draft) });
    if (changed) await repository.replaceLines(tx, id, this.withIds(draft.lines, at), at);
    return changed;
  }

  // „Издай“: the number, the months and the snapshots of the two sides on the draft; false when it is not a draft at
  // `version` any more.
  async markIssued(tx: CompanyTx, issued: IssuedMark): Promise<boolean> {
    return repository.markIssued(tx, { ...issued, at: this.clock.now() });
  }

  // The PDF of an issued document, written by its job; false when the document has one already.
  async setPdfFile(tx: SystemCompanyTx, documentId: string, fileId: string): Promise<boolean> {
    return repository.setPdfFile(tx, documentId, fileId, this.clock.now());
  }

  // The code of the kind in the VAT journals, in the version in force on the date of the tax event (ADR-006 §3).
  private async docTypeCode(tx: CompanyTx, draft: IssuedDraft): Promise<string | null> {
    return (await findDocumentKind(tx, draft.kind, draft.taxEventDate))?.napDocTypeCode ?? null;
  }

  private withIds(lines: readonly repository.IssuedDocumentLineRow[], at: Date): (repository.IssuedDocumentLineRow & { id: string })[] {
    return lines.map((line) => ({ ...line, id: uuidV7(at.getTime()) }));
  }
}
