// INV-156 "API: продукти и услуги": one test per criterion against the local stack (the api of the PR, Supabase Auth,
// the database). No browser: the screen is INV-154, the wiring and the scenario INV-158. Every answer passes the schema
// of its route of packages/shared (`expectContract`). The contract these tests assume is at the top of
// e2e/support/products.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../support/test';
import { isLocal, repoRoot } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { errorOf, expectContract, inCompanyTx, loggableCompanyOwner } from '../support/counterparties';
import {
  createProduct, getNextCode, getProduct, LAPTOP, listProducts, patchProduct, postProduct, PR, productsOf,
  productsOfAnswer, USLUGI,
} from '../support/products';
import * as documentsQueries from '../../apps/api/src/modules/documents/documents.queries.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string; fullName: string; workspaceName: string }>;

// Мария with Фирма А ЕООД and Фирма Б ООД, without products.
async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, k.workspaceId, FIRMA_B);
  return { ...k, token, companyId, firmaB };
}

const fieldsOf = (details: Record<string, unknown> | undefined) => (details?.['fields'] ?? []) as { path: string; message: string }[];

test('К1: POST /products with code 1, Консултантски услуги, service, HUR and price 100 answers 201 with cn8Code 00000000, the price 100, isActive true and version 1', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await postProduct(m.token, m.companyId, USLUGI);
  expect(r.status).toBe(201); // К1
  expectContract('createProduct', r);
  expect(r.body).toMatchObject({
    code: '1',
    name: 'Консултантски услуги',
    kind: 'service',
    unitCode: 'HUR',
    cn8Code: '00000000', // К1
    defaultUnitPrice: '100', // К1
    isActive: true, // К1
    version: 1, // К1
  });
  // The table of the task: the price is numeric(18,4), `is_stock` is always false in M2.
  expect(await productsOf(m.companyId)).toEqual([
    {
      id: (r.body as { id: string }).id, code: '1', name: 'Консултантски услуги', kind: 'service', cn8Code: '00000000',
      unitCode: 'HUR', defaultUnitPrice: '100.0000', isStock: false, isActive: true, version: 1,
    },
  ]);
  const got = await getProduct(m.token, m.companyId, (r.body as { id: string }).id);
  expect(got.status).toBe(200);
  expectContract('getProduct', got);
  expect(got.body).toEqual(r.body);
  const missing = await getProduct(m.token, m.companyId, randomUUID());
  expect(missing.status).toBe(404);
  expectContract('getProduct', missing);
});

test('К2: the goods Лаптоп with cn8Code 84713000 and no price has defaultUnitPrice null and, with no unit sent, the unit H87', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await postProduct(m.token, m.companyId, LAPTOP);
  expect(r.status).toBe(201);
  expectContract('createProduct', r);
  expect(r.body).toMatchObject({ code: '2', name: 'Лаптоп', kind: 'goods', cn8Code: '84713000', defaultUnitPrice: null, unitCode: 'H87', version: 1 }); // К2
  expect((await productsOf(m.companyId))[0]).toMatchObject({ cn8Code: '84713000', defaultUnitPrice: null, unitCode: 'H87' });
  // A price with four decimals comes back as it was sent, never as a float.
  const precise = await createProduct(m.token, m.companyId, { code: '3', name: 'Винт', kind: 'goods', defaultUnitPrice: '0.1234' });
  expect(precise.defaultUnitPrice).toBe('0.1234');
  expect(precise.cn8Code).toBeNull();
});

