import { Injectable } from '@nestjs/common';
import type { CompanyTx } from '../../common/db/index.js';

// Whether a company has records: a document, a journal entry or a settlement. With a record its start date is locked
// (ADR-005 §1; ADR-002 §9; INV-83 К8). M1 has no table of records yet, so the answer is always "no": the tasks that
// bring documents (M3), journal entries (M2) and settlements (M6) add their question here, through the queries of
// their module.
@Injectable()
export class CompanyRecords {
  exist(tx: CompanyTx): Promise<boolean> {
    void tx;
    return Promise.resolve(false);
  }
}
