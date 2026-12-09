// INV-226: the number written in an invoice (ADR-009 §4, the decision of 09.12.2026). The texts are the ones of the
// criteria of the task, copied by hand.
import { describe, expect, test } from 'vitest';
import { ERROR_CODES, ERROR_STATUS, fieldErrorsOf } from './errors.ts';
import { issueInvoice, saveIssuedInvoiceSchema, updateIssuedInvoiceSchema } from './issued-invoices.ts';
import {
  numberAtLeastMessage,
  numberNotAfterLastMessage,
  numberSequenceSchema,
  refusedNumberMessage,
  sequenceNumberOf,
  skippedNumbers,
} from './sequences.ts';

const INVOICE = {
  counterpartyId: null,
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: null,
  currency: 'EUR',
  bankAccountId: null,
  note: null,
  lines: [],
};

function requestedNumberError(input: unknown): string | undefined {
  const parsed = saveIssuedInvoiceSchema.safeParse(input);
  if (parsed.success) return undefined;
  return fieldErrorsOf(saveIssuedInvoiceSchema, parsed.error.issues, input).find((f) => f.path === 'requestedNumber')?.message;
}

describe('К13: a draft keeps the number written in „Фактура №“', () => {
  test('К13: 32, 0000000032 and an empty field pass; a draft without the field has none', () => {
    expect(saveIssuedInvoiceSchema.parse({ ...INVOICE, requestedNumber: '32' }).requestedNumber).toBe('32');
    expect(saveIssuedInvoiceSchema.parse({ ...INVOICE, requestedNumber: '0000000032' }).requestedNumber).toBe('0000000032');
    expect(saveIssuedInvoiceSchema.parse({ ...INVOICE, requestedNumber: null }).requestedNumber).toBeNull();
    expect(saveIssuedInvoiceSchema.parse(INVOICE).requestedNumber).toBeNull();
    expect(updateIssuedInvoiceSchema.parse({ ...INVOICE, version: 1 }).requestedNumber).toBeNull();
  });

  test('К13: 0, 11 digits, letters and a number (not text) are refused with „Номерът е от 1 до 10 цифри и е по-голям от 0“', () => {
    for (const wrong of ['0', '0000000000', '12345678901', '3a', '', 32]) {
      expect(requestedNumberError({ ...INVOICE, requestedNumber: wrong })).toBe('Номерът е от 1 до 10 цифри и е по-голям от 0');
    }
  });

  test('К13: the number 32 is 0000000032', () => {
    expect(sequenceNumberOf('32')).toBe('0000000032');
    expect(sequenceNumberOf('0000000032')).toBe('0000000032');
  });
});

describe('К15: a number not after the last one', () => {
  test('К15: „Номерът трябва да е след последния издаден 0000000032“', () => {
    expect(numberNotAfterLastMessage('0000000032')).toBe('Номерът трябва да е след последния издаден 0000000032');
    expect(numberAtLeastMessage('0000000150')).toBe('Номерът трябва да е поне 0000000150');
  });

  test('К15: after the last 0000000032, 30, 32 and 0000000032 are refused, 33 and 40 are taken', () => {
    const after32 = 'Номерът трябва да е след последния издаден 0000000032';
    expect(refusedNumberMessage('0000000032', '0000000033', '30')).toBe(after32);
    expect(refusedNumberMessage('0000000032', '0000000033', '32')).toBe(after32);
    expect(refusedNumberMessage('0000000032', '0000000033', '0000000032')).toBe(after32);
    expect(refusedNumberMessage('0000000032', '0000000033', '33')).toBeNull();
    expect(refusedNumberMessage('0000000032', '0000000033', '40')).toBeNull();
  });

  test('К15: with the start number 150 above every issued number, 100 is refused with „Номерът трябва да е поне 0000000150“', () => {
    expect(refusedNumberMessage(null, '0000000150', '100')).toBe('Номерът трябва да е поне 0000000150');
    expect(refusedNumberMessage('0000000032', '0000000150', '100')).toBe('Номерът трябва да е поне 0000000150');
    expect(refusedNumberMessage(null, '0000000150', '150')).toBeNull();
  });

  test('К15: „Издай“ answers 422 NUMBER_NOT_AFTER_LAST and no more START_NUMBER_REQUIRED', () => {
    expect(ERROR_CODES).toContain('NUMBER_NOT_AFTER_LAST');
    expect(ERROR_STATUS.NUMBER_NOT_AFTER_LAST).toBe(422);
    expect(issueInvoice.errors).toContain('NUMBER_NOT_AFTER_LAST');
    expect(issueInvoice.errors).not.toContain('START_NUMBER_REQUIRED');
  });
});

describe('К16: the numbers a jump skips', () => {
  test('К16: 40 after the next 0000000033 skips 0000000033 to 0000000039', () => {
    expect(skippedNumbers('0000000033', '40')).toEqual({ from: '0000000033', to: '0000000039' });
  });

  test('К16: 34 after the next 0000000033 skips only 0000000033', () => {
    expect(skippedNumbers('0000000033', '34')).toEqual({ from: '0000000033', to: '0000000033' });
  });

  test('К16: the next number itself, one before it, a wrong one or no next number skip nothing', () => {
    expect(skippedNumbers('0000000033', '33')).toBeNull();
    expect(skippedNumbers('0000000033', '0000000033')).toBeNull();
    expect(skippedNumbers('0000000033', '30')).toBeNull();
    expect(skippedNumbers('0000000033', '3a')).toBeNull();
    expect(skippedNumbers(null, '40')).toBeNull(); // К13: "първата фактура задава началото"
  });
});

describe('К18: the sequence in „Номерация“', () => {
  test('К18: the last number comes with its date of issue', () => {
    const sequence = {
      kind: 'invoice',
      startNumberSetAt: '2026-11-30T08:00:00.000Z',
      lastNumber: '0000000032',
      lastIssueDate: '2026-11-30',
      nextNumber: '0000000033',
      suggestedStartNumber: null,
      version: 2,
    };
    expect(numberSequenceSchema.parse(sequence)).toEqual(sequence);
    expect(numberSequenceSchema.safeParse({ ...sequence, lastIssueDate: undefined }).success).toBe(false);
  });
});