test('К3: the same request twice with one Idempotency-Key makes one product; without a key the answer is 400 IDEMPOTENCY_KEY_REQUIRED', async ({ kantora }) => {
  const m = await maria(kantora);
  const key = randomUUID();
  const first = await postProduct(m.token, m.companyId, USLUGI, key);
  const again = await postProduct(m.token, m.companyId, USLUGI, key);
  expect([first.status, again.status]).toEqual([201, 201]);
  expect(again.body).toEqual(first.body);
  expectContract('createProduct', again);
  expect(await productsOf(m.companyId)).toHaveLength(1); // К3: "има един продукт"

  const noKey = await postProduct(m.token, m.companyId, LAPTOP, null);
  expect(noKey.status).toBe(400); // К3
  expect(errorOf(noKey).code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  expectContract('createProduct', noKey);
  expect(await productsOf(m.companyId)).toHaveLength(1);
});

test('К4: a second product with code 1 in the company is 409 PRODUCT_CODE_EXISTS with „Вече има продукт с код 1“; Фирма Б may have it; two requests at once make one product', async ({ kantora }) => {
  const m = await maria(kantora);
  await createProduct(m.token, m.companyId, USLUGI);
  const second = await postProduct(m.token, m.companyId, { code: '1', name: 'Друга услуга', kind: 'service' });
  expect(second.status).toBe(409); // К4
  expectContract('createProduct', second);
  expect(errorOf(second)).toMatchObject({ code: 'PRODUCT_CODE_EXISTS', message: PR.codeExists('1') }); // К4
  expect(await productsOf(m.companyId)).toHaveLength(1);

  const inB = await postProduct(m.token, m.firmaB, USLUGI);
  expect(inB.status).toBe(201); // К4: "същият код във Фирма Б минава"

  const both = await Promise.all([
    postProduct(m.token, m.companyId, { code: '7', name: 'Първа', kind: 'goods' }),
    postProduct(m.token, m.companyId, { code: '7', name: 'Втора', kind: 'goods' }),
  ]);
  expect(both.map((b) => b.status).sort()).toEqual([201, 409]); // К4: "две едновременни заявки с един код правят един продукт"
  both.forEach((b) => expectContract('createProduct', b));
  expect((await productsOf(m.companyId)).filter((p) => p.code === '7')).toHaveLength(1);

  // A change that would give a second product the code of the first is refused the same way.
  const laptop = await createProduct(m.token, m.companyId, LAPTOP);
  const patched = await patchProduct(m.token, m.companyId, laptop.id, { code: '1', version: laptop.version });
  expect(patched.status).toBe(409);
  expectContract('updateProduct', patched);
  expect(errorOf(patched)).toMatchObject({ code: 'PRODUCT_CODE_EXISTS', message: PR.codeExists('1') });
});

test('К5: goods with cn8Code 8471300, or with the price -1, is 400 VALIDATION_FAILED with the field and the text of INV-150', async ({ kantora }) => {
  const m = await maria(kantora);
  const shortCode = await postProduct(m.token, m.companyId, { ...LAPTOP, cn8Code: '8471300' });
  expect(shortCode.status).toBe(400); // К5
  expectContract('createProduct', shortCode);
  expect(errorOf(shortCode).code).toBe('VALIDATION_FAILED');
  expect(fieldsOf(errorOf(shortCode).details)).toEqual([expect.objectContaining({ path: 'cn8Code', message: PR.cn8Code })]); // К5

  const negative = await postProduct(m.token, m.companyId, { ...LAPTOP, defaultUnitPrice: '-1' });
  expect(negative.status).toBe(400); // К5
  expectContract('createProduct', negative);
  expect(errorOf(negative).code).toBe('VALIDATION_FAILED');
  expect(fieldsOf(errorOf(negative).details)).toEqual([expect.objectContaining({ path: 'defaultUnitPrice', message: PR.unitPrice })]); // К5
  expect(await productsOf(m.companyId)).toEqual([]);

  // The same rules hold for a change.
  const laptop = await createProduct(m.token, m.companyId, LAPTOP);
  const patched = await patchProduct(m.token, m.companyId, laptop.id, { cn8Code: '8471300', version: 1 });
  expect(patched.status).toBe(400);
  expectContract('updateProduct', patched);
  expect(fieldsOf(errorOf(patched).details)).toEqual([expect.objectContaining({ path: 'cn8Code', message: PR.cn8Code })]);
});

test('К6: GET /products is by code, the numbers by size (2 before 10), then the other codes by the alphabet, 100 a page; q finds by name and by code; active=true leaves out the stopped', async ({ kantora }) => {
  const m = await maria(kantora);
  await createProduct(m.token, m.companyId, { code: 'УСЛ-01', name: 'Абонамент', kind: 'service' });
  await createProduct(m.token, m.companyId, { code: '10', name: 'Мишка', kind: 'goods' });
  await createProduct(m.token, m.companyId, LAPTOP); // code 2
  await createProduct(m.token, m.companyId, { code: 'АРХ-01', name: 'Архив', kind: 'service' });
  await createProduct(m.token, m.companyId, USLUGI); // code 1
  const stopped = await createProduct(m.token, m.companyId, { code: '3', name: 'Стар принтер', kind: 'goods', isActive: false });
  expect(stopped.isActive).toBe(false);

  const codes = async (params: Record<string, string>) => {
    const r = await listProducts(m.token, m.companyId, params);
    expect(r.status).toBe(200);
    expectContract('listProducts', r);
    return productsOfAnswer(r).map((p) => p.code);
  };
  expect(await codes({})).toEqual(['1', '2', '3', '10', 'АРХ-01', 'УСЛ-01']); // К6
  expect(await codes({ q: 'лап' })).toEqual(['2']); // К6: "?q=лап намира Лаптоп"
  expect(await codes({ q: 'ЛАП' })).toEqual(['2']);
  expect(await codes({ q: '1' })).toEqual(['1', '10', 'АРХ-01', 'УСЛ-01']); // К6: "?q=1 намира по код"
  expect(await codes({ q: 'усл-' })).toEqual(['УСЛ-01']);
  expect(await codes({ active: 'true' })).toEqual(['1', '2', '10', 'АРХ-01', 'УСЛ-01']); // К6: without the stopped one

  // 100 a page: with the codes 11 to 106 the company has 102 products; the next page starts from the cursor.
  const more = Array.from({ length: 96 }, (_, i) => String(i + 11));
  for (let i = 0; i < more.length; i += 12) {
    await Promise.all(more.slice(i, i + 12).map((code) => createProduct(m.token, m.companyId, { code, name: `Стока ${code}`, kind: 'goods' })));
  }
  const page1 = await listProducts(m.token, m.companyId);
  expectContract('listProducts', page1);
  const cursor = (page1.body as { nextCursor: string | null }).nextCursor;
  expect(productsOfAnswer(page1)).toHaveLength(100); // К6: "по 100 на страница"
  expect(typeof cursor).toBe('string');
  const page2 = await listProducts(m.token, m.companyId, { cursor: cursor ?? '' });
  expectContract('listProducts', page2);
  expect((page2.body as { nextCursor: unknown }).nextCursor).toBeNull();
  const all = [...productsOfAnswer(page1), ...productsOfAnswer(page2)].map((p) => p.code);
  expect(all).toEqual(['1', '2', '3', '10', ...more, 'АРХ-01', 'УСЛ-01']); // К6: every one once, in order
});

test('К7: with the codes 1, 2 and УСЛ-01 GET /products/next-code gives 3; without products it gives 1', async ({ kantora }) => {
  const m = await maria(kantora);
  const empty = await getNextCode(m.token, m.companyId);
  expect(empty.status).toBe(200);
  expectContract('getNextProductCode', empty);
  expect(empty.body).toEqual({ code: '1' }); // К7: "без продукти връща 1"

  await createProduct(m.token, m.companyId, USLUGI);
  await createProduct(m.token, m.companyId, LAPTOP);
  await createProduct(m.token, m.companyId, { code: 'УСЛ-01', name: 'Абонамент', kind: 'service' });
  const next = await getNextCode(m.token, m.companyId);
  expectContract('getNextProductCode', next);
  expect(next.body).toEqual({ code: '3' }); // К7
  expect((await getNextCode(m.token, m.firmaB)).body).toEqual({ code: '1' }); // the codes of another company do not count

  // Only codes that are not numbers: still 1.
  await createProduct(m.token, m.firmaB, { code: 'УСЛ-01', name: 'Абонамент', kind: 'service' });
  expect((await getNextCode(m.token, m.firmaB)).body).toEqual({ code: '1' });

  // The number after a code of 35 digits would take 36, more than a code may have: such a code does not count.
  await createProduct(m.token, m.firmaB, { code: '9'.repeat(35), name: 'Най-дългият код', kind: 'goods' });
  await createProduct(m.token, m.firmaB, { code: '41', name: 'Четиридесет и едно', kind: 'goods' });
  const afterLongest = await getNextCode(m.token, m.firmaB);
  expectContract('getNextProductCode', afterLongest);
  expect(afterLongest.body).toEqual({ code: '42' });
});

test('К8: PATCH with a new price and version 1 changes the price and gives version 2; an old version is 409 VERSION_CONFLICT with the current record in details.current; isActive false stops the product', async ({ kantora }) => {
  const m = await maria(kantora);
  const uslugi = await createProduct(m.token, m.companyId, USLUGI);

  const changed = await patchProduct(m.token, m.companyId, uslugi.id, { defaultUnitPrice: '120.5', version: 1 });
  expect(changed.status).toBe(200); // К8
  expectContract('updateProduct', changed);
  expect(changed.body).toEqual({ ...uslugi, defaultUnitPrice: '120.5', version: 2 }); // К8
  expect((await productsOf(m.companyId))[0]).toMatchObject({ defaultUnitPrice: '120.5000', version: 2 });

  const stale = await patchProduct(m.token, m.companyId, uslugi.id, { defaultUnitPrice: '90', version: 1 });
  expect(stale.status).toBe(409); // К8
  expectContract('updateProduct', stale);
  expect(errorOf(stale)).toMatchObject({ code: 'VERSION_CONFLICT', details: { current: changed.body } }); // К8
  expect((await productsOf(m.companyId))[0]).toMatchObject({ defaultUnitPrice: '120.5000', version: 2 }); // nothing changed

  const stoppedAnswer = await patchProduct(m.token, m.companyId, uslugi.id, { isActive: false, version: 2 });
  expect(stoppedAnswer.status).toBe(200);
  expectContract('updateProduct', stoppedAnswer);
  expect(stoppedAnswer.body).toMatchObject({ isActive: false, version: 3, defaultUnitPrice: '120.5' }); // К8: "спира продукта"
  expect((await productsOf(m.companyId))[0]).toMatchObject({ isActive: false, version: 3 });

  // An empty price clears it; a product that is not there is 404.
  const cleared = await patchProduct(m.token, m.companyId, uslugi.id, { defaultUnitPrice: '', version: 3 });
  expect(cleared.body).toMatchObject({ defaultUnitPrice: null, version: 4 });
  const missing = await patchProduct(m.token, m.companyId, randomUUID(), { name: 'Няма', version: 1 });
  expect(missing.status).toBe(404);
  expectContract('updateProduct', missing);
});

test('К9: goods that become a service get cn8_code 00000000', async ({ kantora }) => {
  const m = await maria(kantora);
  const laptop = await createProduct(m.token, m.companyId, LAPTOP);
  const asService = await patchProduct(m.token, m.companyId, laptop.id, { kind: 'service', version: 1 });
  expect(asService.status).toBe(200);
  expectContract('updateProduct', asService);
  expect(asService.body).toMatchObject({ kind: 'service', cn8Code: '00000000', version: 2 }); // К9
  expect((await productsOf(m.companyId))[0]).toMatchObject({ kind: 'service', cn8Code: '00000000' }); // К9: `cn8_code`

  // The rules of the contract that need the stored product (INV-150, `updateProductSchema`): a stored service takes no
  // other code, and a service that becomes goods does not keep 00000000.
  const withCode = await patchProduct(m.token, m.companyId, laptop.id, { cn8Code: '84713000', version: 2 });
  expect(withCode.status).toBe(400);
  expectContract('updateProduct', withCode);
  expect(fieldsOf(errorOf(withCode).details).map((f) => f.path)).toEqual(['cn8Code']);
  const asGoods = await patchProduct(m.token, m.companyId, laptop.id, { kind: 'goods', version: 2 });
  expect(asGoods.body).toMatchObject({ kind: 'goods', cn8Code: null, version: 3 });
});

test('К10: a user of another workspace gets 403 on the five routes; the owner of the company reads, and POST and PATCH give him 403', async ({ kantora }) => {
  const m = await maria(kantora);
  const uslugi = await createProduct(m.token, m.companyId, USLUGI);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);

  const foreign = [
    await listProducts(ivanToken, m.companyId),
    await postProduct(ivanToken, m.companyId, LAPTOP),
    await getNextCode(ivanToken, m.companyId),
    await getProduct(ivanToken, m.companyId, uslugi.id),
    await patchProduct(ivanToken, m.companyId, uslugi.id, { name: 'Чужда', version: 1 }),
  ];
  expect(foreign.map((a) => a.status)).toEqual([403, 403, 403, 403, 403]); // К10
  const names = ['listProducts', 'createProduct', 'getNextProductCode', 'getProduct', 'updateProduct'];
  foreign.forEach((a, i) => expectContract(names[i] ?? '', a));

  const owner = await loggableCompanyOwner(m, m.companyId, 'Петър Собственик', 'petar');
  const ownerToken = await accessToken(owner.email, owner.password);
  const list = await listProducts(ownerToken, m.companyId);
  expect(list.status).toBe(200); // К10: "чете"
  expect(productsOfAnswer(list).map((p) => p.id)).toEqual([uslugi.id]);
  expect((await getProduct(ownerToken, m.companyId, uslugi.id)).status).toBe(200);
  expect((await getNextCode(ownerToken, m.companyId)).body).toEqual({ code: '2' });
  const writes = [
    await postProduct(ownerToken, m.companyId, LAPTOP),
    await patchProduct(ownerToken, m.companyId, uslugi.id, { name: 'Негова', version: 1 }),
  ];
  expect(writes.map((a) => a.status)).toEqual([403, 403]); // К10
  expect(await productsOf(m.companyId)).toEqual([expect.objectContaining({ name: 'Консултантски услуги', version: 1 })]);
});

