import { describe, expect, it } from 'vitest';
import { COMPANY_SECTION_GROUPS, groupOfPath, showsSections } from './company-sections';

describe('the groups of the sections of a company', () => {
  it('are „Продажби“, „Разходи“ and „Фирмата“ today, each with its sections in their order', () => {
    expect(COMPANY_SECTION_GROUPS.map((group) => [group.id, group.sections.map((section) => section.id)])).toEqual([
      ['sales', ['sales', 'counterparties', 'products']],
      ['expenses', ['expenses']],
      ['accounting', ['posting', 'journal', 'trial-balance', 'accounts']],
      ['company', ['data', 'bank-accounts']],
    ]);
  });
});

describe('groupOfPath', () => {
  it('finds the group of the open section, also on a screen under the section', () => {
    expect(groupOfPath('/c/7/sales')).toBe('sales');
    expect(groupOfPath('/c/7/sales/invoices/9/edit')).toBe('sales');
    expect(groupOfPath('/c/7/counterparties/new')).toBe('sales');
    expect(groupOfPath('/c/7/products')).toBe('sales');
    expect(groupOfPath('/c/7/expenses')).toBe('expenses');
    expect(groupOfPath('/c/7/bank-accounts')).toBe('company');
  });

  it('takes the address of the company itself as „Данни на фирмата“', () => {
    expect(groupOfPath('/c/7')).toBe('company');
    expect(groupOfPath('/c/7/')).toBe('company');
  });

  it('finds no group outside the sections of a company', () => {
    expect(groupOfPath('/w/3/people')).toBeUndefined();
    expect(groupOfPath('/c/7/sales-archive')).toBeUndefined();
  });
});

describe('showsSections', () => {
  it('keeps the group of the open section unfolded, whatever was clicked', () => {
    expect(showsSections('sales', 'sales', [])).toBe(true);
  });

  it('folds another group until its name is clicked', () => {
    expect(showsSections('company', 'sales', [])).toBe(false);
    expect(showsSections('company', 'sales', ['company'])).toBe(true);
  });
});
