import { createDocument, createFileUploadUrl, createManualDocument } from './document-upload.ts';
import { getJob } from './jobs.ts';
import {
  confirmDocument,
  getDocument,
  getNextDocument,
  listCategories,
  updateDocument,
  voidDocument,
} from './documents.ts';
import { getFileDownloadUrl, getFxRate, listVatTreatments } from './reference.ts';
import type { ApiRoute } from './route.ts';
import { listSequences, setSequenceStartNumber } from './sequences.ts';

// The registry of the routes ("Договор", INV-106). Every route of the API under /api/v1 is one record here: a "Договор"
// task adds its routes, then runs `pnpm contract:build`. The M1 routes (GET /me) move here in a later task; until then
// apps/api/src/common/contract lists them as exceptions.
export const routes: readonly ApiRoute[] = [
  // INV-115: the read-only reference routes of a company.
  listVatTreatments,
  getFxRate,
  getFileDownloadUrl,
  // INV-160: the number sequences and their start number.
  listSequences,
  setSequenceStartNumber,
  // INV-133: the upload of a document, the expense without a document and the status of a long operation.
  createFileUploadUrl,
  createDocument,
  createManualDocument,
  getJob,
  // INV-116: the document of the work screen and the categories of a line.
  getDocument,
  updateDocument,
  confirmDocument,
  getNextDocument,
  voidDocument,
  listCategories,
];