test('К11: a CompanyTx of Фирма А reads only its rows of products without a condition on the company, none without the setting; RLS with FORCE, the audit trigger, owners.ts under documents', async ({ kantora }) => {
  const m = await maria(kantora);
  await createProduct(m.token, m.companyId, USLUGI);
  await createProduct(m.token, m.companyId, LAPTOP);
  await createProduct(m.token, m.firmaB, USLUGI);

  const all = 'select company_id::text as id from app.products';
  const inCompany = (companyId: string) => inCompanyTx(m.userId, companyId, async (tx) => (await tx.query<{ id: string }>(all)).map((r) => r.id));
  expect(await inCompany(m.companyId)).toEqual([m.companyId, m.companyId]); // К11
  expect(await inCompany(m.firmaB)).toEqual([m.firmaB]);
  const unset = await inTx(async (c) => {
    await c.query('set local role app_api');
    return (await c.query<{ id: string }>(all)).rows;
  });
  expect(unset).toEqual([]); // no setting, no rows

  const tables = await query<{ name: string; rls: boolean; force: boolean; audit: boolean }>(
    `select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as force,
            exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                     where t.tgrelid = c.oid and p.proname = 'audit_row' and not t.tgisinternal) as audit
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relname = 'products'`,
  );
  expect(tables).toEqual([{ name: 'products', rls: true, force: true, audit: true }]); // К11
  const owners = readFileSync(join(repoRoot(), 'packages/db/owners.ts'), 'utf8');
  expect(owners).toMatch(/documents: \[[^\]]*'products'/); // К11: "в owners.ts при documents"

  // A product is never deleted (the task, "Извън обхвата"): the api has no right to.
  await expect(inCompanyTx(m.userId, m.companyId, (tx) => tx.query('delete from app.products'))).rejects.toThrow(/permission denied/);
});

