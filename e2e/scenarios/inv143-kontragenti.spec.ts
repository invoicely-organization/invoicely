// INV-143 "API: контрагенти с IBAN и проверка във VIES": one test per criterion against the local stack (the api of the
// PR, Supabase Auth, the database, the fake VIES of e2e/fixtures/vies.json). No browser: the screen is INV-138, the
// wiring and the scenarios INV-147. Every answer passes the schema of its route of packages/shared (`expectContract`).
// The contract these tests assume is at the top of e2e/support/counterparties.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../support/test';
import { isLocal, repoRoot } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import { addColleague, createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { apiLogLines } from '../support/findings';
import {
  checkVies, counterpartiesOf, counterpartyPath, CP, createCounterparty, errorOf, EU_WITHOUT_VAT, expectContract,
  getCounterparty, ibansOf, itemsOf, KLIENT_DVE, KLIENT_EDNO, KLIENT_EDNO_IBAN, KUNDE, listCounterparties,
  patchCounterparty, PERSON, postCounterparty, seedCompanyOwner, USA_WITH_NUMBER, VAT, viesChecksOf,
} from '../support/counterparties';
import * as counterpartiesQueries from '../../apps/api/src/modules/counterparties/counterparties.queries.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string; fullName: string; workspaceName: string }>;

// Мария with Фирма А ЕООД and Фирма Б ООД, without counterparties.
async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, k.workspaceId, FIRMA_B);
  return { ...k, token, companyId, firmaB };
}

// IBANs of the task (К1) and two more with a right check sum (INV-92: ДСК, УниКредит Булбанк).
const DSK = 'BG21STSA93000012345678';
const UNICREDIT = 'BG44UNCR70001512345678';

