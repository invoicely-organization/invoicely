import { productSchema } from '@invoicely/shared';
import { z } from 'zod';
import { ApiError } from '../../helpers/api-error';
import type { Product } from '../../services/products';

// details of a 409 VERSION_CONFLICT (ADR-002 §8): the product as it is now. Who changed it and when are read when the
// api says them (ADR-001 §11 "кой и кога"); the api of INV-156 answers only `current`.
const conflictDetailsSchema = z.object({
  current: productSchema,
  changedBy: z.object({ name: z.string() }).optional(),
  changedAt: z.iso.datetime({ offset: true }).optional(),
});

export interface ProductConflict {
  readonly current: Product;
  readonly who: string | null;
  readonly at: string | null;
}

/** The conflict of a failed save of a product, or null when the error is another one. */
export function productConflictOf(error: unknown): ProductConflict | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const parsed = conflictDetailsSchema.safeParse(error.details);
  if (!parsed.success) return null;
  const { current, changedBy, changedAt } = parsed.data;
  return { current, who: changedBy?.name ?? null, at: changedAt ?? null };
}
