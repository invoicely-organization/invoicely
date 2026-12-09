// INV-219 "Издавам фактура: от „Нова фактура“ до PDF": the path in a real browser against the local stack, by the
// scenarios S-34, S-35, S-36, S-44 and S-46 (@smoke) of the doc "Регресионни сценарии (E2E): M2". The API under the
// same criteria is in inv219-izdavane-api.spec.ts. INV-226 changed the screen: the number is in „Фактура №“, the
// question of „Издай“ stands in place of the buttons (no dialog), the line is „Продукт или услуга“. Data: „Кантора Продажби“, готова: Фирма А ЕООД with the bank
// account, „Клиент Едно ООД“, „Клиент Две ЕООД“, the two products and the start number 150; the stack's day is
// 30.11.2026.
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, workspaceIdOf } from '../support/companies';
import { main } from '../support/counterparty-screens';
import { isLocal, web } from '../support/env';
import { downloadPdf, INV, issuedNumberRowsOf, issueNew, IVAN, createDraft, getPdf, listInvoices, pdfTextOf, salesFirm } from '../support/issued-invoices';
import { N } from '../support/numbering-screens';
import {
  addLine,
  button,
  chooseCounterparty,
  dateBox,
  EDIT_PATH,
  editUrl,
  heading,
  INVOICE_PATH,
  invoiceHeading,
  invoiceRows,
  invoiceUrl,
  issueAndConfirm,
  lineOf,
  logInAs,
  newInvoiceUrl,
  openDetails,
  issueQuestion,
  numberBox,
  rowText,
  S,
  salesUrl,
  setDate,
  totalRow,
  totals,
} from '../support/sales-screens';
import { expect, logIn, test } from '../support/test';

test.describe.configure({ mode: 'parallel' });

