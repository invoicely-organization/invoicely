import { Injectable } from '@nestjs/common';
import type { CompanyTx } from '../../common/db/index.js';

// Whether a company has records: a document, a journal entry or a settlement. With a record its start date is locked
// so the books that start on it do not change. No module asks yet, so the answer is always "no": documents, journal
// entries and settlements add their question here, through the queries of their module.
@Injectable()
export class CompanyRecords {
  exist(tx: CompanyTx): Promise<boolean> {
    void tx;
    return Promise.resolve(false);
  }
}
