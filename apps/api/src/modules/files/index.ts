// A file is never changed, is deleted only when nothing points to it, and is given only by a signed address (ADR-0005). Without SUPABASE_SECRET_KEY
// the api still works and the files answer 503 STORAGE_NOT_CONFIGURED; FILES_DRIVER=local keeps them in a folder.
export { FilesModule } from './files.module.js';
export { FilesService } from './files.service.js';
export type { FileToStore, PageToStore } from './files.service.js';
export * as filesQueries from './files.queries.js';
export type { StoredFile, StoredFilePage } from './files.repository.js';
