import { PRODUCT_NAME_MAX_LENGTH, type UnitCode } from '@invoicely/shared';
import { ApiError } from '../../helpers/api-error';
import { createProduct, getNextProductCode } from '../../services/generated';
import { findProductNamed, type Product, type ProductKind } from '../../services/products';
import type { VatTreatment } from '../../services/vat-treatments';
import type { InvoiceLineValues } from './invoice-values';

// The units of time: a line sold by the hour, day, month or year is a service.
const SERVICE_UNITS: readonly UnitCode[] = ['HUR', 'DAY', 'MON', 'ANN'];
// The treatments that say what is sold: the export of goods, and the services to a business abroad (INV-119).
const GOODS_TREATMENTS: readonly string[] = ['sale_export_goods'];
const SERVICE_TREATMENTS: readonly string[] = ['sale_eu_services', 'sale_non_eu_services'];
// Another user may take the next code between the ask and the write (409 PRODUCT_CODE_EXISTS): it is asked again.
const CODE_TRIES = 3;

/**
 * Whether a line typed with no product is goods or a service (a product must be one, INV-150): its VAT says it when it
 * is the export of goods or a service abroad; else a unit of time is a service and any other unit goods. The kind can
 * be changed in „Продукти и услуги“.
 */
export function productKindOfLine(line: Pick<InvoiceLineValues, 'unitCode'>, treatment: Pick<VatTreatment, 'code'> | undefined): ProductKind {
  if (treatment !== undefined && GOODS_TREATMENTS.includes(treatment.code)) return 'goods';
  if (treatment !== undefined && SERVICE_TREATMENTS.includes(treatment.code)) return 'service';
  return SERVICE_UNITS.includes(line.unitCode) ? 'service' : 'goods';
}

async function newProductOf(companyId: string, line: InvoiceLineValues, kind: ProductKind): Promise<Product> {
  for (let attempt = 1; ; attempt += 1) {
    const { code } = await getNextProductCode(companyId);
    try {
      return await createProduct(
        companyId,
        { code, name: line.description.trim(), kind, unitCode: line.unitCode, ...(line.unitPrice === null ? {} : { defaultUnitPrice: line.unitPrice }) },
        // A new key for each code: a retry after an unknown answer finds the product by its name before it gets here.
        { 'Idempotency-Key': crypto.randomUUID() },
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'PRODUCT_CODE_EXISTS') || attempt >= CODE_TRIES) throw error;
    }
  }
}

/**
 * „Издай“ keeps what was sold (INV-226 К10): every line typed with no product becomes a product of „Продукти и услуги“
 * with its unit and price, unless a product of that name is there already. The lines come back with the new products,
 * so the invoice is issued with them. A text longer than the name of a product stays only the text of its line.
 */
export async function linesWithProducts(
  companyId: string,
  lines: readonly InvoiceLineValues[],
  treatments: readonly VatTreatment[],
): Promise<InvoiceLineValues[]> {
  const out: InvoiceLineValues[] = [];
  for (const line of lines) {
    const name = line.description.trim();
    if (line.product !== null || name === '' || name.length > PRODUCT_NAME_MAX_LENGTH || (await findProductNamed(companyId, name)) !== undefined) {
      out.push(line);
      continue;
    }
    const kind = productKindOfLine(line, treatments.find((treatment) => treatment.id === line.vatTreatmentId));
    out.push({ ...line, product: await newProductOf(companyId, line, kind) });
  }
  return out;
}
