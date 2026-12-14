// The contract has only the routes the API serves. The expense routes without an API are gone, so the expense spec
// writes its contract from scratch; the file download and the job status stay, the invoice PDF uses them.
import { describe, expect, it } from 'vitest';
import { routes } from './routes.ts';

const has = (method: string, path: string) => routes.some((r) => r.method === method && r.path === path);

describe('routes', () => {
  it.each([
    ['POST', '/companies/{companyId}/files/upload-url'],
    ['POST', '/companies/{companyId}/documents'],
    ['POST', '/companies/{companyId}/documents/manual'],
    ['GET', '/companies/{companyId}/documents/{documentId}'],
    ['PATCH', '/companies/{companyId}/documents/{documentId}'],
    ['POST', '/companies/{companyId}/documents/{documentId}/confirm'],
    ['GET', '/companies/{companyId}/documents/{documentId}/next'],
    ['POST', '/companies/{companyId}/documents/{documentId}/void'],
    ['GET', '/companies/{companyId}/categories'],
    ['GET', '/companies/{companyId}/company-memory'],
    ['DELETE', '/companies/{companyId}/company-memory/{memoryId}'],
    ['GET', '/companies/{companyId}/fx-rates'],
  ])('has no %s %s, the API does not serve it', (method, path) => {
    expect(has(method, path)).toBe(false);
  });

  it.each([
    ['GET', '/companies/{companyId}/files/{fileId}/download-url'],
    ['GET', '/companies/{companyId}/jobs/{jobId}'],
  ])('keeps %s %s', (method, path) => {
    expect(has(method, path)).toBe(true);
  });
});
