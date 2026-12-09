import { STORAGE_NOT_CONFIGURED_MESSAGE } from '@invoicely/shared';
import { AppError } from '../../common/errors/index.js';

// Where the bytes of the files are (INV-125): the private bucket of Supabase Storage (supabase.storage.ts), or a folder
// on the disk for a local run (local.storage.ts); `fileStorageOf` picks by the settings. Module
// files is its only user; the path of a file is "{companyId}/{sha256}".
export interface FileStorage {
  // Whether files can be kept at all: false for an api without the access to Storage (INV-228 К10: then the archive
  // copy of a PDF is not even asked for).
  readonly configured: boolean;
  // Keeps the bytes under `path`; the same path again keeps the same bytes.
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  // An address that gives the file to whoever holds it, until `expiresAt` (ADR-013: 5 minutes). `apiOrigin` is the
  // address of this api, for a storage whose files the api itself serves (the local driver).
  signedUrl(path: string, validity: SignedUrlValidity): Promise<string>;
}

export interface SignedUrlValidity {
  readonly expiresAt: Date;
  readonly apiOrigin: string;
}

export const FILE_STORAGE = Symbol('FILE_STORAGE');

// A signed address is valid for 5 minutes (ADR-013 "Затворен Supabase" т. 7).
export const SIGNED_URL_SECONDS = 300;

// The private bucket of the files of the companies in Supabase Storage (INV-125).
export const FILES_BUCKET = 'company-files';

// What the log of the api needs here: the lines of a start and of a failure, never a name, a content or an address.
export interface FilesLog {
  warn(message: string): void;
  error(message: string): void;
}

function storageNotConfigured(): AppError {
  return new AppError({ code: 'STORAGE_NOT_CONFIGURED', status: 503, message: STORAGE_NOT_CONFIGURED_MESSAGE });
}

// The storage of an api without the access to Storage: the api starts and works, and only the store and the download
// of a file answer 503 (INV-125 К7).
export class NoFileStorage implements FileStorage {
  readonly configured = false;

  put(): Promise<void> {
    return Promise.reject(storageNotConfigured());
  }

  signedUrl(): Promise<string> {
    return Promise.reject(storageNotConfigured());
  }
}
