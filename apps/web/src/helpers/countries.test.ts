// INV-223 К2, К6: the name of a country in the list of the counterparties, and the countries of „Държава“ by type.
import { expect, test } from 'vitest';
import { countryName, EU_COUNTRIES_ABROAD, NON_EU_COUNTRIES } from './countries';

test('К2: a country is shown by its name in Bulgarian; an unknown code as it is', () => {
  expect(countryName('BG')).toBe('България');
  expect(countryName('DE')).toBe('Германия');
  expect(countryName('CH')).toBe('Швейцария');
  expect(countryName('not a code')).toBe('not a code');
});

test('К6: „Фирма от ЕС“ chooses among the 26 member states without Bulgaria; „Фирма извън ЕС“ among the rest', () => {
  const eu = EU_COUNTRIES_ABROAD.map((c) => c.code);
  const other = NON_EU_COUNTRIES.map((c) => c.code);
  expect(eu).toHaveLength(26);
  expect(eu).toContain('DE');
  expect(eu).toContain('GR');
  expect(eu).not.toContain('BG');
  expect(other).toContain('CH');
  expect(other).toContain('US');
  expect(other).toContain('GB');
  expect(other.filter((code) => eu.includes(code) || code === 'BG')).toEqual([]);
  expect(new Set(other).size).toBe(other.length);
});

test('К6: the countries are in the order of their names', () => {
  const names = EU_COUNTRIES_ABROAD.map((c) => c.name);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'bg')));
  expect(names[0]).toBe('Австрия');
});
