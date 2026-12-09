// INV-226 К3: the address VIES gives for ЕИК 999000113 („ул. Тестова 5, 1000 София“) goes into the fields Улица
// (ул. Тестова), № (5), Град (София), Пощ. код (1000); a line of another shape fills nothing.
import { expect, test } from 'vitest';
import { addressPartsOf } from './vies-address';

test('К3: „ул. Тестова 5, 1000 София“ is street „ул. Тестова“, № 5, city „София“, postal code 1000', () => {
  expect(addressPartsOf('ул. Тестова 5, 1000 София')).toEqual({ street: 'ул. Тестова', streetNumber: '5', city: 'София', postalCode: '1000' });
});

test('К3: the number may carry „№“ and a letter, and the postal code may follow the city', () => {
  expect(addressPartsOf('бул. Витоша № 12А, Пловдив 4000')).toEqual({ street: 'бул. Витоша', streetNumber: '12А', city: 'Пловдив', postalCode: '4000' });
});

test('К3: a line that is not „street number, code city“ fills nothing', () => {
  expect(addressPartsOf('ж.к. Младост 1, бл. 5, вх. А, София')).toBeNull();
  expect(addressPartsOf('ул. Тестова, 1000 София')).toBeNull();
  expect(addressPartsOf('ул. Тестова 5, София')).toBeNull();
  expect(addressPartsOf('')).toBeNull();
});
