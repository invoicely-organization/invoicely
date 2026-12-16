// The address VIES gives for a company of another member state, split for „Добави и избери“ (companies.ts).
import { describe, expect, test } from 'vitest';
import { foreignAddressPartsOf } from './companies';

describe('the address of a company of another member state as VIES gives it', () => {
  test('the last line is the postal code and the town: „Musterstraße 1 / 10115 Berlin“', () => {
    expect(foreignAddressPartsOf('Musterstraße 1\n10115 Berlin')).toEqual({ street: 'Musterstraße 1', city: 'Berlin', postalCode: '10115' });
  });

  test('parts after a comma are read the same way; the lines before the last are the street', () => {
    expect(foreignAddressPartsOf('Bâtiment B, 12 rue de la Paix, 75002 PARIS')).toEqual({ street: 'Bâtiment B, 12 rue de la Paix', city: 'PARIS', postalCode: '75002' });
  });

  test('a postal code with letters and a space: „1012 AB Amsterdam“', () => {
    expect(foreignAddressPartsOf('Damrak 1\n1012 AB Amsterdam')).toEqual({ street: 'Damrak 1', city: 'Amsterdam', postalCode: '1012 AB' });
  });

  test('one line, or a last line with no postal code before the town, is the street alone: the town is asked', () => {
    expect(foreignAddressPartsOf('Via Roma 5 Milano')).toEqual({ street: 'Via Roma 5 Milano', city: '', postalCode: '' });
    expect(foreignAddressPartsOf('Main Street 5\nDublin')).toEqual({ street: 'Main Street 5, Dublin', city: '', postalCode: '' });
  });

  test('no address, or the „---“ of VIES, is none', () => {
    expect(foreignAddressPartsOf(null)).toBeNull();
    expect(foreignAddressPartsOf(' --- ')).toBeNull();
  });
});
