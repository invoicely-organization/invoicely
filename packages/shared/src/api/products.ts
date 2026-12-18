import { z } from 'zod';
import { CURRENCIES, EURO, UNITS, type UnitCode } from '../enums.ts';
import {
  REQUIRED_FIELD_MESSAGE,
  companyParamsSchema,
  listOf,
  listQuerySchema,
  requiredOr,
  uuidSchema,
  versionSchema,
  fxRateSchema,
  localDateSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';
import { latinLowerOf, matchesSearch } from './transliteration.ts';

// The products of a company: the goods and services the lines of an issued document point to, with a code and a unit
// for SAF-T. A product is never deleted: it is stopped (`isActive` false) and is not offered in new lines.

// The kind of a product (`kind`): goods (Стока) or a service (Услуга).
export const PRODUCT_KINDS = ['goods', 'service'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

// The code of the Combined Nomenclature of every service: services have 00000000.
export const SERVICE_CN8_CODE = '00000000';

// The unit a product gets when none is given: H87 брой for goods, HUR час for a service.
export const DEFAULT_UNIT_CODE: Readonly<Record<ProductKind, UnitCode>> = { goods: 'H87', service: 'HUR' };

// SAF-T identifiers are up to 35 characters; the code of a product is its ProductCode.
export const PRODUCT_CODE_MAX_LENGTH = 35;
export const PRODUCT_NAME_MAX_LENGTH = 200;

// The texts of the errors; "Задължително поле" is REQUIRED_FIELD_MESSAGE of primitives.ts.
export const CN8_CODE_MESSAGE = 'Кодът по КН е 8 цифри';
export const UNIT_PRICE_MESSAGE = 'Въведи цена с до 4 знака след запетаята';
export const PRODUCT_CODE_TOO_LONG_MESSAGE = `Кодът е до ${PRODUCT_CODE_MAX_LENGTH} знака`;
export const PRODUCT_NAME_TOO_LONG_MESSAGE = `Името е до ${PRODUCT_NAME_MAX_LENGTH} знака`;
export const SERVICE_CN8_CODE_MESSAGE = `Услугата е с код по КН ${SERVICE_CN8_CODE}`;
export const UNIT_CODE_MESSAGE = 'Избери мерна единица от списъка';
export const PRODUCT_KIND_MESSAGE = 'Избери стока или услуга';
export const PRICE_CURRENCY_MESSAGE = 'Избери валута от списъка';

// The message of 409 PRODUCT_CODE_EXISTS: "Вече има продукт с код 1".
export function productCodeExistsMessage(code: string): string {
  return `Вече има продукт с код ${code}`;
}

const UNIT_CODES: readonly UnitCode[] = UNITS.map((u) => u.code);

// Up to 35 characters, without spaces at the start and the end: " 1 " is "1".
const productCodeSchema = z
  .string({ error: requiredOr(REQUIRED_FIELD_MESSAGE) })
  .trim()
  .min(1, REQUIRED_FIELD_MESSAGE)
  .max(PRODUCT_CODE_MAX_LENGTH, PRODUCT_CODE_TOO_LONG_MESSAGE);

const productNameSchema = z
  .string({ error: requiredOr(REQUIRED_FIELD_MESSAGE) })
  .min(1, REQUIRED_FIELD_MESSAGE)
  .max(PRODUCT_NAME_MAX_LENGTH, PRODUCT_NAME_TOO_LONG_MESSAGE);

const productKindSchema = z.enum(PRODUCT_KINDS, { error: requiredOr(PRODUCT_KIND_MESSAGE) });

const unitCodeSchema = z.enum(UNIT_CODES, { error: requiredOr(UNIT_CODE_MESSAGE) });

// The code by the Combined Nomenclature as entered: exactly 8 digits, or empty (no code).
const cn8CodeInputSchema = z.string({ error: CN8_CODE_MESSAGE }).regex(/^(\d{8})?$/, CN8_CODE_MESSAGE);

// The price of a unit without VAT, in the currency of the price (`priceCurrency`): text with a decimal point, up to 4 decimals, not negative (numeric(18,4)
// in the database: up to 14 digits before the point). A number is refused. Empty is no price.
const unitPriceInputSchema = z
  .string({ error: UNIT_PRICE_MESSAGE })
  .regex(/^(\d{1,14}(\.\d{1,4})?)?$/, UNIT_PRICE_MESSAGE);

// The price of a unit in an answer.
export const unitPriceSchema = z.string().regex(/^\d{1,14}(\.\d{1,4})?$/);

// The currency of the price of a product, chosen by the person: one of the currencies of a document, the euro when none
// is given. A line takes the price only in a document of this currency.
const priceCurrencySchema = z.enum(CURRENCIES, { error: requiredOr(PRICE_CURRENCY_MESSAGE) });

// A product in an answer. `cn8Code` is "00000000" for a service and null for goods without a code; `defaultUnitPrice`
// is null without a price, which is in `priceCurrency`.
export const productSchema = z.object({
  id: uuidSchema,
  code: z.string().min(1).max(PRODUCT_CODE_MAX_LENGTH),
  name: z.string().min(1).max(PRODUCT_NAME_MAX_LENGTH),
  kind: z.enum(PRODUCT_KINDS),
  unitCode: z.enum(UNIT_CODES),
  cn8Code: z.string().regex(/^\d{8}$/).nullable(),
  defaultUnitPrice: unitPriceSchema.nullable(),
  priceCurrency: z.enum(CURRENCIES),
  isActive: z.boolean(),
  version: versionSchema,
});
export type Product = z.infer<typeof productSchema>;

// A service takes no code by the Combined Nomenclature: only empty or "00000000".
function refuseServiceCn8Code(
  value: { kind?: ProductKind | undefined; cn8Code?: string | undefined },
  ctx: z.RefinementCtx,
): void {
  if (value.kind === 'service' && value.cn8Code !== undefined && value.cn8Code !== '' && value.cn8Code !== SERVICE_CN8_CODE) {
    ctx.addIssue({ code: 'custom', path: ['cn8Code'], message: SERVICE_CN8_CODE_MESSAGE, input: value.cn8Code });
  }
}

// The body of POST /products. Its output is the product to create: the code trimmed, the unit by the kind when none is
// given, "00000000" for a service, null for an empty code or price, the euro
// for a price without a currency, `isActive` true when not given.
export const createProductSchema = z
  .object({
    code: productCodeSchema,
    name: productNameSchema,
    kind: productKindSchema,
    unitCode: unitCodeSchema.optional(),
    cn8Code: cn8CodeInputSchema.optional(),
    defaultUnitPrice: unitPriceInputSchema.optional(),
    priceCurrency: priceCurrencySchema.default(EURO),
    isActive: z.boolean().default(true),
  })
  .superRefine(refuseServiceCn8Code)
  .transform((p) => ({
    code: p.code,
    name: p.name,
    kind: p.kind,
    unitCode: p.unitCode ?? DEFAULT_UNIT_CODE[p.kind],
    cn8Code: p.kind === 'service' ? SERVICE_CN8_CODE : p.cn8Code === undefined || p.cn8Code === '' ? null : p.cn8Code,
    defaultUnitPrice: p.defaultUnitPrice === undefined || p.defaultUnitPrice === '' ? null : p.defaultUnitPrice,
    priceCurrency: p.priceCurrency,
    isActive: p.isActive,
  }));
export type CreateProductInput = z.input<typeof createProductSchema>;
export type NewProduct = z.output<typeof createProductSchema>;

// The body of PATCH /products/{productId}: the changed fields with the `version` the client read (an old
// version answers 409 VERSION_CONFLICT). `isActive` false stops the product, true starts it again. An empty or
// null `cn8Code` or `defaultUnitPrice` clears it. The schema sees only the body, so the rules that need the stored
// product are applied by the api and, the same way, by the mock: a body without `kind` that gives a stored
// service a code other than "00000000" answers 400 VALIDATION_FAILED on `cn8Code`; a service that becomes goods without
// a new code gets null; the unit goes by the kind.
export const updateProductSchema = z
  .object({
    version: versionSchema,
    code: productCodeSchema.optional(),
    name: productNameSchema.optional(),
    kind: productKindSchema.optional(),
    unitCode: unitCodeSchema.optional(),
    cn8Code: cn8CodeInputSchema.nullable().optional(),
    defaultUnitPrice: unitPriceInputSchema.nullable().optional(),
    priceCurrency: priceCurrencySchema.optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((p, ctx) => refuseServiceCn8Code({ kind: p.kind, cn8Code: p.cn8Code ?? undefined }, ctx))
  .transform((p) => ({
    ...p,
    ...(p.cn8Code === '' ? { cn8Code: null } : {}),
    ...(p.defaultUnitPrice === '' ? { defaultUnitPrice: null } : {}),
  }));
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type ProductChanges = z.output<typeof updateProductSchema>;

// Whether a product matches `q` (`searchTermsOf`): its code or its name, also in small Latin letters (`latinLowerOf`:
// "konsult" finds "Консултантски услуги"), contains one of the terms of `q`, as the query of the api.
export function productMatches(p: Pick<Product, 'code' | 'name'>, q: string): boolean {
  return matchesSearch([p.code, p.name, latinLowerOf(p.name)], q);
}

// The query of the list: `q` searches the code and the name (`productMatches`), `active=true` gives only the active
// products; pages of 100, ordered by the code.
export const PRODUCTS_PAGE_SIZE = 100;
export const productsQuerySchema = listQuerySchema.extend({
  q: z.string().trim().max(PRODUCT_NAME_MAX_LENGTH).optional(),
  active: z.enum(['true']).optional(),
});

export const productParamsSchema = companyParamsSchema.extend({ productId: uuidSchema });

// The proposed code of a new product: the next number after the largest number among the codes of the company.
export const nextProductCodeSchema = z.object({ code: z.string().min(1).max(PRODUCT_CODE_MAX_LENGTH) });
export type NextProductCode = z.infer<typeof nextProductCodeSchema>;

export const listProducts = {
  name: 'listProducts',
  method: 'GET',
  path: '/companies/{companyId}/products',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: productsQuerySchema,
  response: listOf(productSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const createProduct = {
  name: 'createProduct',
  method: 'POST',
  path: '/companies/{companyId}/products',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createProductSchema,
  response: productSchema,
  errors: [
    'VALIDATION_FAILED',
    'FORBIDDEN',
    'IDEMPOTENCY_KEY_REQUIRED',
    'IDEMPOTENCY_KEY_REUSED',
    'PRODUCT_CODE_EXISTS',
  ],
} as const satisfies ApiRoute;

export const getNextProductCode = {
  name: 'getNextProductCode',
  method: 'GET',
  path: '/companies/{companyId}/products/next-code',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: nextProductCodeSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const getProduct = {
  name: 'getProduct',
  method: 'GET',
  path: '/companies/{companyId}/products/{productId}',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: productParamsSchema,
  response: productSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

// The query of the price of a product in the currency of a document: the currency and the day whose rates of the ECB
// turn it (the date of the tax event of the document).
export const productPriceQuerySchema = z.object({ currency: z.enum(CURRENCIES), date: localDateSchema });

// A rate of the ECB the price was turned by: units of `currency` for one euro, published on `rateDate`.
export const productPriceRateSchema = z.object({ currency: z.enum(CURRENCIES), rate: fxRateSchema, rateDate: localDateSchema });

// The price of a product in the currency asked. `unitPrice` is the price of the product turned through the euro by the
// rates of the ECB for the day (the last ones published on it or before it), with the decimals of the price; the same
// price when the currency is the one of the product; null when the product has no price, or while a rate for the day
// is not published yet (`missingRate` is then the currency without it: the price is not guessed). `rates` are the
// rates it was turned by, none for a price in the euro or in its own currency.
export const productPriceSchema = z.object({
  unitPrice: unitPriceSchema.nullable(),
  currency: z.enum(CURRENCIES),
  productPrice: unitPriceSchema.nullable(),
  productCurrency: z.enum(CURRENCIES),
  rates: z.array(productPriceRateSchema),
  missingRate: z.enum(CURRENCIES).nullable(),
});
export type ProductPrice = z.infer<typeof productPriceSchema>;

export const getProductPrice = {
  name: 'getProductPrice',
  method: 'GET',
  path: '/companies/{companyId}/products/{productId}/price',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: productParamsSchema,
  query: productPriceQuerySchema,
  response: productPriceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

export const updateProduct = {
  name: 'updateProduct',
  method: 'PATCH',
  path: '/companies/{companyId}/products/{productId}',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: productParamsSchema,
  body: updateProductSchema,
  response: productSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'PRODUCT_CODE_EXISTS'],
} as const satisfies ApiRoute;
