// INV-226 К10: a line typed with no product becomes a product of „Продукти и услуги“ when the invoice is issued. A
// product is goods or a service (the contract of INV-150); the task leaves which one to the line, so: its VAT says it
// when it names it (the export of goods, a service abroad), else a unit of time is a service and any other unit goods.
import { describe, expect, test } from 'vitest';
import { productKindOfLine } from './line-products';

describe('К10: the kind of the product a typed line becomes', () => {
  test('К10: „Разработка на софтуер“ by the hour is a service', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_standard_20' })).toBe('service');
  });

  test('К10: by the day, the month or the year it is a service too', () => {
    for (const unitCode of ['DAY', 'MON', 'ANN'] as const) expect(productKindOfLine({ unitCode }, { code: 'sale_standard_20' }), unitCode).toBe('service');
  });

  test('К10: by the piece or the kilo at 20% it is goods', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_standard_20' })).toBe('goods');
    expect(productKindOfLine({ unitCode: 'KGM' }, undefined)).toBe('goods');
  });

  test('К6: „0%: износ на стоки извън ЕС“ is goods, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_export_goods' })).toBe('goods');
  });

  test('К6: a service to a business in or out of the EU is a service, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_eu_services' })).toBe('service');
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_non_eu_services' })).toBe('service');
  });
});
