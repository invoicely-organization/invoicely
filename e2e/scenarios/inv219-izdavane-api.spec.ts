// INV-219 "Издавам фактура: от „Нова фактура“ до PDF": the criteria as the api answers them, against the local stack
// (the api of the PR, Supabase Auth, the database, the files in a folder). No browser: the screens are checked by the
// scenarios S-34, S-35, S-36, S-44 and S-46. Every answer passes the schema of its route of packages/shared
// (`expectContract`). The contract these tests assume is at the top of e2e/support/issued-invoices.ts.
import { randomUUID } from 'node:crypto';
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { FIRMA_A } from '../support/companies';
import { inTx } from '../support/db';
import { accessToken } from '../support/registration';
import { errorOf, expectContract } from '../support/counterparties';
import { fileRowsOf } from '../support/files';
import { sequenceOf } from '../support/sequences';
import {
  createDraft, documentRowsOf, downloadPdf, getInvoice, getPdf, INV, invoiceOf, issuedNumberRowsOf, issueInvoice, issueNew,
  IVAN, listInvoices, patchInvoice, pdfTextOf, postInvoice, previewInvoice, salesFirm, TODAY, waitForPdf,
  type InvoiceAnswer,
} from '../support/issued-invoices';

test.skip(!isLocal, 'local stack only');

interface FieldError {
  path: string;
  message: string;
}

function fieldsOf(details: Record<string, unknown> | undefined): Record<string, string> {
  const fields = (details?.['fields'] ?? []) as FieldError[];
  return Object.fromEntries(fields.map((f) => [f.path, f.message]));
}

test('К3: the preview of „Консултантски услуги“ 10 × 100,00 € and „Лаптоп“ 1 × 200,00 € gives 1 200,00 €, 240,00 € and 1 440,00 €, and writes nothing', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const r = await previewInvoice(s.token, s.companyId, invoiceOf(s));
  expect(r.status).toBe(200);
  expectContract('previewIssuedInvoice', r);
  expect(r.body).toMatchObject({
    lines: [
      { netCents: 100000, vatCents: 20000, grossCents: 120000 },
      { netCents: 20000, vatCents: 4000, grossCents: 24000 },
    ],
    netCents: 120000, // К3: „Данъчна основа 1 200,00 €“
    vatCents: 24000, // К3: „ДДС 20% 240,00 €“
    grossCents: 144000, // К3: „Общо 1 440,00 €“
    vatBreakdown: [{ vatTreatmentId: s.standard20, vatRateBp: 2000, netCents: 120000, vatCents: 24000 }],
    warnings: [],
  });
  expect(await documentRowsOf(s.companyId)).toEqual([]);
  // К3: „фактура № 0000000150“ under the sums is the next number of the sequence; the preview takes none.
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000150');
});

test('К4: a saved draft comes back with the same data, status „чернова“ and no number; a change is saved with its version', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const body = invoiceOf(s);
  const created = await postInvoice(s.token, s.companyId, body);
  expect(created.status).toBe(201);
  expectContract('createIssuedInvoice', created);
  const draft = created.body as InvoiceAnswer;
  expect(draft).toMatchObject({ ...body, status: 'draft', number: null, issuedAt: null, pdf: 'none', version: 1 });
  expect(draft.totals).toEqual({ netCents: 120000, vatCents: 24000, grossCents: 144000 });
  expect(draft.counterparty).toMatchObject({ name: 'Клиент Едно ООД', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София' });

  const read = await getInvoice(s.token, s.companyId, draft.id);
  expect(read.status).toBe(200);
  expectContract('getIssuedInvoice', read);
  expect(read.body).toEqual(draft); // К4: "след презареждане: същите данни"

  const changed = await patchInvoice(s.token, s.companyId, draft.id, { ...body, note: 'Благодарим ви.', version: draft.version });
  expect(changed.status).toBe(200);
  expectContract('updateIssuedInvoice', changed);
  expect(changed.body).toMatchObject({ note: 'Благодарим ви.', status: 'draft', number: null, version: 2 });

  const stale = await patchInvoice(s.token, s.companyId, draft.id, { ...body, version: draft.version });
  expect(stale.status).toBe(409);
  expect(errorOf(stale).code).toBe('VERSION_CONFLICT');

  const rows = await documentRowsOf(s.companyId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'draft', number: null, direction: 'outgoing', kind: 'invoice', source: 'issued' });
  expect(await issuedNumberRowsOf(s.companyId)).toEqual([]); // К4: "без номер"
});

