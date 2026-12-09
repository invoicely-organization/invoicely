// INV-226 К6: the rows of the VAT under „Общо“. A supply without VAT is named by its ground, as the task writes it:
// „Без ДДС, чл. 21, ал. 2 ЗДДС“ in place of „ДДС 20%“. The titles and grounds are those of the reference table
// vat_treatments (packages/db/reference/vat_treatments.json).
import { expect, test } from 'vitest';
import { vatRowLabel } from './invoice-totals';

const row = (title: string, vatRateBp: number | null, legalBasis: string | null) => ({
  vatTreatmentId: '019a0000-0000-7000-8000-000000000020',
  title,
  vatRateBp,
  legalBasis,
  netCents: 100_000,
  vatCents: 0,
});

test('К6: a service to a client outside the EU is „Без ДДС, чл. 21, ал. 2 ЗДДС“', () => {
  expect(vatRowLabel(row('Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС'))).toBe('Без ДДС, чл. 21, ал. 2 ЗДДС');
});

test('К6: the rate of 20% stays „ДДС 20%“', () => {
  expect(vatRowLabel(row('20%', 2000, null))).toBe('ДДС 20%');
});

test('a supply at 0% keeps its rate in the name: „ДДС 0%: износ на стоки извън ЕС“', () => {
  expect(vatRowLabel(row('0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС'))).toBe('ДДС 0%: износ на стоки извън ЕС');
});
