import { z } from 'zod';
import { SEQUENCE_KINDS } from '../enums.ts';
import { companyParamsSchema, listOf, localDateSchema, momentSchema, versionSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The number sequences of a company and their start number (INV-160; ADR-009 §1, §4; ADR-002 §9 `GET, PATCH
// /sequences`). A number is text everywhere in the API, so its leading zeros are never lost.

// The message of a start number that is empty, not digits, 0 or longer than 10 digits.
export const START_NUMBER_MESSAGE = 'Номерът е от 1 до 10 цифри и е по-голям от 0';

// The message of START_NUMBER_ALREADY_SET; `date` is the day the start number was set, as "01.12.2026".
export function startNumberAlreadySetMessage(date: string): string {
  return `Началният номер вече е зададен на ${date} и не се сменя`;
}

// The message of START_NUMBER_TOO_LOW; `number` is the largest number the sequence knows, 10 digits.
export function startNumberTooLowMessage(number: string): string {
  return `Началният номер трябва да е по-голям от ${number}`;
}

// The message of START_NUMBER_REQUIRED, answered by the issuing of a document.
export const START_NUMBER_REQUIRED_MESSAGE = 'Първо задай началния номер на поредицата';

// The message of NUMBER_NOT_AFTER_LAST (INV-226 К15): the number written in an invoice is the last issued one or
// before it; `number` is the last issued number, 10 digits.
export function numberNotAfterLastMessage(number: string): string {
  return `Номерът трябва да е след последния издаден ${number}`;
}

// The message of NUMBER_NOT_AFTER_LAST while nothing is issued yet and the start number is set: `number` is the start
// number, the smallest one a document may take.
export function numberAtLeastMessage(number: string): string {
  return `Номерът трябва да е поне ${number}`;
}

// A number of a sequence has 10 digits with leading zeros (ADR-009 §1).
const SEQUENCE_NUMBER_DIGITS = 10;

// A number of a sequence in an answer: exactly 10 digits with leading zeros ("0000000151"; ADR-009 §1).
export const sequenceNumberSchema = z.string().regex(/^\d{10}$/);

// A start number in a request: text of 1 to 10 digits, greater than 0; leading zeros are not needed ("150" or
// "0000000150"). A number (not text) is refused with the same message.
export const startNumberSchema = z
  .string({ error: START_NUMBER_MESSAGE })
  .regex(/^(?=\d*[1-9])\d{1,10}$/, { error: START_NUMBER_MESSAGE });

// A sequence in an answer (ADR-009 §1, §4).
export const numberSequenceSchema = z.object({
  kind: z.enum(SEQUENCE_KINDS),
  // When the start number was set; null until it is.
  startNumberSetAt: momentSchema.nullable(),
  // The last number taken; null while nothing is issued.
  lastNumber: sequenceNumberSchema.nullable(),
  // The date of issue of the document of the last number (INV-226 К18); null while nothing is issued or when the
  // number came from elsewhere and has no document here.
  lastIssueDate: localDateSchema.nullable(),
  // The number the next document gets; null until the start number is set.
  nextNumber: sequenceNumberSchema.nullable(),
  // The largest known number plus one, else "0000000001"; null once the start number is set.
  suggestedStartNumber: sequenceNumberSchema.nullable(),
  version: versionSchema,
});
export type NumberSequence = z.infer<typeof numberSequenceSchema>;

export const sequenceParamsSchema = companyParamsSchema.extend({ kind: z.enum(SEQUENCE_KINDS) });

// The request of PATCH /sequences/{kind}: the start number and the version the client saw (ADR-002 §8 "Версия").
export const setStartNumberSchema = z.object({
  startNumber: startNumberSchema,
  version: versionSchema,
});
export type SetStartNumber = z.infer<typeof setStartNumberSchema>;

/** A number as it is written ("32") as the sequence shows it: "0000000032". */
export function sequenceNumberOf(number: string): string {
  return number.padStart(SEQUENCE_NUMBER_DIGITS, '0');
}

// The numbers a number written in an invoice skips (INV-226 К16): from the next number of the sequence to the one
// before the written number; null when it skips none, when it is not a number, or when the sequence has no next number
// yet (the first invoice starts the sequence, К13). A jump is allowed: the missing numbers may be of another program.
export function skippedNumbers(nextNumber: string | null, requested: string): { from: string; to: string } | null {
  if (nextNumber === null || !startNumberSchema.safeParse(requested).success) return null;
  const before = Number(requested) - 1;
  if (before < Number(nextNumber)) return null;
  return { from: nextNumber, to: sequenceNumberOf(String(before)) };
}

// Why a number written in an invoice is refused (INV-226 К15), or null when it may be taken: it may not be before
// `nextNumber`, the first number the sequence can give. The message names the last issued number when the next one
// follows it, else (a start number above every known number) the next one. The api refuses with it; the form says it
// before it asks.
export function refusedNumberMessage(lastNumber: string | null, nextNumber: string, requested: string): string | null {
  if (Number(requested) >= Number(nextNumber)) return null;
  const follows = lastNumber !== null && Number(lastNumber) + 1 === Number(nextNumber);
  return follows ? numberNotAfterLastMessage(lastNumber) : numberAtLeastMessage(nextNumber);
}

// The three sequences of the company, always in the order invoice, protocol_117, sales_report.
export const listSequences = {
  name: 'listSequences',
  method: 'GET',
  path: '/companies/{companyId}/sequences',
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: listOf(numberSequenceSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// Sets the start number of one sequence, once, before the first issue (ADR-009 §4).
export const setSequenceStartNumber = {
  name: 'setSequenceStartNumber',
  method: 'PATCH',
  path: '/companies/{companyId}/sequences/{kind}',
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: sequenceParamsSchema,
  body: setStartNumberSchema,
  response: numberSequenceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'START_NUMBER_ALREADY_SET', 'VERSION_CONFLICT', 'START_NUMBER_TOO_LOW'],
} as const satisfies ApiRoute;
