// The tables of module documents (ADR-011, L1). Today `products` (INV-156; ADR-003 §5); `documents` and
// `document_lines` come with INV-166. The foreign key to app.companies, RLS, the grants and the audit trigger are in
// the SQL migration, so this schema does not import the tables of another module.
import { PRODUCT_CODE_MAX_LENGTH, PRODUCT_KINDS, PRODUCT_NAME_MAX_LENGTH, SERVICE_CN8_CODE, UNITS } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, numeric, text, unique, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf } from '../app-schema.js';

// "Продукт" (ADR-003 §5; ADR-012 §1 т. 6): the goods or the service a line of an issued document points to, with the
// code and the unit SAF-T asks for. One code once in a company; the same code in another company is allowed (INV-156
// К4). A product is never deleted: it is stopped (`is_active` false; INV-150).
export const products = app.table(
  'products',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    // The code by the Combined Nomenclature: 8 digits, "00000000" for every service, none for goods without a code.
    cn8Code: text('cn8_code'),
    unitCode: text('unit_code').notNull(),
    // The price of a unit in euro without VAT that a new line starts with (INV-150); ADR-003 §1: numeric(18,4).
    defaultUnitPrice: numeric('default_unit_price', { precision: 18, scale: 4 }),
    // Stock is after v1 (ADR-003 §5): always false in M2, no route writes it.
    isStock: boolean('is_stock').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [
    unique('products_company_id_code_key').on(t.companyId, t.code),
    check('products_code_check', sql`length(${sql.identifier(t.code.name)}) between 1 and ${sql.raw(String(PRODUCT_CODE_MAX_LENGTH))}`),
    check('products_name_check', sql`length(${sql.identifier(t.name.name)}) between 1 and ${sql.raw(String(PRODUCT_NAME_MAX_LENGTH))}`),
    check('products_kind_check', oneOf(t.kind, PRODUCT_KINDS)),
    check('products_cn8_code_check', sql`${sql.identifier(t.cn8Code.name)} ~ '^[0-9]{8}$'`),
    // A service without a code fails too: a CHECK passes on NULL, hence the coalesce.
    check(
      'products_service_cn8_code_check',
      sql`${sql.identifier(t.kind.name)} <> 'service' or coalesce(${sql.identifier(t.cn8Code.name)}, '') = ${sql.raw(`'${SERVICE_CN8_CODE}'`)}`,
    ),
    check('products_unit_code_check', oneOf(t.unitCode, UNITS.map((u) => u.code))),
    check('products_default_unit_price_check', sql`${sql.identifier(t.defaultUnitPrice.name)} >= 0`),
  ],
);
