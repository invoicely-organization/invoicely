import {
  type CompanyMemory,
  companyMemoryParamsSchema,
  companyMemoryQuerySchema,
  companyParamsSchema,
  MEMORY_NOT_FOUND_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { categoryMockIds } from './categories';
import { documentMockIds } from './document';

// The mocks of the company memory (INV-135): GET /company-memory and DELETE /company-memory/{memoryId} under
// /companies/{companyId}, the same three rows for every company. The counterparties are made up, with ЕИК and VAT
// numbers of the series 999…. "Забрави" (DELETE) is kept in memory: the next GET is without the row, and a second
// DELETE of the same row answers 204 again. An unknown id answers 404 MEMORY_NOT_FOUND.

const MARIA = { id: '0193e2d0-0002-7a00-8b00-000000000001', name: 'Мария Тестова' };

const memoryId = (n: number) => `0193e2d0-0007-7a00-8b00-${String(n).padStart(12, '0')}`;
const counterpartyId = (n: number) => `0193e2d0-0008-7a00-8b00-${String(n).padStart(12, '0')}`;
const sourceDocumentId = (n: number) => `0193e2d0-0009-7a00-8b00-${String(n).padStart(12, '0')}`;

export const companyMemoryMockIds = {
  software: memoryId(1),
  fuel: memoryId(2),
  telekom: memoryId(3),
} as const;

const SEED: readonly CompanyMemory[] = [
  {
    id: companyMemoryMockIds.telekom,
    counterparty: { id: counterpartyId(1), name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: 'BG999000214' },
    category: { id: categoryMockIds.internet, code: '8', title: 'Телефон и интернет' },
    confirmedBy: MARIA,
    confirmedAt: '2026-12-01T09:15:00Z',
    // The first Телеком document of mocks/document.ts; „копие от Телеком“ takes its category from here (К8).
    sourceDocumentId: documentMockIds.reviewDone,
  },
  {
    id: companyMemoryMockIds.fuel,
    counterparty: { id: counterpartyId(2), name: 'Гориво Тест ООД', eik: '999000258', vatNumber: 'BG999000258' },
    category: { id: categoryMockIds.fuel, code: '15', title: 'Гориво и паркинг' },
    confirmedBy: MARIA,
    confirmedAt: '2026-11-20T08:40:00Z',
    sourceDocumentId: sourceDocumentId(1),
  },
  {
    id: companyMemoryMockIds.software,
    counterparty: { id: counterpartyId(3), name: 'Software Test GmbH', eik: null, vatNumber: 'DE999000111' },
    category: { id: categoryMockIds.software, code: '9', title: 'Софтуер и абонаменти' },
    confirmedBy: MARIA,
    confirmedAt: '2026-11-05T14:02:00Z',
    sourceDocumentId: sourceDocumentId(2),
  },
];

// The valid memory by id, and the ids forgotten in this session (a second DELETE answers 204 again).
const memory = new Map<string, CompanyMemory>(SEED.map((m) => [m.id, m]));
const forgotten = new Set<string>();

// By the name of the counterparty, Latin before Cyrillic.
const byName = (a: CompanyMemory, b: CompanyMemory) => a.counterparty.name.localeCompare(b.counterparty.name, 'en');

const DEFAULT_LIMIT = 50;

function error(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

function validationFailed(issues: readonly z.core.$ZodIssue[]) {
  const fields = issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code.toUpperCase(), message: i.message }));
  return error(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, { fields });
}

// A part of the name (any case) or of the EIK of the counterparty.
function matches(m: CompanyMemory, q: string | undefined): boolean {
  if (q === undefined || q.trim() === '') return true;
  const needle = q.trim().toLocaleLowerCase('bg');
  return m.counterparty.name.toLocaleLowerCase('bg').includes(needle) || (m.counterparty.eik?.includes(needle) ?? false);
}

// The cursor is the position of the first row of the page.
function start(cursor: string | undefined): number | null {
  if (cursor === undefined) return 0;
  return /^\d+$/.test(cursor) ? Number(cursor) : null;
}

const listPath = '*/api/v1/companies/:companyId/company-memory';

export const companyMemoryHandlers = [
  http.get(listPath, ({ params, request }) => {
    const path = companyParamsSchema.safeParse(params);
    const query = companyMemoryQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!path.success) return validationFailed(path.error.issues);
    if (!query.success) return validationFailed(query.error.issues);
    const from = start(query.data.cursor);
    if (from === null) {
      return error(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, {
        fields: [{ path: 'cursor', code: 'INVALID_CURSOR', message: 'Невалиден курсор' }],
      });
    }
    const rows = [...memory.values()].filter((m) => matches(m, query.data.q)).sort(byName);
    const to = from + (query.data.limit ?? DEFAULT_LIMIT);
    return HttpResponse.json({ items: rows.slice(from, to), nextCursor: to < rows.length ? String(to) : null });
  }),

  http.delete(`${listPath}/:memoryId`, ({ params }) => {
    const path = companyMemoryParamsSchema.safeParse(params);
    if (!path.success) return validationFailed(path.error.issues);
    const { memoryId: id } = path.data;
    if (memory.delete(id)) forgotten.add(id);
    else if (!forgotten.has(id)) return error(404, 'MEMORY_NOT_FOUND', MEMORY_NOT_FOUND_MESSAGE);
    return new HttpResponse(null, { status: 204 });
  }),
];

// К5: the memory without rows, for a test to put in front with `server.use(...companyMemoryEmptyHandlers)`.
export const companyMemoryEmptyHandlers = [
  http.get(listPath, () => HttpResponse.json({ items: [], nextCursor: null })),
];
