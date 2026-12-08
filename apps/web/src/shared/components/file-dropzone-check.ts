import { t } from '../../i18n/t';

// INV-105: which files FileDropzone accepts. The limits come from props; the defaults are PDF, JPG and PNG, up to 20 MB
// each and up to 50 at once (20 MB is under the 32 MB of a PDF request to Claude).

export type FileDropzoneResult =
  | { readonly file: File; readonly accepted: true }
  | { readonly file: File; readonly accepted: false; readonly reason: string };

export interface FileDropzoneLimits {
  /** The MIME types it accepts. */
  readonly accept: readonly string[];
  readonly maxSizeBytes: number;
  readonly maxFiles: number;
}

export const DEFAULT_ACCEPT: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png'];
const MEGABYTE = 1024 * 1024;
export const DEFAULT_MAX_SIZE_BYTES = 20 * MEGABYTE;
export const DEFAULT_MAX_FILES = 50;

function checkOne(file: File, limits: FileDropzoneLimits): FileDropzoneResult {
  if (!limits.accept.includes(file.type)) return { file, accepted: false, reason: t('fileDropzone.unsupportedFormat') };
  if (file.size === 0) return { file, accepted: false, reason: t('fileDropzone.emptyFile') };
  if (file.size > limits.maxSizeBytes) {
    return { file, accepted: false, reason: t('fileDropzone.tooLarge', { megabytes: Math.round(limits.maxSizeBytes / MEGABYTE) }) };
  }
  return { file, accepted: true };
}

/** One result per file, in the order of the files. More files than the limit: none is accepted. */
export function checkFiles(files: readonly File[], limits: FileDropzoneLimits): FileDropzoneResult[] {
  if (files.length > limits.maxFiles) {
    const reason = t('fileDropzone.tooMany', { max: limits.maxFiles });
    return files.map((file) => ({ file, accepted: false, reason }));
  }
  return files.map((file) => checkOne(file, limits));
}
