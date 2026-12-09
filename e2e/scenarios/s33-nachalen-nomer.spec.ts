// S-33 Началният номер се задава веднъж (doc "Регресионни сценарии (E2E): M2"; INV-163 К1–К6, К9; К7 for the answers
// the page gets). Data: seed „Кантора Продажби“, празна. The real screen „Номерация“ against the real api of the local
// stack; the time of the stack is 30.11.2026.
import { expect, test } from '../support/test';
import { apiUrl, isLocal, web } from '../support/env';
import { errorCode, FIRMA_A, FIRMA_B, type Answer } from '../support/companies';
import { expectContract } from '../support/counterparties';
import { kantoraProdazhbi, main } from '../support/counterparty-screens';
import { patchStartNumber, sequenceOf } from '../support/sequences';
import { confirmation, expectNoneSet, N, openNumberingOf, sequence, setButton, startField } from '../support/numbering-screens';

test.skip(!isLocal, 'local stack only');

// A request for the sequences of a company, wherever it is sent (a file of the web named after them is not one).
const SEQUENCES_PATH = /\/companies\/[0-9a-f-]{36}\/sequences(\/[a-z_0-9]+)?$/;

test('S-33 Началният номер се задава веднъж (К1, К2, К3, К4, К5, К6, К7, К9)', async ({ page, kantora }) => {
  const { token, firmaA } = await kantoraProdazhbi(page, kantora);

  // К6, К7: every request of the page for the sequences, and its answer.
  const requests: { method: string; origin: string }[] = [];
  const answers: Promise<{ method: string; answer: Answer }>[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (SEQUENCES_PATH.test(url.pathname)) requests.push({ method: request.method(), origin: url.origin });
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    const method = response.request().method();
    if (!SEQUENCES_PATH.test(url.pathname) || method === 'OPTIONS') return;
    answers.push(response.json().then((body: unknown) => ({ method, answer: { status: response.status(), body } })));
  });
  const sent = (method: string) => requests.filter((r) => r.method === method);

  const invoices = sequence(page, N.invoices);

  await test.step('1. Фирма А ЕООД, „Още“, „Номерация“: три поредици с „Началният номер не е зададен“ и предложение 0000000001 (К1)', async () => {
    await openNumberingOf(page, FIRMA_A.name);
    await expect(page).toHaveURL(web(`/c/${firmaA}/numbering`));
    await expect(main(page).getByRole('region').getByRole('heading', { level: 2 })).toHaveText([...N.sequences]); // К1: the three, in this order
    await expectNoneSet(page); // К1
  });

  await test.step('2. При „Фактури и известия“ „0“, после „12345678901“: и двата пъти „Номерът е от 1 до 10 цифри и е по-голям от 0“ (К2)', async () => {
    for (const typed of ['0', '12345678901']) {
      await startField(invoices).fill(typed);
      await setButton(invoices).click();
      await expect(invoices.getByText(N.invalid, { exact: true })).toBeVisible(); // К2
      await expect(page.getByRole('dialog')).toHaveCount(0); // nothing is asked
    }
    expect(sent('PATCH')).toEqual([]); // К2: a refused number is not sent
  });

  await test.step('3. „150“ и „Задай“: „Началният номер се задава веднъж и после не се сменя. Първият документ ще е 0000000150.“ (К3)', async () => {
    await startField(invoices).fill('150');
    await setButton(invoices).click();
    const dialog = confirmation(page);
    await expect(dialog).toBeVisible(); // К3
    await expect(dialog.getByText(N.first('0000000150'), { exact: true })).toBeVisible(); // К3
    await expect(dialog.getByRole('button', { name: N.set, exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: N.cancel, exact: true })).toBeVisible();
  });

  await test.step('4. Потвърждавам: „Следващ номер: 0000000150“ и „Зададен на 30.11.2026“; след презареждане същото, без поле; втори PATCH е 409 (К3, К4)', async () => {
    await confirmation(page).getByRole('button', { name: N.set, exact: true }).click();
    await expect(invoices.getByText(N.next('0000000150'), { exact: true })).toBeVisible(); // К3
    await expect(invoices.getByText(N.setOn('30.11.2026'), { exact: true })).toBeVisible(); // К3
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.reload();
    await expect(invoices.getByText(N.next('0000000150'), { exact: true })).toBeVisible(); // К4: "редът е същият"
    await expect(invoices.getByText(N.setOn('30.11.2026'), { exact: true })).toBeVisible(); // К4
    await expect(invoices.getByRole('textbox')).toHaveCount(0); // К4: "няма поле за промяна"
    await expect(invoices.getByRole('button')).toHaveCount(0);
    await expect(invoices.getByText(N.notSet, { exact: true })).toHaveCount(0);
    for (const other of N.sequences.filter((name) => name !== N.invoices)) {
      await expect(sequence(page, other).getByText(N.notSet, { exact: true })).toBeVisible(); // the other two are as they were
    }

    // К4: a second PATCH /sequences/invoice straight to the api, with the version the sequence has now.
    const { version } = await sequenceOf(token, firmaA, 'invoice');
    const second = await patchStartNumber(token, firmaA, 'invoice', { startNumber: '200', version });
    expect(second.status).toBe(409); // К4
    expect(errorCode(second)).toBe('START_NUMBER_ALREADY_SET'); // К4
    expectContract('setSequenceStartNumber', second); // К7
    expect((await sequenceOf(token, firmaA, 'invoice')).nextNumber).toBe('0000000150'); // the number is not changed
  });

  await test.step('5. „Номерация“ на Фирма Б ООД: нейните три поредици още са „Началният номер не е зададен“ (К5)', async () => {
    await page.goto(web('/'));
    await openNumberingOf(page, FIRMA_B.name);
    await expectNoneSet(page); // К5
  });

  await test.step('Заявките за поредиците стигат до api на локалния стек; MSW не е зареден в страницата (К6); отговорите минават през схемите си (К7)', async () => {
    expect(sent('GET').length).toBeGreaterThan(0);
    expect(sent('PATCH')).toHaveLength(1); // the one „Задай“
    expect(requests.filter((r) => r.origin !== new URL(apiUrl()).origin)).toEqual([]); // К6: all of them go to the api of the stack
    // К6: no service worker answers for the page, and the web does not serve the worker of MSW.
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
    expect(await (await fetch(web('/mockServiceWorker.js'))).text()).not.toMatch(/Mock Service Worker/);

    const got = await Promise.all(answers);
    expect(got.filter((a) => a.method === 'PATCH').map((a) => a.answer.status)).toEqual([200]);
    expect(got.filter((a) => a.method === 'GET').length).toBeGreaterThan(0);
    for (const { method, answer } of got) expectContract(method === 'GET' ? 'listSequences' : 'setSequenceStartNumber', answer); // К7
  });
});
