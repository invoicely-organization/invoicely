import type { FileDownloadUrl } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/files/{fileId}/download-url (INV-115): a made-up signed address, valid for
// 5 minutes from the request.
const VALID_FOR_MS = 5 * 60 * 1000;

export const filesHandlers = [
  http.get('*/api/v1/companies/:companyId/files/:fileId/download-url', ({ params }) => {
    const fileId = String(params['fileId']);
    const answer: FileDownloadUrl = {
      url: `https://storage.example.supabase.co/object/sign/files/${encodeURIComponent(fileId)}.pdf?token=mock`,
      expiresAt: new Date(Date.now() + VALID_FOR_MS).toISOString(),
    };
    return HttpResponse.json(answer);
  }),
];
