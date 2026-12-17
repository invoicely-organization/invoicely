import { type CompanyTx, type SystemCompanyTx, isForeignKeyViolation } from '../../common/db/index.js';

// The transaction of a user of the company, or of a job of the system for it (the PDF of an issued document).
type FilesTx = CompanyTx | SystemCompanyTx;

// The queries of module files on its table files, private to the module. RLS shows the
// rows of the company of the transaction only, and only to a user with an access to it; every query also names the
// company. A row is added and read, never changed; a file nothing points to may be deleted, with its pages.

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

export async function findFiles(tx: FilesTx, ids: readonly string[]): Promise<StoredFile[]> {
  if (ids.length === 0) return [];
  return tx.query<StoredFile>(`select ${COLUMNS} from app.files f where f.company_id = $1 and f.id = any($2::uuid[])`, [tx.companyId, ids]);
}

export async function findFileBySha256(tx: FilesTx, sha256: string): Promise<StoredFile | null> {
  const rows = await tx.query<StoredFile>(`select ${COLUMNS} from app.files f where f.company_id = $1 and f.sha256 = $2`, [tx.companyId, sha256]);
  return rows[0] ?? null;
}

// Adds the row of a file; null when the company already has these bytes (UNIQUE (company_id, sha256)): of two stores
// of one file at the same time the second waits here for the first and adds nothing. `createdBy` is the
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

// A page of a file as an image: the image is a file of its own.
export interface StoredFilePage {
  readonly fileId: string;
  readonly pageNumber: number;
  // How many pages the file has; only the first ones have an image.
  readonly pageCount: number;
  readonly width: number;
  readonly height: number;
  readonly image: StoredFile;
}

interface PageRow extends StoredFile {
  readonly fileId: string;
  readonly pageNumber: number;
  readonly pageCount: number;
  readonly width: number;
  readonly height: number;
}

function pageOf({ fileId, pageNumber, pageCount, width, height, ...image }: PageRow): StoredFilePage {
  return { fileId, pageNumber, pageCount, width, height, image };
}

const PAGE_COLUMNS = `p.file_id::text as "fileId", p.page_number as "pageNumber", p.page_count as "pageCount", p.width, p.height, ${COLUMNS}`;

// The pages of the files `fileIds`, by file and page; with `firstOnly` only page 1 of each.
export async function findPages(tx: FilesTx, fileIds: readonly string[], firstOnly: boolean): Promise<StoredFilePage[]> {
  if (fileIds.length === 0) return [];
  const rows = await tx.query<PageRow>(
    `select ${PAGE_COLUMNS}
       from app.file_pages p join app.files f on f.company_id = p.company_id and f.id = p.image_file_id
      where p.company_id = $1 and p.file_id = any($2::uuid[]) and ($3::boolean is false or p.page_number = 1)
      order by p.file_id, p.page_number`,
    [tx.companyId, fileIds, firstOnly],
  );
  return rows.map(pageOf);
}

// Adds a page of a file; a page that is already there stays as it is (a job that runs again).
export async function insertPage(
  tx: FilesTx,
  page: { readonly id: string; readonly at: Date; readonly createdBy: string; readonly fileId: string; readonly pageNumber: number; readonly pageCount: number; readonly imageFileId: string; readonly width: number; readonly height: number },
): Promise<void> {
  await tx.query(
    `insert into app.file_pages (id, created_at, created_by, company_id, file_id, page_number, page_count, image_file_id, width, height)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (file_id, page_number) do nothing`,
    [page.id, page.at, page.createdBy, tx.companyId, page.fileId, page.pageNumber, page.pageCount, page.imageFileId, page.width, page.height],
  );
}

// Deletes the file `id` when nothing points to it: true when its row is gone. A document or a page of another file
// that still points to it is a violation of a foreign key (SQLSTATE 23503): the savepoint takes the delete back and
// the file stays.
async function deleteUnused(tx: CompanyTx, sql: string, values: readonly unknown[]): Promise<boolean> {
  await tx.query('savepoint delete_file');
  try {
    const rows = await tx.query(sql, values);
    await tx.query('release savepoint delete_file');
    return rows.length > 0;
  } catch (error) {
    await tx.query('rollback to savepoint delete_file');
    if (isForeignKeyViolation(error)) return false;
    throw error;
  }
}

// The file with its own pages (the rows of the pages, not their images).
export async function deleteFileWithPages(tx: CompanyTx, id: string): Promise<boolean> {
  return deleteUnused(
    tx,
    `with pages as (delete from app.file_pages p where p.company_id = $1 and p.file_id = $2)
     delete from app.files f where f.company_id = $1 and f.id = $2 returning f.id`,
    [tx.companyId, id],
  );
}

export async function deleteFile(tx: CompanyTx, id: string): Promise<boolean> {
  return deleteUnused(tx, 'delete from app.files f where f.company_id = $1 and f.id = $2 returning f.id', [tx.companyId, id]);
}