test('К1: POST /counterparties for Клиент Едно ООД answers 201 with idType 10, the IBAN without spaces and version 1; one counterparty and one IBAN in the database', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await postCounterparty(m.token, m.companyId, KLIENT_EDNO);
  expect(r.status).toBe(201); // К1
  expectContract('createCounterparty', r);
  expect(r.body).toMatchObject({
    type: 'bg_company',
    name: 'Клиент Едно ООД',
    eik: '999000113',
    vatNumber: 'BG999000113',
    country: 'BG',
    street: 'ул. Тестова',
    streetNumber: '5',
    city: 'София',
    postalCode: '1000',
    idType: 10, // К1
    ibans: [KLIENT_EDNO_IBAN], // К1: "BG75FINV91501012345678"
    lastViesCheck: null,
    version: 1, // К1
  });
  const rows = await counterpartiesOf(m.companyId);
  expect(rows).toHaveLength(1); // К1: "в базата има един контрагент"
  expect(rows[0]).toMatchObject({ name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', idType: 10, isPerson: false, country: 'BG', version: 1 });
  expect(await ibansOf(m.companyId)).toEqual([KLIENT_EDNO_IBAN]); // К1: "и един IBAN"
});

test('К2: Kunde GmbH with DE999000138 is idType 11; a company of the EU without a VAT number 14; of the USA with a registration number 12; a person 15 with is_person', async ({ kantora }) => {
  const m = await maria(kantora);
  const kunde = await createCounterparty(m.token, m.companyId, KUNDE);
  expect(kunde).toMatchObject({ type: 'eu_company', country: 'DE', vatNumber: 'DE999000138', eik: null, idType: 11 }); // К2
  const eu = await createCounterparty(m.token, m.companyId, EU_WITHOUT_VAT);
  expect(eu).toMatchObject({ type: 'eu_company', country: 'FR', vatNumber: null, idType: 14 }); // К2
  const usa = await createCounterparty(m.token, m.companyId, USA_WITH_NUMBER);
  expect(usa).toMatchObject({ type: 'non_eu_company', country: 'US', registrationNumber: '12-3456789', idType: 12 }); // К2
  const person = await createCounterparty(m.token, m.companyId, PERSON);
  expect(person).toMatchObject({ type: 'person', name: 'Иван Тестов', eik: null, vatNumber: null, idType: 15 }); // К2

  const rows = await counterpartiesOf(m.companyId);
  const row = (id: string) => rows.find((r) => r.id === id);
  expect(row(kunde.id)).toMatchObject({ idType: 11, isPerson: false });
  expect(row(eu.id)).toMatchObject({ idType: 14, isPerson: false });
  expect(row(usa.id)).toMatchObject({ idType: 12, isPerson: false });
  expect(row(person.id)).toMatchObject({ idType: 15, isPerson: true }); // К2: "с is_person вярно"

  // A company outside the EU without a registration number has no identification either (ADR-003 §5: 15).
  const noNumber = await createCounterparty(m.token, m.companyId, { type: 'non_eu_company', name: 'Test Holdings Ltd', country: 'GB' });
  expect(noNumber.idType).toBe(15);
  const got = await getCounterparty(m.token, m.companyId, person.id);
  expectContract('getCounterparty', got);
  expect(got.body).toMatchObject({ type: 'person', idType: 15 });
});

test('К3: the same request twice with one Idempotency-Key makes one counterparty with the same answer; another body is 409 IDEMPOTENCY_KEY_REUSED; no key is 400', async ({ kantora }) => {
  const m = await maria(kantora);
  const key = randomUUID();
  const first = await postCounterparty(m.token, m.companyId, KLIENT_EDNO, key);
  const again = await postCounterparty(m.token, m.companyId, KLIENT_EDNO, key);
  expect([first.status, again.status]).toEqual([201, 201]);
  expect(again.body).toEqual(first.body); // К3: "двата отговора са еднакви"
  expectContract('createCounterparty', again);

  const otherKey = randomUUID();
  const both = await Promise.all([
    postCounterparty(m.token, m.companyId, KLIENT_DVE, otherKey),
    postCounterparty(m.token, m.companyId, KLIENT_DVE, otherKey),
  ]);
  expect(both.map((b) => b.status)).toEqual([201, 201]);
  expect(both[1]?.body).toEqual(both[0]?.body); // К3: at the same time too
  expect(await counterpartiesOf(m.companyId)).toHaveLength(2); // К3: "има един контрагент" for each key

  const reused = await postCounterparty(m.token, m.companyId, { ...KLIENT_DVE, name: 'Клиент Две Нова ЕООД' }, key);
  expect(reused.status).toBe(409); // К3
  expect(errorOf(reused).code).toBe('IDEMPOTENCY_KEY_REUSED');
  expectContract('createCounterparty', reused);

  const noKey = await postCounterparty(m.token, m.companyId, PERSON, null);
  expect(noKey.status).toBe(400); // К3
  expect(errorOf(noKey).code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  expectContract('createCounterparty', noKey);
  expect(await counterpartiesOf(m.companyId)).toHaveLength(2);
});

test('К4: a second counterparty with ЕИК 999000113 or with the same VAT number is 409 COUNTERPARTY_EXISTS with existingId; Фирма Б may have it; two at once make one', async ({ kantora }) => {
  const m = await maria(kantora);
  const edno = await createCounterparty(m.token, m.companyId, KLIENT_EDNO);
  const sameEik = await postCounterparty(m.token, m.companyId, { type: 'bg_company', name: 'Клиент Едно Друго ООД', eik: '999000113' });
  expect(sameEik.status).toBe(409); // К4
  expectContract('createCounterparty', sameEik);
  expect(errorOf(sameEik)).toMatchObject({ code: 'COUNTERPARTY_EXISTS', message: CP.exists, details: { existingId: edno.id } }); // К4

  const kunde = await createCounterparty(m.token, m.companyId, KUNDE);
  const sameVat = await postCounterparty(m.token, m.companyId, { ...KUNDE, name: 'Kunde Zwei GmbH' });
  expect(sameVat.status).toBe(409); // К4: "същото при повторен ДДС номер"
  expect(errorOf(sameVat)).toMatchObject({ code: 'COUNTERPARTY_EXISTS', message: CP.exists, details: { existingId: kunde.id } });

  // A change that would give a second counterparty the ЕИК of the first is refused the same way.
  const dve = await createCounterparty(m.token, m.companyId, KLIENT_DVE);
  const patched = await patchCounterparty(m.token, m.companyId, dve.id, { eik: '999000113', version: dve.version });
  expect(patched.status).toBe(409);
  expectContract('updateCounterparty', patched);
  expect(errorOf(patched)).toMatchObject({ code: 'COUNTERPARTY_EXISTS', details: { existingId: edno.id } });
  expect(await counterpartiesOf(m.companyId)).toHaveLength(3);

  const inB = await postCounterparty(m.token, m.firmaB, KLIENT_EDNO);
  expect(inB.status).toBe(201); // К4: "Същият ЕИК във Фирма Б минава"

  const twin = { type: 'bg_company', name: 'Клиент Едновременен ООД', eik: '999000138' };
  const atOnce = await Promise.all([postCounterparty(m.token, m.companyId, twin), postCounterparty(m.token, m.companyId, twin)]);
  expect(atOnce.map((a) => a.status).sort()).toEqual([201, 409]); // К4: "две едновременни заявки"
  for (const a of atOnce) expectContract('createCounterparty', a);
  expect((await counterpartiesOf(m.companyId)).filter((r) => r.eik === '999000138')).toHaveLength(1); // К4: "един контрагент"
});

test('К5: ЕИК 999000114, or VAT number BG999000120 with ЕИК 999000113, is 400 VALIDATION_FAILED with the field and the text of INV-132', async ({ kantora }) => {
  const m = await maria(kantora);
  const badEik = await postCounterparty(m.token, m.companyId, { ...KLIENT_EDNO, eik: '999000114', vatNumber: null });
  expect(badEik.status).toBe(400); // К5
  expectContract('createCounterparty', badEik);
  expect(errorOf(badEik)).toMatchObject({
    code: 'VALIDATION_FAILED',
    details: { fields: [{ path: 'eik', code: 'INVALID_EIK', message: CP.invalidEik }] }, // К5
  });

  const badVat = await postCounterparty(m.token, m.companyId, { ...KLIENT_EDNO, vatNumber: 'BG999000120' });
  expect(badVat.status).toBe(400); // К5
  expect(errorOf(badVat)).toMatchObject({
    code: 'VALIDATION_FAILED',
    details: { fields: [{ path: 'vatNumber', code: 'VAT_NUMBER_NOT_BG_EIK', message: CP.vatNumberNotBgEik }] }, // К5
  });
  expect(await counterpartiesOf(m.companyId)).toEqual([]);

  // A PATCH is checked on the counterparty after the change (INV-132): the same VAT number on Клиент Едно ООД.
  const edno = await createCounterparty(m.token, m.companyId, KLIENT_EDNO);
  const patched = await patchCounterparty(m.token, m.companyId, edno.id, { vatNumber: 'BG999000120', version: edno.version });
  expect(patched.status).toBe(400);
  expectContract('updateCounterparty', patched);
  expect(errorOf(patched)).toMatchObject({ details: { fields: [{ path: 'vatNumber', message: CP.vatNumberNotBgEik }] } });
  expect((await counterpartiesOf(m.companyId))[0]).toMatchObject({ vatNumber: 'BG999000113', version: 1 });
});

test('К6: GET /counterparties is by name, Cyrillic then Latin, 100 a page with nextCursor; q finds by name, ЕИК and VAT number', async ({ kantora }) => {
  const m = await maria(kantora);
  await createCounterparty(m.token, m.companyId, KUNDE);
  await createCounterparty(m.token, m.companyId, KLIENT_EDNO);
  await createCounterparty(m.token, m.companyId, KLIENT_DVE);
  await createCounterparty(m.token, m.companyId, { type: 'bg_company', name: 'Алфа Тест АД', eik: '999000138' });
  await createCounterparty(m.token, m.companyId, { type: 'non_eu_company', name: 'Acme Test Inc', country: 'US' });

  const all = await listCounterparties(m.token, m.companyId);
  expect(all.status).toBe(200);
  expectContract('listCounterparties', all);
  expect(itemsOf(all).map((c) => c.name)).toEqual(['Алфа Тест АД', 'Клиент Две ЕООД', 'Клиент Едно ООД', 'Acme Test Inc', 'Kunde GmbH']); // К6
  expect((all.body as { nextCursor: unknown }).nextCursor).toBeNull();

  const names = async (q: string) => {
    const r = await listCounterparties(m.token, m.companyId, { q });
    expect(r.status).toBe(200);
    expectContract('listCounterparties', r);
    return itemsOf(r).map((c) => c.name);
  };
  expect(await names('клиент')).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']); // К6
  expect(await names('КЛИЕНТ')).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']); // "без значение главни или малки букви"
  expect(await names('999000113')).toEqual(['Клиент Едно ООД']); // К6: by ЕИК
  expect(await names('de999')).toEqual(['Kunde GmbH']); // К6: by VAT number
  expect(await names('кун')).toEqual(['Kunde GmbH']); // INV-132: the transliteration of q (INV-138 К13)

  // 100 a page: 101 more (persons, no identifiers), then the next page from the cursor.
  const people = Array.from({ length: 101 }, (_, i) => `Лице ${String(i + 1).padStart(3, '0')}`);
  for (let i = 0; i < people.length; i += 10) {
    await Promise.all(people.slice(i, i + 10).map((name) => createCounterparty(m.token, m.companyId, { type: 'person', name })));
  }
  const page1 = await listCounterparties(m.token, m.companyId);
  expectContract('listCounterparties', page1);
  const first = itemsOf(page1);
  const cursor = (page1.body as { nextCursor: string | null }).nextCursor;
  expect(first).toHaveLength(100); // К6: "по 100 на страница"
  expect(typeof cursor).toBe('string'); // К6: "с nextCursor"
  const page2 = await listCounterparties(m.token, m.companyId, { cursor: cursor ?? '' });
  expectContract('listCounterparties', page2);
  const second = itemsOf(page2);
  expect((page2.body as { nextCursor: unknown }).nextCursor).toBeNull();
  const expected = ['Алфа Тест АД', 'Клиент Две ЕООД', 'Клиент Едно ООД', ...people, 'Acme Test Inc', 'Kunde GmbH'];
  expect([...first, ...second].map((c) => c.name)).toEqual(expected); // К6: every one once, in order
});

test('К7: PATCH with a new city and version 1 changes the city and gives version 2; an old version is 409 VERSION_CONFLICT with the current record, who and when', async ({ kantora }) => {
  const k = await kantora(MARIA);
  const georgi = await addColleague(k, 'Георги Тестов', 'georgi');
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const edno = await createCounterparty(token, companyId, KLIENT_EDNO);

  const changed = await patchCounterparty(token, companyId, edno.id, { city: 'Пловдив', version: 1 });
  expect(changed.status).toBe(200); // К7
  expectContract('updateCounterparty', changed);
  expect(changed.body).toMatchObject({ city: 'Пловдив', version: 2, name: 'Клиент Едно ООД', ibans: [KLIENT_EDNO_IBAN] }); // К7
  expect((await counterpartiesOf(companyId))[0]).toMatchObject({ city: 'Пловдив', version: 2 });

  const his = await patchCounterparty(await accessToken(georgi.email, georgi.password), companyId, edno.id, { city: 'Варна', version: 2 });
  expect(his.status).toBe(200);
  const stale = await patchCounterparty(token, companyId, edno.id, { city: 'Бургас', version: 2 });
  expect(stale.status).toBe(409); // К7
  expectContract('updateCounterparty', stale);
  const e = errorOf(stale);
  expect(e).toMatchObject({
    code: 'VERSION_CONFLICT',
    message: CP.versionConflict,
    details: { current: { id: edno.id, city: 'Варна', version: 3 }, changedBy: { id: georgi.userId, name: 'Георги Тестов' } }, // К7
  });
  expect(Date.parse(String(e.details?.['changedAt']))).not.toBeNaN(); // К7: "кога"
  expect((await counterpartiesOf(companyId))[0]).toMatchObject({ city: 'Варна', version: 3 }); // his change stays
});

test('К8: PATCH with two IBANs, then with one, leaves exactly the sent list in counterparty_ibans', async ({ kantora }) => {
  const m = await maria(kantora);
  const edno = await createCounterparty(m.token, m.companyId, KLIENT_EDNO);
  const two = await patchCounterparty(m.token, m.companyId, edno.id, { ibans: [DSK, 'bg44 uncr 7000 1512 3456 78'], version: 1 });
  expect(two.status).toBe(200);
  expectContract('updateCounterparty', two);
  expect([...(two.body as { ibans: string[] }).ibans].sort()).toEqual([DSK, UNICREDIT]);
  expect(await ibansOf(m.companyId, edno.id)).toEqual([DSK, UNICREDIT]); // К8: the old one is gone

  const one = await patchCounterparty(m.token, m.companyId, edno.id, { ibans: [UNICREDIT], version: 2 });
  expect(one.status).toBe(200);
  expect(one.body).toMatchObject({ ibans: [UNICREDIT], version: 3 });
  expect(await ibansOf(m.companyId, edno.id)).toEqual([UNICREDIT]); // К8: "точно пратеният списък"

  const kept = await patchCounterparty(m.token, m.companyId, edno.id, { city: 'Пловдив', version: 3 });
  expect(kept.body).toMatchObject({ ibans: [UNICREDIT] }); // no `ibans`: the list stays
  const none = await patchCounterparty(m.token, m.companyId, edno.id, { ibans: [], version: 4 });
  expect(none.body).toMatchObject({ ibans: [] });
  expect(await ibansOf(m.companyId, edno.id)).toEqual([]);
});

test('К9: vies-check for Kunde GmbH answers valid with the name of VIES, a new row in vies_checks and lastViesCheck; „невалиден“ keeps a row with valid false', async ({ kantora }) => {
  const m = await maria(kantora);
  const kunde = await createCounterparty(m.token, m.companyId, KUNDE);
  const r = await checkVies(m.token, m.companyId, kunde.id);
  expect(r.status).toBe(201);
  expectContract('checkCounterpartyVies', r);
  expect(r.body).toMatchObject({ valid: true, vatNumber: VAT.valid, returnedName: 'Kunde GmbH' }); // К9
  const checkedAt = (r.body as { checkedAt: string }).checkedAt;
  expect(Date.parse(checkedAt)).not.toBeNaN(); // К9: checkedAt

  const rows = await viesChecksOf(m.companyId);
  expect(rows).toHaveLength(1); // К9: "в vies_checks има нов ред"
  expect(rows[0]).toMatchObject({ counterpartyId: kunde.id, vatNumber: VAT.valid, valid: true, returnedName: 'Kunde GmbH' });
  expect(rows[0]?.checkedAt.toISOString()).toBe(new Date(checkedAt).toISOString());

  const got = await getCounterparty(m.token, m.companyId, kunde.id);
  expectContract('getCounterparty', got);
  expect((got.body as { lastViesCheck: unknown }).lastViesCheck).toEqual({ valid: true, checkedAt, returnedName: 'Kunde GmbH' }); // К9
  const listed = itemsOf(await listCounterparties(m.token, m.companyId)).find((c) => c.id === kunde.id);
  expect(listed?.lastViesCheck).toEqual({ valid: true, checkedAt, returnedName: 'Kunde GmbH' });

  const other = await createCounterparty(m.token, m.companyId, { ...KUNDE, name: 'Kunde Ungültig GmbH', vatNumber: VAT.invalid });
  const invalid = await checkVies(m.token, m.companyId, other.id);
  expect(invalid.status).toBe(201);
  expectContract('checkCounterpartyVies', invalid);
  expect(invalid.body).toMatchObject({ valid: false, vatNumber: VAT.invalid, returnedName: null }); // К9
  expect((await viesChecksOf(m.companyId)).find((c) => c.counterpartyId === other.id)).toMatchObject({ valid: false }); // К9

  // The same Idempotency-Key twice keeps one row and gives the same answer (ADR-002 §8).
  const key = randomUUID();
  const once = await checkVies(m.token, m.companyId, kunde.id, key);
  const twice = await checkVies(m.token, m.companyId, kunde.id, key);
  expect(twice.body).toEqual(once.body);
  expect((await viesChecksOf(m.companyId)).filter((c) => c.counterpartyId === kunde.id)).toHaveLength(2);
  const noKey = await checkVies(m.token, m.companyId, kunde.id, null);
  expect(noKey.status).toBe(400);
  expect(errorOf(noKey).code).toBe('IDEMPOTENCY_KEY_REQUIRED');

  // A new VAT number has no check yet: lastViesCheck is of the current number.
  const renamed = await patchCounterparty(m.token, m.companyId, kunde.id, { vatNumber: 'DE999000187', version: kunde.version });
  expect(renamed.status).toBe(200);
  expect((renamed.body as { lastViesCheck: unknown }).lastViesCheck).toBeNull();
});

test('К10: VIES that does not answer in 5 seconds or answers with an error is 503 VIES_UNAVAILABLE and no row; no VAT number is 422 VAT_NUMBER_MISSING', async ({ kantora }) => {
  const m = await maria(kantora);
  const slow = await createCounterparty(m.token, m.companyId, { ...KUNDE, name: 'Kunde Langsam GmbH', vatNumber: VAT.slow });
  const started = Date.now();
  const late = await checkVies(m.token, m.companyId, slow.id);
  expect(late.status).toBe(503); // К10: "не отговори до 5 секунди"
  expect(Date.now() - started).toBeLessThan(7_500); // the fake answers after 8 s: the api did not wait for it
  expectContract('checkCounterpartyVies', late);
  expect(errorOf(late)).toMatchObject({ code: 'VIES_UNAVAILABLE', message: CP.viesUnavailable }); // К10

  const broken = await createCounterparty(m.token, m.companyId, { ...KUNDE, name: 'Kunde Fehler GmbH', vatNumber: VAT.error });
  const error = await checkVies(m.token, m.companyId, broken.id);
  expect(error.status).toBe(503); // К10: "или върне грешка"
  expect(errorOf(error)).toMatchObject({ code: 'VIES_UNAVAILABLE', message: CP.viesUnavailable });
  expect(await viesChecksOf(m.companyId)).toEqual([]); // К10: "ред в vies_checks няма"

  const dve = await createCounterparty(m.token, m.companyId, KLIENT_DVE);
  const missing = await checkVies(m.token, m.companyId, dve.id);
  expect(missing.status).toBe(422); // К10
  expectContract('checkCounterpartyVies', missing);
  expect(errorOf(missing)).toMatchObject({ code: 'VAT_NUMBER_MISSING', message: CP.vatNumberMissing });
  expect(await viesChecksOf(m.companyId)).toEqual([]);
});

test('К11: a user of another workspace gets 403 on the five routes; the owner of the company reads the list and the card, and POST, PATCH and vies-check give him 403', async ({ kantora }) => {
  const m = await maria(kantora);
  const kunde = await createCounterparty(m.token, m.companyId, KUNDE);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);

  const foreign = [
    await listCounterparties(ivanToken, m.companyId),
    await postCounterparty(ivanToken, m.companyId, KLIENT_DVE),
    await getCounterparty(ivanToken, m.companyId, kunde.id),
    await patchCounterparty(ivanToken, m.companyId, kunde.id, { city: 'Варна', version: kunde.version }),
    await checkVies(ivanToken, m.companyId, kunde.id),
  ];
  expect(foreign.map((a) => a.status)).toEqual([403, 403, 403, 403, 403]); // К11
  const names = ['listCounterparties', 'createCounterparty', 'getCounterparty', 'updateCounterparty', 'checkCounterpartyVies'];
  foreign.forEach((a, i) => expectContract(names[i] ?? '', a));

  const owner = await seedCompanyOwner(m, m.companyId, 'Петър Собственик', 'petar');
  const ownerToken = await accessToken(owner.email, owner.password);
  const list = await listCounterparties(ownerToken, m.companyId);
  expect(list.status).toBe(200); // К11: "чете списъка"
  expect(itemsOf(list).map((c) => c.id)).toEqual([kunde.id]);
  const card = await getCounterparty(ownerToken, m.companyId, kunde.id);
  expect(card.status).toBe(200); // К11: "и картата"
  expectContract('getCounterparty', card);
  const writes = [
    await postCounterparty(ownerToken, m.companyId, KLIENT_DVE),
    await patchCounterparty(ownerToken, m.companyId, kunde.id, { city: 'Варна', version: kunde.version }),
    await checkVies(ownerToken, m.companyId, kunde.id),
  ];
  expect(writes.map((a) => a.status)).toEqual([403, 403, 403]); // К11
  expect(await counterpartiesOf(m.companyId)).toHaveLength(1);
  expect(await viesChecksOf(m.companyId)).toEqual([]);
});

test('К12: a CompanyTx of Фирма А reads only its rows of the three tables without a condition on the company, none without the setting; RLS with FORCE, the audit trigger, owners.ts', async ({ kantora }) => {
  const m = await maria(kantora);
  const a = await createCounterparty(m.token, m.companyId, { ...KUNDE, ibans: [DSK] });
  expect((await checkVies(m.token, m.companyId, a.id)).status).toBe(201);
  const b = await createCounterparty(m.token, m.firmaB, { ...KUNDE, ibans: [DSK] });
  expect((await checkVies(m.token, m.firmaB, b.id)).status).toBe(201);

  const asApi = (companyId: string | null) =>
    inTx(async (c) => {
      await c.query('set local role app_api');
      if (companyId !== null) {
        await c.query("select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true)", [m.userId, companyId]);
      }
      const read = async (table: string) => (await c.query<{ id: string }>(`select company_id::text as id from app.${table}`)).rows.map((r) => r.id);
      return { counterparties: await read('counterparties'), ibans: await read('counterparty_ibans'), checks: await read('vies_checks') };
    });
  expect(await asApi(m.companyId)).toEqual({ counterparties: [m.companyId], ibans: [m.companyId], checks: [m.companyId] }); // К12
  expect(await asApi(m.firmaB)).toEqual({ counterparties: [m.firmaB], ibans: [m.firmaB], checks: [m.firmaB] });
  expect(await asApi(null)).toEqual({ counterparties: [], ibans: [], checks: [] }); // К12: "без настройка не вижда нищо"

  const tables = await query<{ name: string; rls: boolean; force: boolean; audit: boolean }>(
    `select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as force,
            exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                     where t.tgrelid = c.oid and p.proname = 'audit_row' and not t.tgisinternal) as audit
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relname in ('counterparties', 'counterparty_ibans', 'vies_checks') order by c.relname`,
  );
  expect(tables).toEqual([
    { name: 'counterparties', rls: true, force: true, audit: true }, // К12
    { name: 'counterparty_ibans', rls: true, force: true, audit: true },
    { name: 'vies_checks', rls: true, force: true, audit: true },
  ]);
  const owners = readFileSync(join(repoRoot(), 'packages/db/owners.ts'), 'utf8');
  expect(owners).toContain("counterparties: ['counterparties', 'counterparty_ibans', 'vies_checks']"); // К12

  // vies_checks only grows: the api may not change or delete a row (the task: "само добавяне").
  for (const sql of ['update app.vies_checks set valid = false', 'delete from app.vies_checks']) {
    await expect(
      inTx(async (c) => {
        await c.query('set local role app_api');
        await c.query("select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true)", [m.userId, m.companyId]);
        await c.query(sql);
      }),
    ).rejects.toThrow(/permission denied/);
  }
});

test('К13: the creation, the change and the check in VIES are in the audit: who, when and which fields; the api log has no names, IBANs or VAT numbers', async ({ kantora, audit }) => {
  const m = await maria(kantora);
  const name = 'Логова Проба ООД';
  const iban = 'BG80BNBG96611020345678';
  const created = await createCounterparty(m.token, m.companyId, { ...KUNDE, name, ibans: [iban] });
  expect((await patchCounterparty(m.token, m.companyId, created.id, { city: 'München', version: 1 })).status).toBe(200);
  expect((await checkVies(m.token, m.companyId, created.id)).status).toBe(201);
  await postCounterparty(m.token, m.companyId, { ...KUNDE, name }); // 409: the same VAT number
  await postCounterparty(m.token, m.companyId, { ...KUNDE, name, vatNumber: 'FR999000138' }); // 400

  const rows = await audit.rows(m.workspaceId);
  const of = (table: string) => rows.filter((r) => r.tableName === table && r.companyId === m.companyId);
  const counterparty = of('counterparties').filter((r) => r.rowId === created.id);
  expect(counterparty.map((r) => r.action)).toEqual(['insert', 'update']); // К13: the creation and the change
  expect(counterparty[0]?.changes).toMatchObject({ name, vat_number: VAT.valid, country: 'DE', id_type: 11, version: 1 });
  const change = counterparty[1]?.changes as Record<string, unknown> | undefined;
  expect(Object.keys(change ?? {})).toEqual(expect.arrayContaining(['city', 'version'])); // К13: "кои полета"
  expect(change?.['city']).toEqual(['Berlin', 'München']);
  expect(of('counterparty_ibans').map((r) => r.action)).toEqual(['insert']);
  expect(of('counterparty_ibans')[0]?.changes).toMatchObject({ iban, counterparty_id: created.id });
  const check = of('vies_checks');
  expect(check.map((r) => r.action)).toEqual(['insert']); // К13: the check in VIES
  expect(check[0]?.changes).toMatchObject({ counterparty_id: created.id, vat_number: VAT.valid, valid: true, returned_name: 'Kunde GmbH' });
  for (const r of [...counterparty, ...of('counterparty_ibans'), ...check]) {
    expect(r.actorUserId).toBe(m.userId); // К13: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // К13: "кога"
    expect(r.workspaceId).toBe(m.workspaceId);
  }

  const leaked = apiLogLines().filter((l) => [name, 'Kunde GmbH', 'Клиент Едно ООД', iban, KLIENT_EDNO_IBAN, VAT.valid, '999000138', 'BG999000113'].some((s) => l.includes(s)));
  expect(leaked).toEqual([]); // К13: "в лога няма имена, IBAN-и и ДДС номера"
});

test('К14: counterpartiesQueries.getForSnapshot gives Клиент Едно ООД with the name, the address in parts, ЕИК, VAT number, idType, country and the last check in VIES; exists', async ({ kantora }) => {
  const m = await maria(kantora);
  const edno = await createCounterparty(m.token, m.companyId, { ...KLIENT_EDNO, region: 'София-град' });
  const check = await checkVies(m.token, m.companyId, edno.id);
  expect(check.status).toBe(201);
  const checked = check.body as { valid: boolean; checkedAt: string; vatNumber: string; returnedName: string | null };
  const inB = await createCounterparty(m.token, m.firmaB, KLIENT_EDNO);

  // As module documents will call them (ADR-002 §5): in a CompanyTx of Фирма А, as app_api under RLS.
  const result = await inTx(async (c) => {
    await c.query('set local role app_api');
    await c.query("select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true)", [m.userId, m.companyId]);
    const tx = {
      userId: m.userId,
      companyId: m.companyId,
      query: async <R,>(text: string, values: readonly unknown[] = []) => (await c.query<R>(text, [...values])).rows,
    } as unknown as Parameters<typeof counterpartiesQueries.getForSnapshot>[0];
    return {
      snapshot: await counterpartiesQueries.getForSnapshot(tx, edno.id),
      foreign: await counterpartiesQueries.getForSnapshot(tx, inB.id),
      exists: await counterpartiesQueries.exists(tx, edno.id),
      existsForeign: await counterpartiesQueries.exists(tx, inB.id),
      existsMissing: await counterpartiesQueries.exists(tx, randomUUID()),
    };
  });
  expect(result.snapshot).toEqual({
    id: edno.id,
    name: 'Клиент Едно ООД', // К14: the name
    nameLatin: null,
    street: 'ул. Тестова', // К14: the address in parts
    streetNumber: '5',
    city: 'София',
    postalCode: '1000',
    region: 'София-град',
    country: 'BG', // К14
    eik: '999000113', // К14
    vatNumber: 'BG999000113', // К14
    registrationNumber: null,
    idType: 10, // К14
    isPerson: false,
    lastViesCheck: { valid: checked.valid, checkedAt: checked.checkedAt, vatNumber: 'BG999000113', returnedName: checked.returnedName }, // К14
  });
  expect(result.foreign).toBeNull(); // a counterparty of Фирма Б is not seen from Фирма А
  expect([result.exists, result.existsForeign, result.existsMissing]).toEqual([true, false, false]);
  expect(counterpartyPath(m.companyId, edno.id)).toContain(edno.id);
});