test('S-34 (К1–К7): от „Продажби“ без фактури през „Нова фактура“, чернова и „Издай“ до PDF и реда 0000000150 в списъка', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(120_000);
  const s = await salesFirm(kantora);
  await logInAs(page, s);
  await page.goto(web(`/c/${s.companyId}/tasks`)); // the firm opens on „Задачи“

  await test.step('К1: „Продажби“ от менюто: „Още няма фактури“ и „Нова фактура“', async () => {
    await page.getByRole('navigation', { name: 'Меню на фирмата' }).getByRole('link', { name: S.nav, exact: true }).click();
    await expect(heading(page, S.title)).toBeVisible();
    await expect(main(page).getByText(S.empty, { exact: true })).toBeVisible();
    await expect(main(page).getByRole('link', { name: S.numbering, exact: true })).toBeVisible();
    await main(page).getByRole('link', { name: S.newInvoice, exact: true }).click();
  });

  await test.step('К2: датите са 30.11.2026, валутата EUR, сметката BG21 STSA 9300 0012 3456 78', async () => {
    await expect(heading(page, S.newInvoice)).toBeVisible();
    const details = main(page).getByRole('group', { name: 'Дати, валута, сметка', exact: true });
    await expect(details).toContainText('Издава се 30.11.2026');
    await expect(details).toContainText('данъчно събитие 30.11.2026');
    await expect(details).toContainText('валута EUR');
    await expect(details).toContainText('BG21 STSA 9300 0012 3456 78');
  });

  await test.step('К3: двата реда дават 1 200,00 €, 240,00 € и 1 440,00 €; „Фактура №“ е 0000000150 (INV-226 К14)', async () => {
    await chooseCounterparty(page, 'Клиент Едн', 'Клиент Едно ООД');
    await addLine(page, 1, 'Консулт', /Консултантски услуги/, '10');
    await addLine(page, 2, 'Лапт', /Лаптоп/, '1', '200');
    const sums = totals(page);
    await expect(sums).toContainText('1 440,00 €', { timeout: 3000 });
    await expect(sums).toContainText('Данъчна основа 1 200,00 €');
    await expect(sums).toContainText('ДДС 20% 240,00 €');
    // INV-226: the number is in the field „Фактура №“ of the invoice, no longer under the sums.
    await expect(numberBox(page)).toHaveValue('0000000150');
  });

  await test.step('К4: „Запази чернова“ и презареждане: същите данни, „чернова“, без номер', async () => {
    await button(page, S.saveDraft).click();
    await expect(page).toHaveURL(EDIT_PATH);
    await page.reload();
    await expect(main(page).getByText(S.draft, { exact: true })).toBeVisible();
    await expect(main(page).getByRole('combobox', { name: S.counterparty, exact: true })).toHaveValue(/Клиент Едно ООД/);
    await expect(lineOf(page, 1).getByRole('textbox', { name: S.quantity, exact: true })).toHaveValue('10');
    await expect(lineOf(page, 2).getByRole('textbox', { name: S.unitPrice, exact: true })).toHaveValue('200,00');
    await expect(totals(page)).toContainText('1 440,00 €');
    expect(await issuedNumberRowsOf(s.companyId)).toEqual([]);
    expect((await listInvoices(s.token, s.companyId)).body).toMatchObject({ items: [{ status: 'draft', number: null }] });
  });

  await test.step('К5: „Издай“ пита и след потвърждение фактурата е „издадена“, без бутони за промяна', async () => {
    await button(page, S.issue).click();
    const question = issueQuestion(page);
    await expect(question).toContainText(S.question('0000000150', 'Клиент Едно ООД', '1 440,00 €'));
    await expect(question).toContainText(S.noChange);
    await question.getByRole('button', { name: S.issue, exact: true }).click();
    await expect(invoiceHeading(page, '0000000150')).toBeVisible();
    await expect(page.getByText(S.issuedToast('0000000150'), { exact: true })).toBeVisible();
    await expect(main(page).getByText(S.issued, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(INVOICE_PATH);
    await expect(button(page, S.saveDraft)).toHaveCount(0);
    await expect(button(page, S.issue)).toHaveCount(0);
    await expect(main(page).getByRole('textbox')).toHaveCount(0);
  });

  await test.step('К6: до 30 секунди има „Свали PDF“ и файлът носи данните', async () => {
    const link = main(page).getByRole('link', { name: S.downloadPdf, exact: true });
    await expect(link).toBeVisible({ timeout: 30_000 });
    const href = await link.getAttribute('href');
    if (href === null) throw new Error('„Свали PDF“ has no address');
    const text = await pdfTextOf(await downloadPdf(href));
    for (const part of ['ФАКТУРА', '0000000150', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', '1 440,00', 'BG21STSA93000012345678']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });

  await test.step('К7: в „Продажби“ е редът 0000000150 и „Общо“ със същите суми', async () => {
    await main(page).getByRole('link', { name: S.nav, exact: true }).click();
    await expect(invoiceRows(page)).toHaveCount(1);
    expect(await rowText(invoiceRows(page).first())).toBe('0000000150 · 30.11.2026 · Клиент Едно ООД BG999000113 · 1 200,00 · 240,00 · 1 440,00 · издадена');
    expect(await rowText(totalRow(page))).toBe('Общо · 1 200,00 · 240,00 · 1 440,00');
  });
});

test('S-35 (К8–К11): фактурата не се издава без контрагент и редове, с количество 0, с дата в бъдещето или преди последната, нито на контрагент без адрес', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(120_000);
  const s = await salesFirm(kantora);
  await issueNew(s); // 0000000150 of 30.11.2026
  await logInAs(page, s);
  await page.goto(newInvoiceUrl(s.companyId));
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К8, INV-227 К10: без контрагент и с непипнатия празен ред: „Избери контрагент“ и „Задължително поле“ под „Продукт или услуга“', async () => {
    await button(page, S.issue).click();
    await expect(main(page).getByText(INV.chooseCounterparty, { exact: true })).toBeVisible();
    await expect(lineOf(page, 1).getByRole('combobox', { name: S.product, exact: true })).toHaveAccessibleDescription(/Задължително поле/);
    await expect(issueQuestion(page)).toHaveCount(0);
  });

  await test.step('К8: количество 0: „Количеството е по-голямо от 0“; нищо не се издава', async () => {
    await chooseCounterparty(page, 'Клиент Едн', 'Клиент Едно ООД');
    await addLine(page, 1, 'Консулт', /Консултантски услуги/, '0');
    await button(page, S.issue).click();
    await expect(lineOf(page, 1).getByText(INV.quantityPositive, { exact: true })).toBeVisible();
    await expect(issueQuestion(page)).toHaveCount(0);
    expect((await issuedNumberRowsOf(s.companyId)).map((row) => row.number)).toEqual([150]);
  });

  await test.step('К9: дата на издаване 01.12.2026: „Датата не може да е в бъдещето“', async () => {
    await lineOf(page, 1).getByRole('textbox', { name: S.quantity, exact: true }).fill('1');
    await openDetails(page);
    await setDate(page, S.issueDate, '01.12.2026');
    await issueAndConfirm(page);
    await expect(main(page).getByText(INV.futureDate, { exact: true })).toBeVisible();
  });

  await test.step('К9: дата 27.11.2026 след 0000000150 от 30.11.2026: редът на датите; номер не се заема', async () => {
    await setDate(page, S.issueDate, '27.11.2026');
    await setDate(page, S.taxEventDate, '27.11.2026');
    await issueAndConfirm(page);
    await expect(main(page).getByText(INV.outOfOrder('0000000150', '30.11.2026'), { exact: true })).toBeVisible();
    expect((await issuedNumberRowsOf(s.companyId)).map((row) => row.number)).toEqual([150]);
  });

  await test.step('К10: събитие 20.11.2026, издаване 30.11.2026: предупреждението за 5-те дни, „Издай“ е активен', async () => {
    await setDate(page, S.issueDate, '30.11.2026');
    await setDate(page, S.taxEventDate, '20.11.2026');
    await expect(main(page).getByText(INV.late(10), { exact: true })).toBeVisible();
    await expect(button(page, S.issue)).toBeEnabled();
  });

  await test.step('К11: „Клиент Две ЕООД“ без адрес: „На контрагента липсват данни за фактура: улица, град“ с връзка към него', async () => {
    await setDate(page, S.taxEventDate, '30.11.2026');
    await chooseCounterparty(page, 'Клиент Дв', 'Клиент Две ЕООД');
    await issueAndConfirm(page);
    const alert = main(page).getByRole('alert').filter({ hasText: INV.counterpartyMissing });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('link')).toHaveAttribute('href', new RegExp(`/c/${s.companyId}/counterparties/${s.klientDve}$`));
    expect((await issuedNumberRowsOf(s.companyId)).map((row) => row.number)).toEqual([150]);
  });

  await test.step('К9: с „Клиент Едно ООД“ фактурата е 0000000151', async () => {
    await chooseCounterparty(page, 'Клиент Едн', 'Клиент Едно ООД');
    await issueAndConfirm(page);
    await expect(invoiceHeading(page, '0000000151')).toBeVisible();
  });
});

test('S-36 (К12, К13): „Издай“ два пъти бързо дава една фактура 0000000150 и следващата е 0000000151; във втори таб „Издай“ казва, че вече е издадена', async ({ page, context, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(120_000);
  const s = await salesFirm(kantora);
  await logInAs(page, s);

  await test.step('К12: два бързи клика на „Издай“ във въпроса: една фактура 0000000150', async () => {
    await page.goto(newInvoiceUrl(s.companyId));
    await chooseCounterparty(page, 'Клиент Едн', 'Клиент Едно ООД');
    await addLine(page, 1, 'Лапт', /Лаптоп/, '1', '200');
    await button(page, S.issue).click();
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).dblclick();
    await expect(invoiceHeading(page, '0000000150')).toBeVisible();
    expect((await issuedNumberRowsOf(s.companyId)).map((row) => row.number)).toEqual([150]);
    await page.goto(salesUrl(s.companyId));
    await expect(invoiceRows(page)).toHaveCount(1);
  });

  await test.step('К12: следващата издадена е 0000000151', async () => {
    await page.goto(newInvoiceUrl(s.companyId));
    await chooseCounterparty(page, 'Клиент Едн', 'Клиент Едно ООД');
    await addLine(page, 1, 'Лапт', /Лаптоп/, '1', '200');
    await issueAndConfirm(page);
    await expect(invoiceHeading(page, '0000000151')).toBeVisible();
  });

  await test.step('К13: черновата в два таба: издадена в първия, „Издай“ във втория казва № 0000000152', async () => {
    const draft = await createDraft(s);
    const second = await context.newPage();
    await page.goto(editUrl(s.companyId, draft.id));
    await second.goto(editUrl(s.companyId, draft.id));
    await expect(totals(second)).toContainText('1 440,00 €');
    await expect(totals(page)).toContainText('1 440,00 €');
    await issueAndConfirm(page);
    await expect(invoiceHeading(page, '0000000152')).toBeVisible();
    await issueAndConfirm(second);
    await expect(second.getByRole('main').getByText(INV.alreadyIssued('0000000152'), { exact: true })).toBeVisible();
    expect((await issuedNumberRowsOf(s.companyId)).map((row) => row.number)).toEqual([150, 151, 152]);
  });
});

test('S-44 (К14): Иван от „Кантора Б“ вижда „Нямаш достъп до тази фирма“ за „Продажби“, фактурата и „Номерация“ на Фирма А, а PDF-ът му връща 403', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const s = await salesFirm(kantora);
  const issued = await issueNew(s);
  const ivan = await kantora(IVAN);
  await logInAs(page, ivan);
  for (const url of [salesUrl(s.companyId), invoiceUrl(s.companyId, issued.id), editUrl(s.companyId, issued.id), newInvoiceUrl(s.companyId), web(`/c/${s.companyId}/counterparties`), web(`/c/${s.companyId}/products`), web(`/c/${s.companyId}/numbering`)]) {
    await page.goto(url);
    await expect(main(page).getByText(N.noAccess, { exact: true })).toBeVisible(); // К14
    await expect(main(page).getByText('0000000150')).toHaveCount(0);
    await expect(main(page).getByText('Клиент Едно ООД')).toHaveCount(0);
  }
  const pdf = await getPdf(await accessToken(ivan.email, ivan.password), s.companyId, issued.id);
  expect(pdf.status).toBe(403); // К14
});

