import type { CompanyTx } from '../../common/db/index.js';
import { type StoredFile, findFile } from './files.repository.js';

// The read-only queries of module files for other modules (ADR-0004): ready objects, not rows of its table. The company
// is the one of the transaction.

// The file `fileId` of the company; null when the company has no such file.
export async function get(tx: CompanyTx, fileId: string): Promise<StoredFile | null> {
  return findFile(tx, fileId);
}
