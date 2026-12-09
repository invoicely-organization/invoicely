import type { OnModuleInit } from '@nestjs/common';
import { StorageClient } from '@supabase/storage-js';
import { FILES_BUCKET, type FileStorage, type FilesLog, SIGNED_URL_SECONDS } from './files.storage.js';

// The part of the client of @supabase/storage-js this storage uses; a test gives its own (INV-125 К8).
export interface StorageApi {
  listBuckets(): Promise<StorageAnswer<readonly { readonly name: string }[]>>;
  createBucket(id: string, options: { public: boolean }): Promise<StorageAnswer<unknown>>;
  from(bucket: string): {
    upload(path: string, body: Uint8Array, options: { contentType: string; upsert: boolean }): Promise<StorageAnswer<unknown>>;
    createSignedUrl(path: string, expiresIn: number): Promise<StorageAnswer<{ readonly signedUrl: string }>>;
  };
}

interface StorageAnswer<T> {
  readonly data: T | null;
  readonly error: unknown;
}

// Storage that does not answer must not hold a request, or the start of the api, for longer.
const STORAGE_TIMEOUT_MS = 15_000;

// The client of the Storage of the project, with the secret key of the api (SUPABASE_SECRET_KEY). The key goes only
// into the headers of its requests.
export function supabaseStorageApi(supabaseUrl: string, secretKey: string): StorageApi {
  const withTimeout: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS) });
  const headers = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
  return new StorageClient(new URL('/storage/v1', supabaseUrl).href, headers, withTimeout);
}

// What a failure of Storage is in the log and in an error: the HTTP status when Storage gave one. Its message is left
// out: nothing of a file (name, path, address) and nothing of the key may reach the log (INV-125 К10).
function statusOf(error: unknown): string {
  const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  return typeof status === 'number' ? `HTTP ${status}` : 'без отговор';
}

// The files in the private bucket `company-files` of Supabase Storage (INV-125; ADR-013: the buckets are private, a
// file is taken only by a signed address of the api).
export class SupabaseFileStorage implements FileStorage, OnModuleInit {
  readonly configured = true;

  constructor(
    private readonly api: StorageApi,
    private readonly log: FilesLog,
  ) {}

  // At the start of the api. Storage that refuses or does not answer does not stop the start: the rest of the api
  // works, the log says what happened, and a store of a file fails until Storage is back.
  async onModuleInit(): Promise<void> {
    try {
      await this.ensureBucket();
    } catch (error) {
      this.log.error(error instanceof Error ? error.message : `Storage: кофата ${FILES_BUCKET} не е проверена`);
    }
  }

  // Creates the bucket as private when it is not there; a bucket that is there is left as it is (К8).
  async ensureBucket(): Promise<void> {
    const listed = await this.api.listBuckets();
    if (listed.data === null) throw new Error(`Storage: кофата ${FILES_BUCKET} не е проверена (${statusOf(listed.error)})`);
    if (listed.data.some((bucket) => bucket.name === FILES_BUCKET)) return;
    const created = await this.api.createBucket(FILES_BUCKET, { public: false });
    if (created.error !== null) throw new Error(`Storage: кофата ${FILES_BUCKET} не е създадена (${statusOf(created.error)})`);
  }

  // `upsert`: the path is the sha256 of the bytes, so a file left by a store whose transaction was rolled back is the
  // same file.
  async put(path: string, bytes: Uint8Array, mime: string): Promise<void> {
    const { error } = await this.api.from(FILES_BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
    if (error !== null) throw new Error(`Storage: файлът не е записан (${statusOf(error)})`);
  }

  // Storage counts the 5 minutes by its own clock.
  async signedUrl(path: string): Promise<string> {
    const { data, error } = await this.api.from(FILES_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    if (data === null) throw new Error(`Storage: адресът не е подписан (${statusOf(error)})`);
    return data.signedUrl;
  }
}
