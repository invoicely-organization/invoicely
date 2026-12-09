// INV-226 "Издавам фактура, без да напускам „Нова фактура“": the number written in the invoice, as the api answers it,
// against the local stack. The rule is the decision of 09.12.2026 in ADR-009 §4: a number is taken only forward, a
// number after a gap is taken, and the first invoice starts the sequence. The screens are checked by the scenario of
// the screens of INV-226. Every answer passes the schema of its route of packages/shared (`expectContract`).
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { errorOf, expectContract } from '../support/counterparties';
import { getSequences, sequenceOf, sequencesOf, UNSET } from '../support/sequences';
import {
  createDraft, documentRowsOf, getInvoice, invoiceOf, issuedNumberRowsOf, issueInvoice, patchInvoice, postInvoice,
  salesFirm, TODAY, type InvoiceAnswer, type SalesFirm,
} from '../support/issued-invoices';
import type { Answer } from '../support/companies';

test.skip(!isLocal, 'local stack only');

// The texts of the task (К15) and of the contract.
const NUM = {
  notAfterLast: (number: string): string => `Номерът трябва да е след последния издаден ${number}`, // К15
  atLeast: (number: string): string => `Номерът трябва да е поне ${number}`,
  invalid: 'Номерът е от 1 до 10 цифри и е по-голям от 0',
} as const;

// A draft of the invoice of INV-219 К3 with the number written in „Фактура №“ (null: left empty), then „Издай“.
async function issueWith(s: SalesFirm, requestedNumber: string | null): Promise<Answer> {
  const draft = await createDraft(s, { requestedNumber });
  return issueInvoice(s.token, s.companyId, draft.id, draft.version);
}

