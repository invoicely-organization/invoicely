import type { Product } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';
import { findProduct, findProductsByIds } from './documents.repository.js';

// The read-only queries of module documents for other modules (ADR-011): ready objects, not rows of its tables. The
// company is the one of the transaction; a product of another company is not there (RLS and the condition).

// INV-156: the product `id` of the company, for a line of an issued document (invoicing); null when the company has none.
export function getProduct(tx: CompanyTx, id: string): Promise<Product | null> {
  return findProduct(tx, id);
}

// INV-156: the products of the company among `ids`, by code; an id the company does not have is left out.
export function listProductsByIds(tx: CompanyTx, ids: readonly string[]): Promise<Product[]> {
  return findProductsByIds(tx, ids);
}
