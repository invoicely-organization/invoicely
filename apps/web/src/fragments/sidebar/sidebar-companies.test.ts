import { describe, expect, it } from 'vitest';
import { sidebarCompanies, showsCompanySearch } from './sidebar-companies';

const company = (name: string, eik: string) => ({ id: eik, name, eik });

describe('sidebarCompanies', () => {
  it('lists the companies by the Bulgarian alphabet, whatever the case of the first letter', () => {
    const list = [company('Яна ЕООД', '1'), company('бета ООД', '2'), company('Ален Мак АД', '3'), company('Вега АД', '4')];
    expect(sidebarCompanies(list, '').map((c) => c.name)).toEqual(['Ален Мак АД', 'бета ООД', 'Вега АД', 'Яна ЕООД']);
  });

  const many = [company('Петров Строй ЕООД', '175074752'), company('Ален Мак АД', '200111222'), company('Строителна Група АД', '831234567')];

  it('finds a company by a part of its name, in any case', () => {
    expect(sidebarCompanies(many, '  строй ').map((c) => c.name)).toEqual(['Петров Строй ЕООД']);
    expect(sidebarCompanies(many, 'СТРОИ').map((c) => c.name)).toEqual(['Строителна Група АД']);
  });

  it('finds a company by a part of its ЕИК', () => {
    expect(sidebarCompanies(many, '2001').map((c) => c.name)).toEqual(['Ален Мак АД']);
  });

  it('finds nothing for a text that is in no name and no ЕИК', () => {
    expect(sidebarCompanies(many, 'Яна')).toEqual([]);
  });
});

describe('showsCompanySearch', () => {
  it('shows the search over the companies only when they are more than 6', () => {
    expect(showsCompanySearch(6)).toBe(false);
    expect(showsCompanySearch(7)).toBe(true);
  });
});
