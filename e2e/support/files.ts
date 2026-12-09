// INV-125 "API: файловете в Storage (модул files)": helpers for its tests.
//
// Contract these tests assume (the task; ADR-003 §6; the contract of INV-115, packages/shared/src/api/reference.ts):
// - GET /api/v1/companies/{companyId}/files/{fileId}/download-url -> 200 { url, expiresAt }.
// - Table app.files (company_id, storage_path, sha256, mime, size, original_name), UNIQUE (company_id, sha256).
// - FilesService.store(tx, { bytes, mime, originalName }) takes the CompanyTx of the caller and returns the record
//   (id, storagePath, sha256, mime, size, originalName); filesQueries.get(tx, fileId) gives the same record or null.
// - The local stack runs the api with FILES_DRIVER=local and gives the tests its folder in E2E_FILES_DIR.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import type * as ClockFile from '../../apps/api/src/common/clock/clock.ts';
import type * as DatabaseFile from '../../apps/api/src/common/db/database.ts';
import type * as FilesServiceFile from '../../apps/api/src/modules/files/files.service.ts';
import type { FileStorage } from '../../apps/api/src/modules/files/files.storage.ts';
import type * as LocalStorageFile from '../../apps/api/src/modules/files/local.storage.ts';
import { call, type Answer } from './companies';
import { query } from './db';
import { dbUrl, repoRoot } from './env';

// The folder of the files of the stack (FILES_LOCAL_DIR of its api).
export function filesDir(): string {
  const dir = process.env.E2E_FILES_DIR ?? '';
  if (dir === '') throw new Error('E2E_FILES_DIR is not set: the scenarios run through `pnpm e2e`');
  return dir;
}

export function getDownloadUrl(token: string, companyId: string, fileId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/files/${fileId}/download-url`);
}

export interface FileRow {
  id: string;
  companyId: string;
  storagePath: string;
  sha256: string;
  mime: string;
  size: number;
  originalName: string;
  createdBy: string;
}

export function fileRowsOf(companyId: string): Promise<FileRow[]> {
  return query<FileRow>(
    `select id::text as id, company_id::text as "companyId", storage_path as "storagePath", sha256, mime,
            size::float8 as size, original_name as "originalName", created_by::text as "createdBy"
       from app.files where company_id = $1 order by created_at, id`,
    [companyId],
  );
}

// A file of the api the stack runs (the build of the code of the PR, tools/e2e/stack.mjs), as e2e/support/sequences.ts
// loads the classes of Nest.
function apiBuild<T>(file: string): T {
  const dir = join(repoRoot(), 'apps/api', `.e2e-api-${process.env.E2E_RUN_ID ?? ''}`);
  return createRequire(join(repoRoot(), 'apps/api/package.json'))(join(dir, file)) as T;
}

// The service of module files as the issuing of a PDF (INV-168) will hold it, over `storage`; without one, over the
// folder of the stack, where its api finds the file too. `store` works in the CompanyTx it is given.
export function filesService(storage?: FileStorage): FilesServiceFile.FilesService {
  const { FilesService } = apiBuild<typeof FilesServiceFile>('modules/files/files.service.js');
  const { LocalFileStorage } = apiBuild<typeof LocalStorageFile>('modules/files/local.storage.js');
  const { Database } = apiBuild<typeof DatabaseFile>('common/db/database.js');
  const { Clock } = apiBuild<typeof ClockFile>('common/clock/clock.js');
  const clock = new Clock(false);
  return new FilesService(new Database(dbUrl(), 0), clock, storage ?? new LocalFileStorage(filesDir(), clock));
}
