import { describe, expect, it } from 'vitest';
import { routes } from './routes.ts';

const has = (method: string, path: string) => routes.some((r) => r.method === method && r.path === path);

describe('routes', () => {
  it.each([
    ['GET', '/companies/{companyId}/files/{fileId}/download-url'],
    ['GET', '/companies/{companyId}/jobs/{jobId}'],
  ])('has %s %s for the PDF of an issued invoice', (method, path) => {
    expect(has(method, path)).toBe(true);
  });
});
