// INV-227 "Нова фактура: контрагент и продукт от списък при клик, търсене по име": the search of the api against the
// local stack (the api of the PR and the database). К2, К3 (GET /counterparties?q=), К8 (GET /products?q=) and the SQL
// function app.latin_lower of migration 0040 against `latinLowerOf` of packages/shared, which the mocks use.
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { query } from '../support/db';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A } from '../support/companies';
import {
  createCounterparty, expectContract, itemsOf, KLIENT_DVE, KLIENT_EDNO, KUNDE, listCounterparties,
} from '../support/counterparties';
import { createProduct, LAPTOP, listProducts, productsOfAnswer, USLUGI } from '../support/products';
import { latinLowerOf } from '../../packages/shared/src/api/transliteration.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string }>;

// Йоан's counterparty on staging (09.12.2026), with a made-up ЕИК: the name in Cyrillic, the name in Latin "DCV".
const DSV = { type: 'bg_company', name: 'ДСВ Технолоджис - ЕООД', nameLatin: 'DCV Technologies', eik: '999000152' } as const;
const OBUCHENIE = { code: '3', name: 'Обучение', kind: 'service', unitCode: 'HUR', defaultUnitPrice: '60' } as const;

// Мария with Фирма А ЕООД and the four counterparties of К2 and К3.
async function mariaWithCounterparties(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  for (const c of [DSV, KLIENT_EDNO, KLIENT_DVE, KUNDE]) await createCounterparty(token, companyId, c);
  const names = async (q: string) => {
    const r = await listCounterparties(token, companyId, { q });
    expect(r.status).toBe(200);
    expectContract('listCounterparties', r);
    return itemsOf(r).map((c) => c.name);
  };
  return { names };
}

test('К2: GET /counterparties?q= finds by the name, the name in Latin, the ЕИК and the VAT number', async ({ kantora }) => {
  const { names } = await mariaWithCounterparties(kantora);
  expect(await names('dcv')).toEqual(['ДСВ Технолоджис - ЕООД']); // К2: "име на латиница"
  expect(await names('технолоджис')).toEqual(['ДСВ Технолоджис - ЕООД']); // К2: "име"
  expect(await names('999000113')).toEqual(['Клиент Едно ООД']); // К2: "ЕИК"
  expect(await names('de999')).toEqual(['Kunde GmbH']); // К2: "ДДС номер"
  expect(await names('zzz')).toEqual([]);
});

test('К3: GET /counterparties?q= finds a Cyrillic name by a Latin search and a Latin name by a Cyrillic one', async ({ kantora }) => {
  const { names } = await mariaWithCounterparties(kantora);
  expect(await names('dsv')).toEqual(['ДСВ Технолоджис - ЕООД']); // К3: "„dsv“ намира „ДСВ Технолоджис - ЕООД“"
  expect(await names('klient')).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']); // К3: "„klient“ намира ..."
  expect(await names('кунде')).toEqual(['Kunde GmbH']); // К3: "„кунде“ намира „Kunde GmbH“"
  expect(await names('Klient Edno')).toEqual(['Клиент Едно ООД']);
});

test('К8: GET /products?q= finds by the code, the name and a Cyrillic name by a Latin search', async ({ kantora }) => {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  for (const p of [USLUGI, LAPTOP, OBUCHENIE]) await createProduct(token, companyId, p);
  const names = async (q: string) => {
    const r = await listProducts(token, companyId, { q, active: 'true' });
    expect(r.status).toBe(200);
    expectContract('listProducts', r);
    return productsOfAnswer(r).map((p) => p.name);
  };
  expect(await names('konsult')).toEqual(['Консултантски услуги']); // К8: "„konsult“ намира „Консултантски услуги“"
  expect(await names('laptop')).toEqual(['Лаптоп']);
  expect(await names('обуч')).toEqual(['Обучение']); // К8: "в чието име ... се среща написаното"
  expect(await names('3')).toEqual(['Обучение']); // К8: "или код"
  expect(await names('')).toEqual(['Консултантски услуги', 'Лаптоп', 'Обучение']);
});

test('К3: app.latin_lower of the database gives what latinLowerOf gives, for every letter and "ия" at the end of a word', async () => {
  const samples = [
    'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯ', 'абвгдежзийклмнопрстуфхцчшщъьюя', 'Джулия', 'ДЖУЛИЯ', 'Ямбол ия', 'Мариян',
    'България.', 'Българияx', 'ия1', 'ДСВ Технолоджис - ЕООД', 'Kunde GmbH 999', 'ѝ', '',
  ];
  const rows = await query<{ latin: string }>(
    'select app.latin_lower(s) as latin from unnest($1::text[]) with ordinality as u(s, n) order by n',
    [samples],
  );
  expect(rows.map((r) => r.latin)).toEqual(samples.map(latinLowerOf));
});
