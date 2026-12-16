import { z } from 'zod';

// The bricks of every route.

// Money: integer euro cents, never a fractional number ("amountCents": 116000).
export const centsSchema = z.int();

// The currency of an amount: ISO 4217 ("EUR").
export const currencySchema = z.string().regex(/^[A-Z]{3}$/);

// An accounting date: text YYYY-MM-DD, never a JavaScript Date: accounting dates have no time (ADR-0006).
export const localDateSchema = z.iso.date();

/** A real date as "2026-11-30". */
export function isLocalDate(value: string): boolean {
  return localDateSchema.safeParse(value).success;
}

/**
 * What an optional text field of a form means: missing stays missing (a PATCH leaves the field as it is); null or
 * empty (after the trim of the schema) is null, no value.
 */
export function emptyAsNull(value: string | null | undefined): string | null | undefined {
  return value === '' ? null : value;
}

// A period: text YYYY-MM.
export const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

// A moment: ISO 8601 with the time zone ("2026-11-25T12:05:00Z").
export const momentSchema = z.iso.datetime({ offset: true });

// An identifier: a UUID (v7 for the records the api creates).
export const uuidSchema = z.uuid();

// An exchange rate: text with a decimal point and exactly 6 decimals, units of the currency for 1 euro ("1.083000",
// numeric(18,6) in the database). A number is refused.
export const fxRateSchema = z.string().regex(/^\d+\.\d{6}$/);

// A VAT rate in basis points: 2000 is 20%.
export const vatRateBpSchema = z.int().min(0).max(10000);

// The version of a record with state: a change sends the version it read, so a concurrent change is not overwritten.
export const versionSchema = z.int().min(1);

// Who made the last change of a record: the "кой и кога" of a 409 VERSION_CONFLICT, with `updatedAt`.
export const updatedBySchema = z.object({ id: uuidSchema, fullName: z.string() });

// The path parameter of every route under /companies/{companyId}.
export const companyParamsSchema = z.object({ companyId: uuidSchema });

// The path parameter of every route under /workspaces/{workspaceId}.
export const workspaceParamsSchema = z.object({ workspaceId: z.uuid({ error: 'Невалидно пространство' }) });

// The cursor of the next page; null on the last page.
export const nextCursorSchema = z.string().nullable();

// The query of a list: the cursor of the page to read.
export const listQuerySchema = z.object({ cursor: z.string().optional() });

// A list: { items, nextCursor }.
export function listOf<Item extends z.ZodType>(item: Item) {
  return z.object({ items: z.array(item), nextCursor: nextCursorSchema });
}

// A list with amounts: { items, nextCursor, totals }; `totals` is for the whole filter, not for the page.
export function listWithTotalsOf<Item extends z.ZodType, Totals extends z.ZodType>(item: Item, totals: Totals) {
  return z.object({ items: z.array(item), nextCursor: nextCursorSchema, totals });
}

// The text of the error of a required field that is empty; one text for every module of the contract.
export const REQUIRED_FIELD_MESSAGE = 'Задължително поле';

// The message of a text longer than `max` characters.
export function tooLongMessage(max: number): string {
  return `Най-много ${max} знака`;
}

// Who did something, in an answer: the user's id and name.
export const userRefSchema = z.object({ id: uuidSchema, name: z.string().min(1) });

// The error of a field that refuses its value: "Задължително поле" when the value is missing, else `message`.
export function requiredOr(message: string) {
  return (issue: { input?: unknown }) => (issue.input === undefined ? REQUIRED_FIELD_MESSAGE : message);
}

// An email a person types (an invitation to the workspace): required, an email, at most 254 characters (RFC 5321); spaces around it are dropped.
export const INVALID_EMAIL_MESSAGE = 'Невалиден имейл';
export const emailSchema = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, { error: REQUIRED_FIELD_MESSAGE, abort: true })
  .max(254, { error: INVALID_EMAIL_MESSAGE, abort: true })
  .refine((v) => z.email().safeParse(v).success, { error: INVALID_EMAIL_MESSAGE });

// The usual totals of a list with amounts, in euro cents.
export const amountTotalsSchema = z.object({
  count: z.int().min(0),
  netCents: centsSchema,
  vatCents: centsSchema,
  grossCents: centsSchema,
});

// A long operation accepted (202): { "jobId": "..." }.
export const jobAcceptedSchema = z.object({ jobId: uuidSchema });

// A number of a document the company issues: exactly 10 digits with leading zeros ("0000000151"; ADR-0001). It is text
// everywhere in the API, so its leading zeros are never lost.
export const sequenceNumberSchema = z.string().regex(/^\d{10}$/);
