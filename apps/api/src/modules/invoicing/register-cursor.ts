import { localDateSchema, sequenceNumberSchema, uuidSchema } from '@invoicely/shared';
import { z } from 'zod';
import { validationFailedOf } from '../../common/validation/index.js';
import type { documentsQueries } from '../documents/index.js';

// The cursor of the next page of the register: the date of issue, the number and the id of the last row of the page,
// the three the register is ordered by. The next page starts after that place, so it is found also when the row is
// deleted (a draft) or moved (another date, another number) between the two pages. No cursor is the first page; a
// text that is not a cursor is 400 VALIDATION_FAILED on the field `cursor`.
const SEPARATOR = '_';

const placeSchema = z.tuple([localDateSchema, sequenceNumberSchema, uuidSchema]);
const cursorSchema = z.object({ cursor: z.string().refine((text) => placeSchema.safeParse(text.split(SEPARATOR)).success) });

export function cursorOf(last: documentsQueries.SalesDocumentsPosition): string {
  return [last.issueDate, last.number, last.id].join(SEPARATOR);
}

export function positionOfCursor(cursor: string | undefined): documentsQueries.SalesDocumentsPosition | null {
  if (cursor === undefined) return null;
  const parsed = cursorSchema.safeParse({ cursor });
  if (!parsed.success) throw validationFailedOf(cursorSchema, parsed.error, { cursor });
  const [issueDate, number, id] = placeSchema.parse(parsed.data.cursor.split(SEPARATOR));
  return { issueDate, number, id };
}
