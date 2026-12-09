// INV-163 "Свързване и E2E: номерация": what the scenario S-33 (s33-nachalen-nomer.spec.ts: К1–К6, К9) leaves: К7 (the
// two routes of the contract of INV-160 are in the registry and in the api, and the api answers by their schemas) with
// the addition "начални номера" of the seed, and К8 (another workspace).
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { expectContract } from '../support/counterparties';
import { routes } from '../../packages/shared/src/index.ts';
import { getSequences, KINDS, seedStartNumbers, sequencesOf, setStartNumber, UNSET } from '../support/sequences';
import { main, N, numberingUrl } from '../support/numbering-screens';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

test('К7: GET /sequences and PATCH /sequences/{kind} are in the registry and in the api, their answers pass their schemas; the seed sets 0000000150, 0000000029 and 0000000001', async ({ kantora }) => {
  // К7: "двата маршрута от INV-160 са в регистъра".
  const registered = routes.filter((r) => r.path.startsWith('/companies/{companyId}/sequences')).map((r) => `${r.method} ${r.path}`);
  expect(registered.sort()).toEqual(['GET /companies/{companyId}/sequences', 'PATCH /companies/{companyId}/sequences/{kind}']);

  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(token, maria.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, maria.workspaceId, FIRMA_B);

  // К7: "и в api": the api of the stack answers both, by the schemas of the registry.
  const before = await getSequences(token, firmaA);
  expect(before.status).toBe(200);
  expectContract('listSequences', before);
  expect(sequencesOf(before).map(({ kind, nextNumber, suggestedStartNumber }) => ({ kind, nextNumber, suggestedStartNumber }))).toEqual(
    KINDS.map((kind) => ({ kind, nextNumber: UNSET.nextNumber, suggestedStartNumber: UNSET.suggestedStartNumber })),
  );

  await seedStartNumbers(token, firmaA); // every PATCH is 200 and passes the schema of setSequenceStartNumber

  const after = await getSequences(token, firmaA);
  expect(after.status).toBe(200);
  expectContract('listSequences', after);
  // The seed „Кантора Продажби“, готова: "фактури 0000000150, протоколи 0000000029, отчети 0000000001".
  expect(sequencesOf(after).map((s) => [s.kind, s.nextNumber])).toEqual([
    ['invoice', '0000000150'],
    ['protocol_117', '0000000029'],
    ['sales_report', '0000000001'],
  ]);
  for (const s of sequencesOf(after)) expect(s).toMatchObject({ lastNumber: null, suggestedStartNumber: null });
  expect(sequencesOf(await getSequences(token, firmaB)).map((s) => s.nextNumber)).toEqual([null, null, null]); // the other company is not touched
});

test('К8: Иван от Кантора Б отваря /c/{Фирма А}/numbering: „Нямаш достъп до тази фирма“ и нищо от поредиците ѝ', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  const mariaToken = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  await setStartNumber(mariaToken, firmaA, 'invoice', '150');
  const ivan = await kantora(IVAN);
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText(FIRMA_V.name).first()).toBeVisible();

  await page.goto(numberingUrl(firmaA));
  await expect(main(page).getByText(N.noAccess, { exact: true })).toBeVisible(); // К8
  await expect(main(page).getByRole('link', { name: N.toDashboard, exact: true })).toBeVisible();
  await expect(page.getByText(FIRMA_A.name)).toHaveCount(0);
  await expect(page.getByText('0000000150')).toHaveCount(0);
  await expect(main(page).getByRole('region')).toHaveCount(0);
  await expect(main(page).getByRole('textbox')).toHaveCount(0);
});
