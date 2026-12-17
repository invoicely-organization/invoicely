import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { API_PREFIX } from '@invoicely/shared';
import type { Clock } from '../../common/clock/index.js';
import type { FileStorage, SignedUrlValidity } from './files.storage.js';

// The route of the api that serves the files of this storage (local-files.controller.ts); it exists only with
// FILES_DRIVER=local.
export const LOCAL_FILES_ROUTE = 'local-files';

// The path of a file: "{companyId}/{sha256}". Nothing else is read from or written to the folder.
const FILE_PATH = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{64}$/;

export interface LocalFile {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

// The files in a folder on the disk (FILES_DRIVER=local, FILES_LOCAL_DIR): for a local run, which
// has no Storage. A signed address is a route of the api: it carries when it ends and an HMAC over the
// path and the end, made with a key this process draws at its start, so an address lives no longer than the process.
export class LocalFileStorage implements FileStorage {
  readonly configured = true;

  private readonly signingKey = randomBytes(32);

  constructor(
    private readonly dir: string,
    private readonly clock: Clock,
  ) {}

  // The file appears under its name at once, whole: two stores of one file at the same time do not mix their bytes.
  async put(path: string, bytes: Uint8Array, mime: string): Promise<void> {
    const file = this.fileOf(path);
    if (file === null) throw new Error('The path of a local file is not "{companyId}/{sha256}"');
    await mkdir(dirname(file), { recursive: true });
    const draft = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(`${file}.mime`, mime);
    await writeFile(draft, bytes);
    await rename(draft, file);
  }

  signedUrl(path: string, validity: SignedUrlValidity): Promise<string> {
    const expires = String(validity.expiresAt.getTime());
    const query = new URLSearchParams({ expires, signature: this.signatureOf(path, expires) });
    return Promise.resolve(`${validity.apiOrigin}${API_PREFIX}/${LOCAL_FILES_ROUTE}/${path}?${query.toString()}`);
  }

  async signedUrls(paths: readonly string[], validity: SignedUrlValidity): Promise<string[]> {
    return Promise.all(paths.map((path) => this.signedUrl(path, validity)));
  }

  async get(path: string): Promise<Uint8Array> {
    const file = this.fileOf(path);
    if (file === null) throw new Error('The path of a local file is not "{companyId}/{sha256}"');
    return readFile(file);
  }

  async remove(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const file = this.fileOf(path);
      if (file === null) throw new Error('The path of a local file is not "{companyId}/{sha256}"');
      await rm(file, { force: true });
      await rm(`${file}.mime`, { force: true });
    }
  }

  // The file of an address this storage signed, until its end by the clock of the api; else null.
  async read(path: string, expires: string, signature: string): Promise<LocalFile | null> {
    const file = this.fileOf(path);
    if (file === null || !/^\d{1,16}$/.test(expires)) return null;
    const expected = Buffer.from(this.signatureOf(path, expires));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    if (Number(expires) <= this.clock.now().getTime()) return null;
    const [bytes, mime] = await Promise.all([readFile(file), readFile(`${file}.mime`, 'utf8')]);
    return { bytes, mime };
  }

  private fileOf(path: string): string | null {
    return FILE_PATH.test(path) ? join(this.dir, path) : null;
  }

  private signatureOf(path: string, expires: string): string {
    return createHmac('sha256', this.signingKey).update(`${path}\n${expires}`).digest('hex');
  }
}
