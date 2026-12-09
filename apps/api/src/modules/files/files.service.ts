import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { FileDownloadUrl } from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { fileNotFound } from './files.errors.js';
import * as repository from './files.repository.js';
import type { StoredFile } from './files.repository.js';
import { FILE_STORAGE, type FileStorage, SIGNED_URL_SECONDS } from './files.storage.js';

// What another module gives to keep a file.
export interface FileToStore {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly originalName: string;
}

// The files of a company (INV-125; ADR-003 §6): the only writer of `files` (ADR-011) and the only user of the storage.
@Injectable()
export class FilesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  // Whether files can be kept: false when the api has no access to Storage (INV-228 К10).
  get canStore(): boolean {
    return this.storage.configured;
  }

  // Keeps a file of the company of `tx`: the bytes in the storage under "{companyId}/{sha256}", the row in the
  // transaction of the caller. The same bytes a second time give the first record (К2). The bytes go first: when the
  // storage fails, no row is written (К3); when the transaction is rolled back after it, the bytes stay in the storage
  // without a row, and the next store of the same file finds them under the same path.
  async store(tx: CompanyTx, file: FileToStore): Promise<StoredFile> {
    return this.keep(tx, file, tx.userId);
  }

  // The same for a job of the system, which has no user (INV-219: the PDF of an issued document): `createdBy` is the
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

  // GET /companies/{companyId}/files/{fileId}/download-url: a signed address of the file, valid for 5 minutes (К4). A
  // file of another company is not found (К6). The storage is asked after the transaction: it is a network call.
  async downloadUrl(user: AuthUser, companyId: string, fileId: string, apiOrigin: string): Promise<FileDownloadUrl> {
    const file = await this.db.withCompanyTx({ userId: user.id, companyId }, (tx) => repository.findFile(tx, fileId));
    if (file === null) throw fileNotFound();
    return this.signedUrlOf(file, apiOrigin);
  }

  // A signed address of a file its owner module has already read in its own transaction (INV-219: the PDF of an issued
  // invoice), valid for 5 minutes.
  async signedUrlOf(file: Pick<StoredFile, 'storagePath'>, apiOrigin: string): Promise<FileDownloadUrl> {
    const expiresAt = new Date(this.clock.now().getTime() + SIGNED_URL_SECONDS * 1000);
    const url = await this.storage.signedUrl(file.storagePath, { expiresAt, apiOrigin });
    return { url, expiresAt: expiresAt.toISOString() };
  }
}
