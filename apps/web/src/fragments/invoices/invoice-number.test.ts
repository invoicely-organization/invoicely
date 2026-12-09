// INV-226 К12–К16: what „Фактура №“ says for what is written in it, by the sequence of the invoices of the company.
// Фирма А ЕООД has no invoice (the suggestion 0000000001), then its last invoice is 0000000032.
import { expect, test } from 'vitest';
import { initialNumber, numberStateOf, numberToIssue, numberingOf, type InvoiceNumbering } from './invoice-number';

const FIRST: InvoiceNumbering = { started: false, lastNumber: null, nextNumber: null, suggested: '0000000001' };
const AFTER_32: InvoiceNumbering = { started: true, lastNumber: '0000000032', nextNumber: '0000000033', suggested: null };

test('К12: before the first invoice the field is empty, shows the suggestion, and „Издай“ takes it', () => {
  expect(initialNumber(FIRST)).toBe('');
  expect(numberStateOf(FIRST, '')).toEqual({ kind: 'first', suggested: '0000000001' });
  expect(numberToIssue(FIRST, '')).toBe('0000000001');
});

test('К13: 32 on the first invoice will be 0000000032, followed by 0000000033 and 0000000034, with no warning', () => {
  expect(numberStateOf(FIRST, '32')).toEqual({ kind: 'ok', number: '0000000032', following: ['0000000033', '0000000034'] });
  expect(numberToIssue(FIRST, '32')).toBe('0000000032');
});

test('К14: after 0000000032 the field of a new invoice holds 0000000033, and it may be changed', () => {
  expect(initialNumber(AFTER_32)).toBe('0000000033');
  expect(numberStateOf(AFTER_32, '0000000033')).toMatchObject({ kind: 'ok', number: '0000000033' });
  expect(numberStateOf(AFTER_32, '')).toEqual({ kind: 'ok', number: '0000000033', following: ['0000000034', '0000000035'] });
  expect(numberToIssue(AFTER_32, '')).toBe('0000000033');
});

test('К15: 30, 32 and 0000000032 after 0000000032 are refused with „Номерът трябва да е след последния издаден 0000000032“', () => {
  for (const typed of ['30', '32', '0000000032']) {
    expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'refused', message: 'Номерът трябва да е след последния издаден 0000000032' });
  }
});

test('К16: 40 after 0000000032 leaves out 0000000033 to 0000000039, and „Върни“ gives 0000000033; 33 has no warning', () => {
  expect(numberStateOf(AFTER_32, '40')).toEqual({ kind: 'skip', number: '0000000040', from: '0000000033', to: '0000000039', next: '0000000033' });
  expect(numberToIssue(AFTER_32, '40')).toBe('0000000040');
  expect(numberStateOf(AFTER_32, '33').kind).toBe('ok');
});

test('К12: a number that is not 1 to 10 digits above 0 is left to the rule of the contract', () => {
  for (const typed of ['0', 'abc', '12345678901']) expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'invalid' });
});

test('К12, К14: the sequence as the api gives it: not started, or started with its next number', () => {
  const base = { kind: 'invoice' as const, lastIssueDate: null, version: 1 };
  expect(numberingOf({ ...base, startNumberSetAt: null, lastNumber: null, nextNumber: null, suggestedStartNumber: '0000000001' })).toEqual(FIRST);
  expect(
    numberingOf({ ...base, startNumberSetAt: '2026-11-30T08:00:00Z', lastNumber: '0000000032', nextNumber: '0000000033', suggestedStartNumber: null }),
  ).toEqual(AFTER_32);
});