test('К4: a draft without a counterparty and without lines is saved; a counterparty or a product of another company is refused', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const empty = await postInvoice(s.token, s.companyId, invoiceOf(s, { counterpartyId: null, lines: [] }));
  expect(empty.status).toBe(201);
  expect(empty.body).toMatchObject({ status: 'draft', counterparty: null, totals: { netCents: 0, vatCents: 0, grossCents: 0 } });

  const foreign = randomUUID();
  const body = invoiceOf(s, { counterpartyId: foreign });
  body.lines = body.lines.map((line, index) => (index === 0 ? { ...line, productId: foreign } : line));
  const refused = await postInvoice(s.token, s.companyId, body);
  expect(refused.status).toBe(400);
  expect(errorOf(refused).code).toBe('VALIDATION_FAILED');
  expect(Object.keys(fieldsOf(errorOf(refused).details)).sort()).toEqual(['counterpartyId', 'lines.0.productId']);
});

test('К5: „Издай“ gives the draft the number 0000000150 and the status „издадена“; after that it is not changed', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const draft = await createDraft(s);
  const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(r.status).toBe(200);
  expectContract('issueInvoice', r);
  const issued = r.body as InvoiceAnswer;
  expect(issued).toMatchObject({ id: draft.id, status: 'issued', number: '0000000150', vatPeriod: '2026-11' });
  expect(issued.issuedBy).toEqual({ id: s.userId, name: 'Мария Тестова' });
  expect(issued.totals).toEqual({ netCents: 120000, vatCents: 24000, grossCents: 144000 });
  expect(issued.issuer).toMatchObject({ name: 'Фирма А ЕООД', vatNumber: FIRMA_A.vatNumber, iban: 'BG21STSA93000012345678', bankName: 'Банка ДСК' });

  // К5: "няма бутони за редакция": the api refuses a change of an issued invoice.
  const patch = await patchInvoice(s.token, s.companyId, draft.id, { ...invoiceOf(s), note: 'друго', version: issued.version });
  expect(patch.status).toBe(409);
  expect(errorOf(patch)).toMatchObject({ code: 'ALREADY_ISSUED', message: INV.alreadyIssued('0000000150') });

  const rows = await documentRowsOf(s.companyId);
  expect(rows[0]).toMatchObject({
    status: 'ready', number: '0000000150', issueDate: TODAY, vatPeriod: '2026-11', accountingPeriod: '2026-11',
    netCents: 120000, vatCents: 24000, grossCents: 144000, issuedBy: s.userId,
  });
  // ADR-003 §7: the snapshots of the two sides are kept on the document.
  expect(rows[0]?.counterpartySnapshot).toMatchObject({ name: 'Клиент Едно ООД', vatNumber: 'BG999000113' });
  expect(rows[0]?.issuerSnapshot).toMatchObject({ name: 'Фирма А ЕООД', iban: 'BG21STSA93000012345678' });
  expect(await issuedNumberRowsOf(s.companyId)).toEqual([{ number: 150, documentId: draft.id, origin: 'platform', status: 'issued' }]);
});

test('К5: the database itself refuses a change of an issued invoice and of its lines, whoever asks', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const issued = await issueNew(s);
  // As the owner of the tables, past RLS and the grants of the api: only the triggers stand in the way.
  await expect(inTx((c) => c.query("update app.documents set number = '0000000999' where id = $1", [issued.id]))).rejects.toThrow(/issued/);
  await expect(inTx((c) => c.query('update app.documents set gross_cents = 1 where id = $1', [issued.id]))).rejects.toThrow(/issued/);
  await expect(inTx((c) => c.query('delete from app.documents where id = $1', [issued.id]))).rejects.toThrow(/issued/);
  await expect(inTx((c) => c.query('update app.document_lines set net_cents = 1 where document_id = $1', [issued.id]))).rejects.toThrow(/issued/);
  await expect(inTx((c) => c.query('delete from app.document_lines where document_id = $1', [issued.id]))).rejects.toThrow(/issued/);
  expect((await documentRowsOf(s.companyId))[0]).toMatchObject({ number: '0000000150', grossCents: 144000 });
});

test('К6: the PDF is ready within 30 seconds and carries the data of the invoice', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const issued = await issueNew(s);
  expect(issued.pdf).toBe('pending'); // К6: „PDF се подготвя“

  const ready = await waitForPdf(s.token, s.companyId, issued.id);
  expect(ready.status).toBe(200);
  expectContract('getIssuedInvoicePdf', ready);
  const { url } = ready.body as { url: string };
  const text = await pdfTextOf(await downloadPdf(url));
  for (const part of ['ФАКТУРА', '0000000150', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', '1 440,00', 'BG21STSA93000012345678']) {
    expect(text, `the PDF has no „${part}“`).toContain(part); // К6
  }

  // One file of the company, kept as a PDF; the invoice points to it and says so.
  const files = await fileRowsOf(s.companyId);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ mime: 'application/pdf', createdBy: s.userId });
  expect((await documentRowsOf(s.companyId))[0]?.pdfFileId).toBe(files[0]?.id);
  expect((await getInvoice(s.token, s.companyId, issued.id)).body).toMatchObject({ pdf: 'ready' });
});

