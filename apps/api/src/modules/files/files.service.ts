import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { FileDownloadUrl } from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { fileNotFound } from './files.errors.js';
import * as repository from './files.repository.js';
import type { StoredFile, StoredFilePage } from './files.repository.js';
import { FILE_STORAGE, type FileStorage, SIGNED_URL_SECONDS } from './files.storage.js';

// What another module gives to keep a file.
export interface FileToStore {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly originalName: string;
}

// A page of a file to keep as an image.
export interface PageToStore {
  readonly pageNumber: number;
  readonly pageCount: number;
  // The image: its bytes and their type, and its size in pixels.
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

// The files of a company: the only writer of `files` and `file_pages` (ADR-0004) and the only user of the storage.
@Injectable()
export class FilesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  // Whether files can be kept: false when the api has no access to Storage.
  get canStore(): boolean {
    return this.storage.configured;
  }

  // Keeps a file of the company of `tx`: the bytes in the storage under "{companyId}/{sha256}", the row in the
  // transaction of the caller. The same bytes a second time give the first record. The bytes go first: when the
  // storage fails, no row is written; when the transaction is rolled back after it, the bytes stay in the storage
  // without a row, and the next store of the same file finds them under the same path.
  async store(tx: CompanyTx, file: FileToStore): Promise<StoredFile> {
    return this.keep(tx, file, tx.userId);
  }

  // The same for a job of the system, which has no user (the PDF of an issued document): `createdBy` is the
  // user the job works for, the one who issued the document.
  async storeForJob(tx: SystemCompanyTx, file: FileToStore, createdBy: string): Promise<StoredFile> {
    return this.keep(tx, file, createdBy);
  }

  private async keep(tx: CompanyTx | SystemCompanyTx, file: FileToStore, createdBy: string): Promise<StoredFile> {
    const sha256 = createHash('sha256').update(file.bytes).digest('hex');
    const known = await repository.findFileBySha256(tx, sha256);
    if (known !== null) return known;
    const storagePath = `${tx.companyId}/${sha256}`;
    await this.storage.put(storagePath, file.bytes, file.mime);
    const at = this.clock.now();
    const added = await repository.insertFile(tx, {
      id: uuidV7(at.getTime()),
      at,
      createdBy,
      storagePath,
      sha256,
      mime: file.mime,
      size: file.bytes.byteLength,
      originalName: file.originalName,
    });
    if (added !== null) return added;
    // Another transaction stored the same file while this one was writing the bytes.
    const first = await repository.findFileBySha256(tx, sha256);
    if (first === null) throw new Error('A file with the same sha256 exists, yet its row is not visible to the transaction');
    return first;
  }

  // GET /companies/{companyId}/files/{fileId}/download-url: a signed address of the file, valid for 5 minutes. A
  // file of another company is not found. The storage is asked after the transaction: it is a network call.
  async downloadUrl(user: AuthUser, companyId: string, fileId: string, apiOrigin: string): Promise<FileDownloadUrl> {
    const file = await this.db.withCompanyTx({ userId: user.id, companyId }, (tx) => repository.findFile(tx, fileId));
    if (file === null) throw fileNotFound();
    return this.signedUrlOf(file, apiOrigin);
  }

  // A signed address of a file its owner module has already read in its own transaction (the PDF of an issued
  // invoice), valid for 5 minutes.
  async signedUrlOf(file: Pick<StoredFile, 'storagePath'>, apiOrigin: string): Promise<FileDownloadUrl> {
    const expiresAt = new Date(this.clock.now().getTime() + SIGNED_URL_SECONDS * 1000);
    const url = await this.storage.signedUrl(file.storagePath, { expiresAt, apiOrigin });
    return { url, expiresAt: expiresAt.toISOString() };
  }

  // Signed addresses of many files with one question to the storage, in the order of `files`.
  async signedUrlsOf(files: readonly Pick<StoredFile, 'storagePath'>[], apiOrigin: string): Promise<FileDownloadUrl[]> {
    if (files.length === 0) return [];
    const expiresAt = new Date(this.clock.now().getTime() + SIGNED_URL_SECONDS * 1000);
    const urls = await this.storage.signedUrls(files.map((file) => file.storagePath), { expiresAt, apiOrigin });
    return urls.map((url) => ({ url, expiresAt: expiresAt.toISOString() }));
  }

  // The bytes of a file its owner module has already read the row of, for a job that works on the file (the scan of
  // an expense). Outside a transaction: it is a network call.
  async contentOf(file: Pick<StoredFile, 'storagePath'>): Promise<Uint8Array> {
    return this.storage.get(file.storagePath);
  }

  // The pages of a file as images, in order; none until a job has made them.
  async pagesOf(tx: CompanyTx | SystemCompanyTx, fileId: string): Promise<StoredFilePage[]> {
    return repository.findPages(tx, [fileId]);
  }

  // The pages of each of the files `fileIds`, each file's in order: a list shows of every expense the first page that
  // is its own.
  async pagesOfFiles(tx: CompanyTx | SystemCompanyTx, fileIds: readonly string[]): Promise<StoredFilePage[]> {
    return repository.findPages(tx, fileIds);
  }

  // Keeps the pages of the file `fileId` as images, each a file of its own, in a job of the system; `createdBy` is
  // the user who uploaded the file. A page that is already kept stays as it is.
  async storePagesForJob(tx: SystemCompanyTx, fileId: string, pages: readonly PageToStore[], createdBy: string): Promise<void> {
    await this.keepPages(tx, fileId, pages, createdBy);
  }

  // The same for a user: the pages of a file that comes from another company of his with its expense, so its images are
  // not made again.
  async storePages(tx: CompanyTx, fileId: string, pages: readonly PageToStore[]): Promise<void> {
    await this.keepPages(tx, fileId, pages, tx.userId);
  }

  private async keepPages(tx: CompanyTx | SystemCompanyTx, fileId: string, pages: readonly PageToStore[], createdBy: string): Promise<void> {
    for (const page of pages) {
      const image = await this.keep(tx, { bytes: page.bytes, mime: page.mime, originalName: `page-${page.pageNumber}` }, createdBy);
      const at = this.clock.now();
      await repository.insertPage(tx, {
        id: uuidV7(at.getTime()),
        at,
        createdBy,
        fileId,
        pageNumber: page.pageNumber,
        pageCount: page.pageCount,
        imageFileId: image.id,
        width: page.width,
        height: page.height,
      });
    }
  }

  // Deletes the file `fileId` of the company and the images of its pages, when no document points to it: true when it
  // is gone. A file that a document still points to stays, with its pages, and so does an image that something else
  // points to (the foreign keys decide, not this code). Called after the document that pointed to the file is deleted
  // and committed: the rows go in one transaction, the bytes after it, so a failure leaves at most bytes without a row,
  // which the next store of the same file finds under the same path.
  async deleteIfUnused(user: AuthUser, companyId: string, fileId: string): Promise<boolean> {
    const removed = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const file = await repository.findFile(tx, fileId);
      if (file === null) return null;
      const pages = await repository.findPages(tx, [fileId]);
      if (!(await repository.deleteFileWithPages(tx, fileId))) return null;
      const paths = [file.storagePath];
      for (const { image } of pages) {
        if (image.id !== fileId && (await repository.deleteFile(tx, image.id))) paths.push(image.storagePath);
      }
      return paths;
    });
    if (removed === null) return false;
    await this.storage.remove(removed);
    return true;
  }
}
