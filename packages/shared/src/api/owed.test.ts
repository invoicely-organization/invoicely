// The contract of „дължи“: what each counterparty of a company owes on its sales documents.
import { describe, expect, test } from 'vitest';
import { owedSchema } from './owed.ts';
import { routes } from './routes.ts';

const ALFA = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';
const NORDWIND = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c52';

describe('what the counterparties of a company owe', () => {
  test('a sum in euro cents for each counterparty that owes', () => {
    const owed = { items: [{ counterpartyId: ALFA, owedEurCents: 114_000 }, { counterpartyId: NORDWIND, owedEurCents: 378_000 }] };
    expect(owedSchema.parse(owed)).toEqual(owed);
  });

  test('a company nobody owes has no rows', () => {
    expect(owedSchema.safeParse({ items: [] }).success).toBe(true);
  });

  test('an unpaid credit note alone is a sum below zero', () => {
    expect(owedSchema.safeParse({ items: [{ counterpartyId: ALFA, owedEurCents: -6_000 }] }).success).toBe(true);
  });

  test('the sum is whole cents of a counterparty, not a text and not a fraction', () => {
    expect(owedSchema.safeParse({ items: [{ counterpartyId: ALFA, owedEurCents: 1140.5 }] }).success).toBe(false);
    expect(owedSchema.safeParse({ items: [{ counterpartyId: ALFA, owedEurCents: '114000' }] }).success).toBe(false);
    expect(owedSchema.safeParse({ items: [{ counterpartyId: 'alfa', owedEurCents: 114_000 }] }).success).toBe(false);
    expect(owedSchema.safeParse({ items: [{ owedEurCents: 114_000 }] }).success).toBe(false);
  });
});

describe('the route of „дължи“ is in the registry', () => {
  test('a reading of the company, of the module that owns the issued documents, without Idempotency-Key', () => {
    const route = routes.find((r) => r.path === '/companies/{companyId}/owed');
    expect(route).toMatchObject({ name: 'listOwed', method: 'GET', module: 'invoicing', access: 'read', idempotencyKey: false });
  });
});
