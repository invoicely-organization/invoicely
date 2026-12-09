// INV-227 К13 (in place of INV-226 К3, which split only a made-up form): the address VIES gives for a Bulgarian
// company, in one line „<address> обл.<ОБЛАСТ>, гр.<ГРАД> <code>“, goes into the fields Улица, №, Град and Пощ. код;
// the region does not. The lines are the real answers of VIES (REST, 09.12.2026) quoted in the task.
import { expect, test } from 'vitest';
import { addressPartsOf } from './vies-address';

test('К13: „Марагидик  №19 ет.2 ап.офис 1 обл.БУРГАС, гр.БУРГАС 8000“ is Марагидик, 19 ет.2 ап.офис 1, БУРГАС, 8000', () => {
  expect(addressPartsOf('Марагидик  №19 ет.2 ап.офис 1 обл.БУРГАС, гр.БУРГАС 8000')).toEqual({
    street: 'Марагидик',
    streetNumber: '19 ет.2 ап.офис 1',
    city: 'БУРГАС',
    postalCode: '8000',
  });
});

test('К13: the street is before „№“ and the number after it, up to „обл.“; the spaces are joined, the text kept as VIES gives it', () => {
  expect(addressPartsOf('ул. КУКУШ  №1 обл.СОФИЯ, гр.СОФИЯ 1309')).toEqual({ street: 'ул. КУКУШ', streetNumber: '1', city: 'СОФИЯ', postalCode: '1309' });
  expect(addressPartsOf('бул.  "Цариградско шосе"  №115и обл.СОФИЯ, гр.СОФИЯ 1784')).toEqual({
    street: 'бул. "Цариградско шосе"',
    streetNumber: '115и',
    city: 'СОФИЯ',
    postalCode: '1784',
  });
  expect(addressPartsOf(' жк Малинова долина Донка Ушлинова  №2 бл.сграда 4 ет.+1 ап.помещение 411 обл.СОФИЯ, гр.СОФИЯ 1766')).toEqual({
    street: 'жк Малинова долина Донка Ушлинова',
    streetNumber: '2 бл.сграда 4 ет.+1 ап.помещение 411',
    city: 'СОФИЯ',
    postalCode: '1766',
  });
  expect(addressPartsOf(' жк ж.к. Банишора ул. Скопие  №1А обл.СОФИЯ, гр.СОФИЯ 1233')).toEqual({
    street: 'жк ж.к. Банишора ул. Скопие',
    streetNumber: '1А',
    city: 'СОФИЯ',
    postalCode: '1233',
  });
  expect(addressPartsOf('Тодор Александров  №117 обл.СОФИЯ, гр.СОФИЯ 1303')).toEqual({
    street: 'Тодор Александров',
    streetNumber: '117',
    city: 'СОФИЯ',
    postalCode: '1303',
  });
  expect(addressPartsOf('ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000')).toEqual({ street: 'ул. Тестова', streetNumber: '5 ет.2', city: 'СОФИЯ', postalCode: '1000' });
});

test('К13: an address without „№“ goes whole into Улица; the city and the postal code are still filled', () => {
  expect(addressPartsOf(' жк МЛАДОСТ 4, Бизнес Парк София, сграда 6 обл.СОФИЯ, гр.СОФИЯ 1766')).toEqual({
    street: 'жк МЛАДОСТ 4, Бизнес Парк София, сграда 6',
    streetNumber: '',
    city: 'СОФИЯ',
    postalCode: '1766',
  });
});

test('К13: a village keeps „с.“ in Град', () => {
  expect(addressPartsOf('ул. Първа  №3 обл.ПЛОВДИВ, с.ЦАЛАПИЦА 4123')).toEqual({ street: 'ул. Първа', streetNumber: '3', city: 'с.ЦАЛАПИЦА', postalCode: '4123' });
});

test('К13: no address in VIES („---“ or nothing) fills nothing; a line of another shape goes whole into Улица', () => {
  expect(addressPartsOf('---')).toBeNull();
  expect(addressPartsOf('  ')).toBeNull();
  expect(addressPartsOf('Hauptstraße 1, 10115 Berlin')).toEqual({ street: 'Hauptstraße 1, 10115 Berlin', streetNumber: '', city: '', postalCode: '' });
});
