// S-31 Контрагент от ЕС и физическо лице; IBAN и проверка във VIES (doc "Регресионни сценарии (E2E): M2"; INV-223 К6,
// К7, К10, К11). Data: seed „Кантора Продажби“, празна. The fake VIES (e2e/fixtures/vies.json): DE999000138 is valid,
// DE999000152 is not, DE999000161 answers with an error. Locally today is 30.11.2026 (the clock of the framework).
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { counterpartiesOf, ibansOf, viesChecksOf } from '../support/counterparties';
import {
  addIban, box, CARD_PATH, chooseCountry, counterpartyIdFromUrl, K, kantoraProdazhbi, kind, listUrl, main, openNew, saveButton, title,
} from '../support/counterparty-screens';

test.skip(!isLocal, 'local stack only');

const TODAY = '30.11.2026';

test('S-31 Контрагент от ЕС и физическо лице; IBAN и проверка във VIES', async ({ page, kantora }) => {
  const { firmaA } = await kantoraProdazhbi(page, kantora);
  const check = () => main(page).getByRole('button', { name: K.check, exact: true });

  await test.step('1. „Фирма от ЕС“, Германия, „Kunde GmbH“, ДДС номер „FR999000138“: „ДДС номерът трябва да започва с DE“', async () => {
    await page.goto(listUrl(firmaA));
    await openNew(page);
    await main(page).getByRole('button', { name: K.notBg, exact: true }).click();
    await kind(page, K.euCompany).click();
    await expect(box(page, K.eik)).toHaveCount(0); // К6: a company of the EU has no ЕИК
    await chooseCountry(page, 'Герм', 'Германия');
    await box(page, K.name).fill('Kunde GmbH');
    await box(page, K.vatNumber).fill('FR999000138');
    await saveButton(page).click();
    await expect(main(page).getByText(K.vatPrefix('DE'), { exact: true })).toBeVisible(); // К7: under the field
    expect(await counterpartiesOf(firmaA)).toHaveLength(0);
  });

  await test.step('2. Сменям го на DE999000138 и записвам; „Провери във VIES“: „Валиден във VIES“ с днешната дата и час', async () => {
    await box(page, K.vatNumber).fill('DE999000138');
    await saveButton(page).click();
    await expect(title(page, 'Kunde GmbH')).toBeVisible();
    await expect(page).toHaveURL(CARD_PATH);
    await check().click();
    await expect(main(page).getByText(new RegExp(`^${K.valid} ${TODAY.replaceAll('.', '\\.')}, \\d{2}:\\d{2}$`))).toBeVisible(); // К11
    const checks = await viesChecksOf(firmaA);
    expect(checks).toHaveLength(1); // the answer is kept as evidence
    expect(checks[0]).toMatchObject({ vatNumber: 'DE999000138', valid: true });
  });

  await test.step('3. ДДС номер DE999000152: „Невалиден във VIES“; с DE999000161: „VIES не отговаря, опитай пак“', async () => {
    await box(page, K.vatNumber).fill('DE999000152');
    await saveButton(page).click();
    await expect(page.getByText(K.saved, { exact: true }).first()).toBeVisible(); // К12
    await check().click();
    await expect(main(page).getByText(new RegExp(`^${K.invalid} ${TODAY.replaceAll('.', '\\.')}, \\d{2}:\\d{2}$`))).toBeVisible(); // К11
    await box(page, K.vatNumber).fill('DE999000161');
    await saveButton(page).click();
    await expect(check()).toBeEnabled();
    await check().click();
    await expect(main(page).getByText(K.viesRetry, { exact: true })).toBeVisible(); // К11
  });

  await test.step('4. IBAN DE89370400440532013001: „Невалиден IBAN“; DE89370400440532013000 влиза и остава; втори път: „Тази сметка вече е добавена“', async () => {
    await main(page).getByRole('button', { name: K.changeOnCard, exact: true }).click();
    await addIban(page, 'DE89370400440532013001');
    await expect(main(page).getByText(K.invalidIban, { exact: true })).toBeVisible(); // К10
    await addIban(page, 'DE89370400440532013000');
    await expect(main(page).getByText('DE89 3704 0044 0532 0130 00', { exact: true })).toBeVisible(); // К10
    await addIban(page, 'DE89370400440532013000');
    await expect(main(page).getByText(K.ibanTwice, { exact: true })).toBeVisible(); // К10
    await saveButton(page).click();
    // The message of the save before may still be on the page: the record itself says when this one is in.
    await expect.poll(() => ibansOf(firmaA, counterpartyIdFromUrl(page.url()))).toEqual(['DE89370400440532013000']);
    await expect(page.getByText(K.saved, { exact: true }).first()).toBeVisible();
    await page.reload();
    await main(page).getByRole('button', { name: K.changeOnCard, exact: true }).click();
    await expect(main(page).getByText('DE89 3704 0044 0532 0130 00', { exact: true })).toBeVisible(); // it stays after a reload
  });

  await test.step('5. „Физическо лице“, „Иван Тестов“: полета за ЕИК, ДДС номер и ЕГН няма; записът минава', async () => {
    await page.goto(listUrl(firmaA));
    await openNew(page);
    await main(page).getByRole('button', { name: K.notBg, exact: true }).click();
    await kind(page, K.person).click();
    await expect(box(page, K.eik)).toHaveCount(0); // К6
    await expect(box(page, K.vatNumber)).toHaveCount(0); // К6
    await expect(main(page).getByText('ЕГН')).toHaveCount(0);
    await box(page, K.name).fill('Иван Тестов');
    await saveButton(page).click();
    await expect(title(page, 'Иван Тестов')).toBeVisible();
    const person = (await counterpartiesOf(firmaA)).find((c) => c.name === 'Иван Тестов');
    expect(person).toMatchObject({ isPerson: true, eik: null, vatNumber: null });
  });
});