test('К12: the creation and every change of a product are in the audit: who, when and which fields', async ({ kantora, audit }) => {
  const m = await maria(kantora);
  const laptop = await createProduct(m.token, m.companyId, LAPTOP);
  expect((await patchProduct(m.token, m.companyId, laptop.id, { name: 'Лаптоп 15', version: 1 })).status).toBe(200);
  expect((await patchProduct(m.token, m.companyId, laptop.id, { isActive: false, version: 2 })).status).toBe(200);
  await postProduct(m.token, m.companyId, LAPTOP); // 409: the same code leaves nothing

  const rows = (await audit.rows(m.workspaceId)).filter((r) => r.tableName === 'products' && r.companyId === m.companyId);
  expect(rows.map((r) => [r.action, r.rowId])).toEqual([['insert', laptop.id], ['update', laptop.id], ['update', laptop.id]]); // К12
  expect(rows[0]?.changes).toMatchObject({ code: '2', name: 'Лаптоп', kind: 'goods', cn8_code: '84713000', unit_code: 'H87', version: 1 });
  const renamed = rows[1]?.changes as Record<string, unknown> | undefined;
  expect(renamed?.['name']).toEqual(['Лаптоп', 'Лаптоп 15']); // К12: "кои полета"
  expect(renamed?.['version']).toEqual([1, 2]);
  const stopped = rows[2]?.changes as Record<string, unknown> | undefined;
  expect(stopped?.['is_active']).toEqual([true, false]);
  expect(Object.keys(stopped ?? {})).not.toContain('name'); // only the changed fields
  for (const r of rows) {
    expect(r.actorUserId).toBe(m.userId); // К12: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // К12: "кога"
    expect(r.workspaceId).toBe(m.workspaceId);
  }
});

test('documentsQueries.getProduct and listProductsByIds give the products of the company of the transaction, for invoicing', async ({ kantora }) => {
  const m = await maria(kantora);
  const uslugi = await createProduct(m.token, m.companyId, USLUGI);
  const laptop = await createProduct(m.token, m.companyId, LAPTOP);
  const other = await createProduct(m.token, m.firmaB, USLUGI);

  const read = await inCompanyTx(m.userId, m.companyId, async (tx) => ({
    one: await documentsQueries.getProduct(tx, uslugi.id),
    foreign: await documentsQueries.getProduct(tx, other.id),
    missing: await documentsQueries.getProduct(tx, randomUUID()),
    many: await documentsQueries.listProductsByIds(tx, [laptop.id, uslugi.id, other.id]),
    none: await documentsQueries.listProductsByIds(tx, []),
  }));
  expect(read.one).toEqual(uslugi);
  expect(read.foreign).toBeNull(); // a product of another company is not there
  expect(read.missing).toBeNull();
  expect(read.many).toEqual([uslugi, laptop]); // by code; without the one of Фирма Б
  expect(read.none).toEqual([]);
});
