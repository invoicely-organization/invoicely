import type { CreateProductInput, Currency, NewProduct, UnitCode } from '@invoicely/shared';
import { DEFAULT_UNIT_CODE, EURO } from '@invoicely/shared';
import type { CreateProductBody } from '../../services/generated/model';
import type { Product, ProductChanges, ProductKind } from '../../services/products';

/** The fields of „Нов продукт или услуга“ as the form holds them: an empty text is no price and no code by КН. */
export interface ProductValues {
  readonly name: string;
  readonly defaultUnitPrice: string;
  /** The currency of the price: the euro until another is chosen. */
  readonly priceCurrency: Currency;
  readonly kind: ProductKind;
  readonly code: string;
  readonly unitCode: UnitCode;
  readonly cn8Code: string;
}

/** The fields the collapsed part of the dialog hides; an error of one of them opens it. */
export const DETAIL_FIELDS = ['kind', 'code', 'unitCode', 'cn8Code'] as const;
export type DetailField = (typeof DETAIL_FIELDS)[number];

// A new product is a service by the hour (the sketch: „вид услуга · код 3 · мярка час“); the code comes from the api.
export function newProductValues(name: string): ProductValues {
  return { name, defaultUnitPrice: '', priceCurrency: EURO, kind: 'service', code: '', unitCode: DEFAULT_UNIT_CODE.service, cn8Code: '' };
}

// The code by КН of a service is fixed ("00000000") and is not a field of the form.
export function valuesOf(product: Product): ProductValues {
  return {
    name: product.name,
    defaultUnitPrice: product.defaultUnitPrice ?? '',
    priceCurrency: product.priceCurrency,
    kind: product.kind,
    code: product.code,
    unitCode: product.unitCode,
    cn8Code: product.kind === 'goods' ? (product.cn8Code ?? '') : '',
  };
}

/** The values of the form, whatever of them the form has not been given yet. */
export function filledValues(values: CreateProductInput): ProductValues {
  return {
    name: values.name,
    defaultUnitPrice: values.defaultUnitPrice ?? '',
    priceCurrency: values.priceCurrency ?? EURO,
    kind: values.kind,
    code: values.code,
    unitCode: values.unitCode ?? DEFAULT_UNIT_CODE[values.kind],
    cn8Code: values.cn8Code ?? '',
  };
}

/** The body of the POST: a service sends no code by КН, and no price is not sent. */
export function createBodyOf(product: NewProduct): CreateProductBody {
  return {
    code: product.code,
    name: product.name,
    kind: product.kind,
    unitCode: product.unitCode,
    ...(product.kind === 'goods' && product.cn8Code !== null ? { cn8Code: product.cn8Code } : {}),
    ...(product.defaultUnitPrice === null ? {} : { defaultUnitPrice: product.defaultUnitPrice }),
    priceCurrency: product.priceCurrency,
  };
}

/** Only what differs from the product that was opened (the changed fields with the version). */
export function changesOf(base: Product, next: NewProduct): ProductChanges {
  return {
    ...(next.name === base.name ? {} : { name: next.name }),
    ...(next.defaultUnitPrice === base.defaultUnitPrice ? {} : { defaultUnitPrice: next.defaultUnitPrice }),
    ...(next.priceCurrency === base.priceCurrency ? {} : { priceCurrency: next.priceCurrency }),
    ...(next.kind === base.kind ? {} : { kind: next.kind }),
    ...(next.code === base.code ? {} : { code: next.code }),
    ...(next.unitCode === base.unitCode ? {} : { unitCode: next.unitCode }),
    ...(next.cn8Code === base.cn8Code ? {} : { cn8Code: next.cn8Code }),
  };
}

/** After a colleague's change: what I typed stays, and every field I did not touch takes his value. */
export function withMyChanges(base: ProductValues, mine: ProductValues, theirs: ProductValues): ProductValues {
  const pick = <K extends keyof ProductValues>(field: K): ProductValues[K] => (mine[field] === base[field] ? theirs[field] : mine[field]);
  return {
    name: pick('name'),
    defaultUnitPrice: pick('defaultUnitPrice'),
    priceCurrency: pick('priceCurrency'),
    kind: pick('kind'),
    code: pick('code'),
    unitCode: pick('unitCode'),
    cn8Code: pick('cn8Code'),
  };
}
