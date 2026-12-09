import {
  type NumberSequence,
  SEQUENCE_KINDS,
  type SequenceKind,
  VALIDATION_FAILED_MESSAGE,
  sequenceNumberOf,
  sequenceParamsSchema,
  setStartNumberSchema,
  startNumberAlreadySetMessage,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of GET /companies/{companyId}/sequences and PATCH /companies/{companyId}/sequences/{kind} (INV-160). The
// sequences are kept in memory per company: a company the mock has not seen has no number set and nothing issued, so
// the suggestion is "0000000001"; a PATCH changes what the next GET of the same company answers. The moment a start
// number is set is the example of the task, so the message of START_NUMBER_ALREADY_SET is always the same. „Издай“ of
// the mock of the issued invoices moves the sequence of the invoices, as the api does (INV-226).
const SET_AT = '2026-12-01T08:05:00Z';
const FIRST_NUMBER = '0000000001';

const companies = new Map<string, Map<SequenceKind, NumberSequence>>();

function unset(kind: SequenceKind): NumberSequence {
  return { kind, startNumberSetAt: null, lastNumber: null, lastIssueDate: null, nextNumber: null, suggestedStartNumber: FIRST_NUMBER, version: 1 };
}

function sequencesOf(companyId: string): Map<SequenceKind, NumberSequence> {
  const found = companies.get(companyId);
  if (found !== undefined) return found;
  const created = new Map(SEQUENCE_KINDS.map((kind) => [kind, unset(kind)] as const));
  companies.set(companyId, created);
  return created;
}

/** The sequence of the invoices of a company: „Издай“ of the mock of the issued invoices reads and moves it (INV-226). */
export function invoiceSequenceOf(companyId: string): NumberSequence {
  return sequencesOf(companyId).get('invoice') ?? unset('invoice');
}

/** An invoice was issued with `number` on `issueDate`: the sequence knows it as its last number (ADR-009 §4). */
export function recordIssuedInvoice(companyId: string, number: string, issueDate: string): void {
  const current = invoiceSequenceOf(companyId);
  sequencesOf(companyId).set('invoice', {
    ...current,
    startNumberSetAt: current.startNumberSetAt ?? SET_AT,
    lastNumber: number,
    lastIssueDate: issueDate,
    nextNumber: sequenceNumberOf(String(Number(number) + 1)),
    suggestedStartNumber: null,
    version: current.version + 1,
  });
}

// "2026-12-01T08:05:00Z" -> "01.12.2026", the day in Sofia.
function bgDay(moment: string): string {
  return new Intl.DateTimeFormat('bg-BG', {
    timeZone: 'Europe/Sofia',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
    .formatToParts(new Date(moment))
    .filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year')
    .map((p) => p.value)
    .join('.');
}

function validationFailed(fields: readonly { path: string; code: string; message: string }[]) {
  return HttpResponse.json(
    { error: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE, details: { fields } } },
    { status: 400 },
  );
}

export const sequencesHandlers = [
  http.get('*/api/v1/companies/:companyId/sequences', ({ params }) => {
    const items = [...sequencesOf(String(params['companyId'])).values()];
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.patch('*/api/v1/companies/:companyId/sequences/:kind', async ({ params, request }) => {
    const path = sequenceParamsSchema.safeParse(params);
    const body: unknown = await request.json().catch(() => null);
    const input = setStartNumberSchema.safeParse(body);
    if (!path.success || !input.success) {
      const issues = [...(path.success ? [] : path.error.issues), ...(input.success ? [] : input.error.issues)];
      return validationFailed(issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code, message: i.message })));
    }
    const sequences = sequencesOf(path.data.companyId);
    const current = sequences.get(path.data.kind) ?? unset(path.data.kind);
    if (current.startNumberSetAt !== null) {
      return HttpResponse.json(
        {
          error: {
            code: 'START_NUMBER_ALREADY_SET',
            message: startNumberAlreadySetMessage(bgDay(current.startNumberSetAt)),
          },
        },
        { status: 409 },
      );
    }
    if (input.data.version !== current.version) {
      return HttpResponse.json(
        {
          error: {
            code: 'VERSION_CONFLICT',
            message: 'Поредицата е променена от друг. Виж текущите данни и опитай пак.',
            details: { current },
          },
        },
        { status: 409 },
      );
    }
    const updated: NumberSequence = {
      kind: current.kind,
      startNumberSetAt: SET_AT,
      lastNumber: null,
      lastIssueDate: null,
      nextNumber: input.data.startNumber.padStart(10, '0'),
      suggestedStartNumber: null,
      version: current.version + 1,
    };
    sequences.set(updated.kind, updated);
    return HttpResponse.json(updated);
  }),
];