test('К6: a draft has no PDF', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const draft = await createDraft(s);
  const r = await getPdf(s.token, s.companyId, draft.id);
  expect(r.status).toBe(409);
  expect(errorOf(r)).toMatchObject({ code: 'NOT_ISSUED', message: 'Документът не е издаден' });
});

test('К7: the list has the row of 0000000150 with its sums and the row „Общо“ with the same sums; a draft is not in „Общо“', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const empty = await listInvoices(s.token, s.companyId);
  expect(empty.status).toBe(200);
  expectContract('listIssuedInvoices', empty);
  expect(empty.body).toEqual({ items: [], nextCursor: null, totals: { count: 0, netCents: 0, vatCents: 0, grossCents: 0 } }); // К1

  const issued = await issueNew(s);
  const draft = await createDraft(s, { counterpartyId: null, lines: [] });
  const r = await listInvoices(s.token, s.companyId);
  expect(r.status).toBe(200);
  expectContract('listIssuedInvoices', r);
  const list = r.body as { items: Record<string, unknown>[]; totals: Record<string, number> };
  // The drafts first, then the issued ones by number, the largest first.
  expect(list.items.map((i) => i['id'])).toEqual([draft.id, issued.id]);
  expect(list.items[1]).toMatchObject({
    number: '0000000150', issueDate: TODAY, counterpartyName: 'Клиент Едно ООД', netCents: 120000, vatCents: 24000,
    grossCents: 144000, status: 'issued',
  }); // К7
  expect(list.totals).toEqual({ count: 1, netCents: 120000, vatCents: 24000, grossCents: 144000 }); // К7: „Общо“

  const issuedOnly = await listInvoices(s.token, s.companyId, { status: 'issued' });
  expect((issuedOnly.body as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([issued.id]);
  const found = await listInvoices(s.token, s.companyId, { q: 'едно' });
  expect((found.body as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([issued.id]);
  const before = await listInvoices(s.token, s.companyId, { to: '2026-11-29' });
  expect(before.body).toMatchObject({ items: [], totals: { count: 0, grossCents: 0 } });
});

test('К8: „Издай“ of a draft without a counterparty and lines answers „Избери контрагент“ and „Добави поне един ред“; a quantity 0 answers „Количеството е по-голямо от 0“; nothing is issued', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const empty = await createDraft(s, { counterpartyId: null, lines: [] });
  const r = await issueInvoice(s.token, s.companyId, empty.id, empty.version);
  expect(r.status).toBe(400);
  expect(errorOf(r).code).toBe('VALIDATION_FAILED');
  expect(fieldsOf(errorOf(r).details)).toEqual({ counterpartyId: INV.chooseCounterparty, lines: INV.addLine });

  const body = invoiceOf(s);
  body.lines = body.lines.map((line, index) => (index === 0 ? { ...line, quantity: '0' } : line));
  const zero = await createDraft(s, body);
  const z = await issueInvoice(s.token, s.companyId, zero.id, zero.version);
  expect(z.status).toBe(400);
  expect(fieldsOf(errorOf(z).details)).toEqual({ 'lines.0.quantity': INV.quantityPositive });

  expect(await issuedNumberRowsOf(s.companyId)).toEqual([]); // К8: "нищо не се издава"
  expect((await documentRowsOf(s.companyId)).map((d) => d.status)).toEqual(['draft', 'draft']);
});

test('К9: a date of issue 01.12.2026 answers „Датата не може да е в бъдещето“; 27.11.2026 after 0000000150 of 30.11.2026 answers with the order of the dates; no number is taken', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const future = await createDraft(s, { issueDate: '2026-12-01', taxEventDate: '2026-12-01' });
  const f = await issueInvoice(s.token, s.companyId, future.id, future.version);
  expect(f.status).toBe(400);
  expect(fieldsOf(errorOf(f).details)).toEqual({ issueDate: INV.futureDate });
  expect(await issuedNumberRowsOf(s.companyId)).toEqual([]);

  await issueNew(s); // 0000000150 of 30.11.2026
  const earlier = await createDraft(s, { issueDate: '2026-11-27', taxEventDate: '2026-11-27' });
  const e = await issueInvoice(s.token, s.companyId, earlier.id, earlier.version);
  expect(e.status).toBe(422);
  expect(errorOf(e)).toMatchObject({ code: 'INVOICE_DATE_OUT_OF_ORDER', message: INV.outOfOrder('0000000150', '30.11.2026') });

  // К9: "номер не се заема": the next invoice is still 0000000151.
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([150]);
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000151');
});

test('К10: a tax event 20.11.2026 with a date of issue 30.11.2026 gives the warning of the 5 days, and the invoice is still issued', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const body = invoiceOf(s, { taxEventDate: '2026-11-20' });
  const preview = await previewInvoice(s.token, s.companyId, body);
  expect(preview.status).toBe(200);
  expect((preview.body as { warnings: unknown[] }).warnings).toEqual([{ code: 'LATE_INVOICE', message: INV.late(10) }]);

  const draft = await createDraft(s, body);
  expect(draft.warnings).toEqual([{ code: 'LATE_INVOICE', message: INV.late(10) }]);
  const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(r.status).toBe(200); // К10: „Издай“ остава активен
  expect(r.body).toMatchObject({ status: 'issued', number: '0000000150' });
});