async function issuedNumber(s: SalesFirm, requestedNumber: string | null): Promise<string | null> {
  const r = await issueWith(s, requestedNumber);
  if (r.status !== 200) throw new Error(`issuing with ${String(requestedNumber)}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return (r.body as InvoiceAnswer).number;
}

test('К12: a company with no number gets the suggestion 0000000001; an invoice issued with the field empty takes it and starts the sequence', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  const before = await sequenceOf(s.token, s.companyId, 'invoice');
  expect(before).toMatchObject({ startNumberSetAt: null, nextNumber: null, suggestedStartNumber: '0000000001' }); // К12: "напр. 0000000001"

  const r = await issueWith(s, null);
  expect(r.status).toBe(200);
  expectContract('issueInvoice', r);
  expect(r.body).toMatchObject({ status: 'issued', number: '0000000001' }); // К12: "фактурата взима предложения номер"

  const after = await sequenceOf(s.token, s.companyId, 'invoice');
  expect(after.startNumberSetAt).not.toBeNull();
  expect(after).toMatchObject({ lastNumber: '0000000001', nextNumber: '0000000002', suggestedStartNumber: null });
});

test('К13: the first invoice with the number 32 is issued as 0000000032 and the next number is 0000000033', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  expect(await issuedNumber(s, '32')).toBe('0000000032'); // К13: "фактурата се издава с № 0000000032"
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([32]);
  expect(await sequenceOf(s.token, s.companyId, 'invoice')).toMatchObject({ lastNumber: '0000000032', nextNumber: '0000000033' });
});

test('К13: a draft keeps the number written in it as 10 digits, and a number of 0, of 11 digits or with letters is refused', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  const created = await postInvoice(s.token, s.companyId, invoiceOf(s, { requestedNumber: '32' }));
  expect(created.status).toBe(201);
  expectContract('createIssuedInvoice', created);
  const draft = created.body as InvoiceAnswer;
  expect(draft).toMatchObject({ status: 'draft', number: null, requestedNumber: '0000000032' });

  const read = await getInvoice(s.token, s.companyId, draft.id);
  expect(read.body).toMatchObject({ requestedNumber: '0000000032' });

  const cleared = await patchInvoice(s.token, s.companyId, draft.id, { ...invoiceOf(s), requestedNumber: null, version: draft.version });
  expect(cleared.status).toBe(200);
  expectContract('updateIssuedInvoice', cleared);
  expect(cleared.body).toMatchObject({ requestedNumber: null });

  for (const wrong of ['0', '12345678901', '3a']) {
    const r = await postInvoice(s.token, s.companyId, invoiceOf(s, { requestedNumber: wrong }));
    expect(r.status).toBe(400);
    expect(errorOf(r).code).toBe('VALIDATION_FAILED');
    expect(errorOf(r).details?.['fields']).toEqual([expect.objectContaining({ path: 'requestedNumber', message: NUM.invalid })]);
  }
  expect((await documentRowsOf(s.companyId)).map((d) => d.status)).toEqual(['draft']);
});

test('К14: after 0000000032 the sequence offers 0000000033 and an invoice with the field left as it is gets it', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  await issuedNumber(s, '32');
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000033'); // К14: "попълнено с 0000000033"
  expect(await issuedNumber(s, '33')).toBe('0000000033');
  expect(await issuedNumber(s, null)).toBe('0000000034');
});

test('К15: after 0000000032 the numbers 30 and 32 answer „Номерът трябва да е след последния издаден 0000000032“ and nothing is issued', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  await issuedNumber(s, '32');
  for (const wrong of ['30', '32', '0000000032']) {
    const draft = await createDraft(s, { requestedNumber: wrong });
    const r = await issueInvoice(s.token, s.companyId, draft.id, draft.version);
    expect(r.status).toBe(422);
    expectContract('issueInvoice', r);
    expect(errorOf(r)).toMatchObject({ code: 'NUMBER_NOT_AFTER_LAST', message: NUM.notAfterLast('0000000032') });
    expect((await getInvoice(s.token, s.companyId, draft.id)).body).toMatchObject({ status: 'draft', number: null });
  }
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([32]); // К15: "нищо не се издава"
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000033');
});

test('К15: of two invoices issued at the same moment with the number 33 one is 0000000033 and the other gets the answer of К15', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  await issuedNumber(s, '32');
  const first = await createDraft(s, { requestedNumber: '33' });
  const second = await createDraft(s, { requestedNumber: '33' });
  const answers = await Promise.all([
    issueInvoice(s.token, s.companyId, first.id, first.version),
    issueInvoice(s.token, s.companyId, second.id, second.version),
  ]);
  expect(answers.map((a) => a.status).sort()).toEqual([200, 422]);
  const refused = answers.find((a) => a.status === 422);
  expect(refused && errorOf(refused)).toMatchObject({ code: 'NUMBER_NOT_AFTER_LAST', message: NUM.notAfterLast('0000000033') });
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([32, 33]);
});

test('К15: with the start number 150 set and nothing issued, the number 100 answers „Номерът трябва да е поне 0000000150“', async ({ kantora }) => {
  const s = await salesFirm(kantora, '150');
  const r = await issueWith(s, '100');
  expect(r.status).toBe(422);
  expect(errorOf(r)).toMatchObject({ code: 'NUMBER_NOT_AFTER_LAST', message: NUM.atLeast('0000000150') });
  expect(await issuedNumber(s, '150')).toBe('0000000150');
});

test('К16: after 0000000032 the number 40 is issued as 0000000040 and the next invoice offers and gets 0000000041', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  await issuedNumber(s, '32');
  expect(await issuedNumber(s, '40')).toBe('0000000040'); // К16: "Издаването минава"
  expect((await sequenceOf(s.token, s.companyId, 'invoice')).nextNumber).toBe('0000000041'); // К16: "предлага 0000000041"
  expect(await issuedNumber(s, null)).toBe('0000000041');
  expect((await issuedNumberRowsOf(s.companyId)).map((n) => n.number)).toEqual([32, 40, 41]);
});

test('К18: „Номерация“ gets for the invoices the last number 0000000032 with its date 30.11.2026 and the next 0000000033; the other sequences are as before', async ({ kantora }) => {
  const s = await salesFirm(kantora, null);
  await issuedNumber(s, '32');
  const r = await getSequences(s.token, s.companyId);
  expect(r.status).toBe(200);
  expectContract('listSequences', r);
  const [invoice, protocol, report] = sequencesOf(r);
  expect(invoice).toMatchObject({ kind: 'invoice', lastNumber: '0000000032', lastIssueDate: TODAY, nextNumber: '0000000033' });
  expect(protocol).toEqual({ kind: 'protocol_117', ...UNSET, version: 1 }); // К18: "Протоколите и отчетите остават както сега"
  expect(report).toEqual({ kind: 'sales_report', ...UNSET, version: 1 });
});
