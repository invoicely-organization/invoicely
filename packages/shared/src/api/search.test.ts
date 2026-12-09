// INV-227 "Нова фактура: контрагент и продукт от списък при клик, търсене по име": the search of the counterparties and
// the products in the rules the api and the mocks share. К2, К3 (a counterparty by its name in Latin and a Cyrillic name
// by a Latin search) and К8 (a product the same way). The query of the api is tested against the database in
// e2e/scenarios/inv227-tarsene-po-ime-api.spec.ts.
import { describe, expect, test } from 'vitest';
import { counterpartyMatches } from './counterparties.ts';
import { productMatches } from './products.ts';
import { latinLowerOf } from './transliteration.ts';

const DSV = { name: 'ДСВ Технолоджис - ЕООД', nameLatin: 'DCV Technologies', eik: '999000152', vatNumber: null };
const KLIENT_EDNO = { name: 'Клиент Едно ООД', nameLatin: null, eik: '999000113', vatNumber: 'BG999000113' };
const KUNDE = { name: 'Kunde GmbH', nameLatin: null, eik: null, vatNumber: 'DE999000138' };

describe('INV-227: the search by name', () => {
  test('К3: latinLowerOf gives the name in small Latin letters by Закон за транслитерацията', () => {
    expect(latinLowerOf('ДСВ Технолоджис - ЕООД')).toBe('dsv tehnolodzhis - eood');
    expect(latinLowerOf('Клиент Едно ООД')).toBe('klient edno ood');
    expect(latinLowerOf('Щастливец Жоро Цонев')).toBe('shtastlivets zhoro tsonev'); // чл. 4
    expect(latinLowerOf('ДЖУЛИЯ')).toBe('dzhulia'); // чл. 5, ал. 2: "ия" at the end of a word
    expect(latinLowerOf('Kunde GmbH 999')).toBe('kunde gmbh 999');
  });

  test('К2: a counterparty is found by its name, its name in Latin, its ЕИК and its VAT number', () => {
    expect(counterpartyMatches(DSV, 'Технолоджис')).toBe(true);
    expect(counterpartyMatches(DSV, 'dcv')).toBe(true); // К2: "име на латиница"
    expect(counterpartyMatches(DSV, 'DCV Tech')).toBe(true);
    expect(counterpartyMatches(KLIENT_EDNO, '999000113')).toBe(true);
    expect(counterpartyMatches(KLIENT_EDNO, 'bg9990001')).toBe(true);
    expect(counterpartyMatches(KLIENT_EDNO, 'dcv')).toBe(false);
    expect(counterpartyMatches(KLIENT_EDNO, '')).toBe(true);
  });

  test('К3: a Cyrillic name is found by a Latin search and a Latin name by a Cyrillic one', () => {
    expect(counterpartyMatches(DSV, 'dsv')).toBe(true); // К3: "„dsv“ намира „ДСВ Технолоджис - ЕООД“"
    expect(counterpartyMatches(KLIENT_EDNO, 'klient')).toBe(true); // К3: "„klient“ намира „Клиент Едно ООД“"
    expect(counterpartyMatches(KUNDE, 'кунде')).toBe(true); // К3: "„кунде“ намира „Kunde GmbH“"
    expect(counterpartyMatches(KLIENT_EDNO, 'kunde')).toBe(false);
    expect(counterpartyMatches(KUNDE, 'klient')).toBe(false);
  });

  test('К8: a product is found by its code, its name and its name in Latin letters', () => {
    const uslugi = { code: '1', name: 'Консултантски услуги' };
    const laptop = { code: '2', name: 'Laptop Dell' };
    expect(productMatches(uslugi, 'konsult')).toBe(true); // К8: "„konsult“ намира „Консултантски услуги“"
    expect(productMatches(uslugi, 'Услуги')).toBe(true);
    expect(productMatches(laptop, 'лаптоп')).toBe(true);
    expect(productMatches(laptop, '2')).toBe(true);
    expect(productMatches(uslugi, 'laptop')).toBe(false);
    expect(productMatches(laptop, '')).toBe(true);
  });
});