test('К11: „Клиент Две ЕООД“ without an address answers „На контрагента липсват данни за фактура: улица, град“ with the counterparty; no number is taken', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const draft = await createDraft(s, { counterpartyId: s.klientDve });
  const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(r.status).toBe(422);
  expect(errorOf(r)).toMatchObject({
    code: 'COUNTERPARTY_DATA_MISSING',
    message: INV.counterpartyMissing,
    details: { counterpartyId: s.klientDve, missingFields: ['street', 'city'] }, // К11: "с връзка към него"
  });
  expect(await issuedNumberRowsOf(s.companyId)).toEqual([]);
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000150');
});

test('К12: two „Издай“ at once with one key give one invoice 0000000150; the next invoice is 0000000151', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const draft = await createDraft(s);
  const key = randomUUID();
  const [first, second] = await Promise.all([
    issueInvoice(s.token, s.companyId, draft.id, draft.version, key),
    issueInvoice(s.token, s.companyId, draft.id, draft.version, key),
  ]);
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(first.body).toMatchObject({ number: '0000000150' });
  expect(second.body).toEqual(first.body);
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([150]);

  const next = await issueNew(s);
  expect(next.number).toBe('0000000151'); // К12

  const noKey = await issueInvoice(s.token, s.companyId, (await createDraft(s)).id, 1, null);
  expect(noKey.status).toBe(400);
  expect(errorOf(noKey).code).toBe('IDEMPOTENCY_KEY_REQUIRED');
});

test('К13: a second „Издай“ of an issued draft, from another tab, answers „Фактурата вече е издадена с № 0000000152“ and takes no number', async ({ kantora }) => {
  const s = await salesFirm(kantora, '152');
  const draft = await createDraft(s);
  const first = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(first.body).toMatchObject({ number: '0000000152' });

  // The other tab still holds the draft: its version, and a key of its own.
  const second = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(second.status).toBe(409);
  expect(errorOf(second)).toMatchObject({ code: 'ALREADY_ISSUED', message: INV.alreadyIssued('0000000152') });
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([152]); // К13: "втори номер не се заема"
});

test('К14: Иван of „Кантора Б“ gets 403 „Нямаш достъп до тази фирма“ for the list, the invoice and its PDF of Фирма А', async ({ kantora }) => {
  const s = await salesFirm(kantora);
  const issued = await issueNew(s);
  const ivan = await kantora(IVAN);
  const token = await accessToken(ivan.email, ivan.password);
  for (const r of [
    await listInvoices(token, s.companyId),
    await getInvoice(token, s.companyId, issued.id),
    await getPdf(token, s.companyId, issued.id), // К14: "заявката му за PDF връща 403"
    await issueInvoice(token, s.companyId, issued.id, issued.version),
  ]) {
    expect(r.status).toBe(403);
    expect(errorOf(r)).toMatchObject({ code: 'FORBIDDEN', message: INV.noAccess });
  }
});

test('without a start number „Запази чернова“ works and „Издай“ answers 422 START_NUMBER_REQUIRED', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  const draft = await createDraft(s);
  const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
  expect(r.status).toBe(422);
  expect(errorOf(r)).toMatchObject({ code: 'START_NUMBER_REQUIRED', message: INV.startNumberRequired });
  expect((await documentRowsOf(s.companyId))[0]).toMatchObject({ status: 'draft', number: null });
});