test('S-46, „Продажби“ на staging: списък или „Още няма фактури“ с „Нова фактура“; формата е с днешната дата и EUR и не записва нищо', { tag: '@smoke' }, async ({ page, account }) => {
  test.setTimeout(120_000);
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A); // the doc's seed "Тестова кантора"
    await createCompany(token, ws, FIRMA_B);
  }
  await page.goto(web('/'));
  await logIn(page, account);
  await main(page).getByRole('link', { name: FIRMA_A.name }).first().click();
  await page.getByRole('navigation', { name: 'Меню на фирмата' }).getByRole('link', { name: S.nav, exact: true }).click();
  await expect(heading(page, S.title)).toBeVisible();
  const newInvoice = main(page).getByRole('link', { name: S.newInvoice, exact: true });
  await expect(newInvoice).toBeVisible();
  await expect(main(page).getByText(S.empty, { exact: true }).or(invoiceRows(page).first())).toBeVisible();
  await newInvoice.click();
  await expect(heading(page, S.newInvoice)).toBeVisible();
  const today = new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()).replace(/\s*г\.$/, '');
  const details = main(page).getByRole('group', { name: 'Дати, валута, сметка', exact: true });
  await expect(details).toContainText('валута EUR');
  if (!isLocal) await expect(details).toContainText(`Издава се ${today}`); // the local stack lives on 30.11.2026
  await expect(dateBox(page, S.issueDate)).toHaveCount(0); // the details stay collapsed
  await main(page).getByRole('link', { name: S.nav, exact: true }).click(); // back, nothing saved
  await expect(heading(page, S.title)).toBeVisible();
});
