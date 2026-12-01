// INV-91 К3: "Когато тестът на собствеността прочете packages/db/owners.ts, тогава собственик на chart_accounts и
// chart_templates е модулът chart, а модул accounts и таблици accounts и account_templates няма."
// ADR-011 (30.11.2026), row L0 chart: "chart_accounts, chart_templates, categories, posting_rules,
// company_posting_rules, vat_treatments, parameters".
import { describe, expect, test } from 'vitest';
import { owners } from './owners.js';

type Pair = { table: string; owner: string };

// owners.ts is module -> its tables (INV-65); the table -> module shape is accepted too, as in owners.test.ts.
function ownerPairs(value: unknown): Pair[] {
  const pairs: Pair[] = [];
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string') pairs.push({ table: key, owner: v });
    else if (Array.isArray(v)) for (const t of v) pairs.push({ table: String(t), owner: key });
  }
  return pairs;
}

const ownersOf = (table: string): string[] => ownerPairs(owners).filter((p) => p.table === table).map((p) => p.owner);
const moduleNames = (): string[] => [...new Set(ownerPairs(owners).map((p) => p.owner).concat(Object.keys(owners)))];

describe('К3: owners.ts gives the chart of accounts to module chart', () => {
  test('К3: chart_accounts is owned by module chart', () => {
    expect(ownersOf('chart_accounts')).toEqual(['chart']); // К3; ADR-011 row chart
  });

  test('К3: chart_templates is owned by module chart', () => {
    expect(ownersOf('chart_templates')).toEqual(['chart']); // К3; ADR-011 row chart
  });

  test('К3: module chart owns exactly the tables of its ADR-011 row', () => {
    const tables = ownerPairs(owners).filter((p) => p.owner === 'chart').map((p) => p.table).sort();
    // ADR-011 "Нивата и модулите", L0 chart; Какво: "Сменяме само имената" (the other five tables stay)
    expect(tables).toEqual(
      ['categories', 'chart_accounts', 'chart_templates', 'company_posting_rules', 'parameters', 'posting_rules', 'vat_treatments'],
    );
  });

  test('К3: there is no module accounts in owners.ts', () => {
    expect(moduleNames()).not.toContain('accounts'); // К3: "модул accounts ... няма"
  });

  test('К3: there are no tables accounts and account_templates in owners.ts', () => {
    expect(ownersOf('accounts')).toEqual([]); // К3: "таблици accounts ... няма"
    expect(ownersOf('account_templates')).toEqual([]); // К3: "... и account_templates няма"
  });

  test('К3: bank_accounts keeps its name (the rename does not touch bank accounts)', () => {
    // Какво: "bank_accounts | остава същото". Its owner moved to companies with INV-92 (ADR-011, 30.11.2026: "Банковите
    // сметки на фирмата са в companies (L0)").
    expect(ownersOf('bank_accounts')).toEqual(['companies']);
  });
});
