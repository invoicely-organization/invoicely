import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The transaction of a user of the company, or of a job of the system for it (INV-219: the PDF of an issued document).
type FilesTx = CompanyTx | SystemCompanyTx;

// The queries of module files on its table files (INV-125; ADR-003 §6; ADR-011), private to the module. RLS shows the
// rows of the company of the transaction only, and only to a user with an access to it; every query also names the
// company (ADR-002 §5). A row is added and read, never changed or deleted.

// A file as the other modules get it: where it is in the storage and what it is.
export interface StoredFile {
  readonly id: string;
  readonly storagePath: string;
  readonly sha256: string;
  readonly mime: string;
  // In bytes.
  readonly size: number;
  readonly originalName: string;
}

// `size` is a bigint in the database; a file is far below the 2^53 bytes a number holds exactly.
const COLUMNS = `f.id::text as id, f.storage_path as "storagePath", f.sha256, f.mime, f.size::float8 as size,
    f.original_name as "originalName"`;

export async function findFile(tx: FilesTx, id: string): Promise<StoredFile | null> {
  const rows = await tx.query<StoredFile>(`select ${COLUMNS} from app.files f where f.company_id = $1 and f.id = $2`, [tx.companyId, id]);
  return rows[0] ?? null;
}

export async function findFileBySha256(tx: FilesTx, sha256: string): Promise<StoredFile | null> {
  const rows = await tx.query<StoredFile>(`select ${COLUMNS} from app.files f where f.company_id = $1 and f.sha256 = $2`, [tx.companyId, sha256]);
  return rows[0] ?? null;
}

// Adds the row of a file; null when the company already has these bytes (UNIQUE (company_id, sha256)): of two stores
// of one file at the same time the second waits here for the first and adds nothing (INV-125 К2). `createdBy` is the
// user of the transaction, or the one a job works for.
export async function insertFile(
  tx: FilesTx,
  file: StoredFile & { readonly at: Date; readonly createdBy: string },
): Promise<StoredFile | null> {
  const rows = await tx.query<StoredFile>(
    `insert into app.files as f (id, created_at, created_by, company_id, storage_path, sha256, mime, size, original_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (company_id, sha256) do nothing
     returning ${COLUMNS}`,
    [file.id, file.at, file.createdBy, tx.companyId, file.storagePath, file.sha256, file.mime, file.size, file.originalName],
  );
  return rows[0] ?? null;
}
