// files (L0): owns files; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. INV-125: the files of a company in the storage (ADR-003 §6; ADR-013):
// FilesService.store keeps a file for the module that made it (the bytes in the storage under "{companyId}/{sha256}",
// the row in the transaction of the caller; the same bytes again give the first record), storeForJob does the same for a
// job, which has no user (INV-219: the PDF of an issued invoice, kept in the name of who issued it), filesQueries.get gives its
// record to the other modules, and the route getFileDownloadUrl of the registry gives a signed address valid for 5
// minutes. The storage is picked by FILES_DRIVER: the private bucket `company-files` of Supabase Storage, made at
// start when missing (without SUPABASE_SECRET_KEY the api works and the files answer 503 STORAGE_NOT_CONFIGURED), or a
// folder on the disk for the tests, whose signed address is a route of the api that exists only then. No file is
// changed or deleted. Import it only through this file.
export { FilesModule } from './files.module.js';
export { FilesService } from './files.service.js';
export type { FileToStore } from './files.service.js';
export * as filesQueries from './files.queries.js';
export type { StoredFile } from './files.repository.js';
