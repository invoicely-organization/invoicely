// The numbering of the documents a company issues (ADR-0001). The expected numbers are written by hand from the cases
// of the spec: a gap at 24 under a largest number 30, an empty sequence, a company that came from another program at
// 0000004311.
import { describe, expect, test } from 'vitest';
import { SEQUENCE_DOCUMENT_KINDS, fillsGap, VOIDED_NUMBER_REASON, changeNumber, gapsOf, issueDateRefusal, nextNumber, sequenceOf, startsSequence, voidNumber, type SequenceNumber } from './index.ts';

// The numbers `from`..`to` as the sequence keeps them, without the ones in `without`.
function numbers(from: number, to: number, without: readonly number[] = []): string[] {
  const out: string[] = [];
  for (let n = from; n <= to; n += 1) if (!without.includes(n)) out.push(String(n).padStart(10, '0'));
  return out;
}

describe('a new draft takes the largest number of its sequence plus one', () => {
  test('with a gap at 24 and a largest number 30 it takes 31, not the gap', () => {
    expect(nextNumber(numbers(1, 30, [24]))).toBe('0000000031');
  });

  test('the first draft of an empty sequence takes 0000000001', () => {
    expect(nextNumber([])).toBe('0000000001');
  });

  test('after the first draft is changed to 0000004311 the next one takes 0000004312', () => {
    expect(nextNumber(['0000004311'])).toBe('0000004312');
  });

  test('a draft that is deleted, or changed to another number, no longer holds its number', () => {
    // 0000000003 was a draft and is gone: only the documents that exist count.
    expect(nextNumber(['0000000001', '0000000002'])).toBe('0000000003');
  });
});

describe('the gaps are counted from the smallest number of the sequence up', () => {
  test('24 is a gap between 1 and 30', () => {
    expect(gapsOf(numbers(1, 30, [24]))).toEqual([{ from: '0000000024', to: '0000000024' }]);
  });

  test('a company that started at 0000004311 has no gaps under it', () => {
    expect(gapsOf(['0000004311', '0000004312'])).toEqual([]);
  });

  test('numbers left out in a row are one gap, from the first to the last of them', () => {
    expect(gapsOf(['0000000105', '0000000109', '0000000110'])).toEqual([{ from: '0000000106', to: '0000000108' }]);
  });

  test('an empty sequence has no gaps', () => {
    expect(gapsOf([])).toEqual([]);
  });
});

describe('the first draft of an empty sequence is told it may go on from another program', () => {
  test('0000000001 alone in its sequence starts it', () => {
    expect(startsSequence('0000000001', [])).toBe(true);
  });

  test('once changed to 0000004311 it needs no hint', () => {
    expect(startsSequence('0000004311', [])).toBe(false);
  });

  test('a draft in a sequence with other documents does not start it', () => {
    expect(startsSequence('0000000001', ['0000000002'])).toBe(false);
  });
});

// The sequence of the invoices of the spec: 1 to 30 with a gap at 24; 23 is of 10.11.2026 and 25 of 14.11.2026.
const DATES: Readonly<Record<string, string>> = { '0000000023': '2026-11-10', '0000000025': '2026-11-14', '0000000030': '2026-11-28' };
const OTHERS: readonly SequenceNumber[] = numbers(1, 30, [24]).map((number) => ({ number, issueDate: DATES[number] ?? null, issued: true }));

describe('the number of a draft is changed forward, or back into a gap', () => {
  test('forward, above every number of the sequence, it is taken with no warning', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000035', issueDate: '2026-12-16', others: OTHERS })).toEqual({ ok: true, warning: null });
  });

  test('the first draft of a company that issued elsewhere goes to 0000004311', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000004311', issueDate: '2026-12-16', others: [] })).toEqual({ ok: true, warning: null });
  });

  test('back into the gap 24, with a date between the dates of 23 and 25, it is taken with the warning that it fills a gap', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-12', others: OTHERS })).toEqual({
      ok: true,
      warning: { code: 'NUMBER_FILLS_GAP', message: 'Номер 0000000024 е пропуснат. Документът ще го запълни.' },
    });
  });

  test('the dates of the two neighbours themselves are between them', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-10', others: OTHERS }).ok).toBe(true);
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-14', others: OTHERS }).ok).toBe(true);
  });

  test('back into the gap with a date before the number under it is refused', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-09', others: OTHERS })).toEqual({
      ok: false,
      code: 'NUMBER_DATE_OUT_OF_ORDER',
      message: 'Номер 0000000023 е от 10.11.2026. Датата на издаване не може да е преди нея.',
    });
  });

  test('back into the gap with a date after the number above it is refused', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-12-16', others: OTHERS })).toEqual({
      ok: false,
      code: 'NUMBER_DATE_OUT_OF_ORDER',
      message: 'Номер 0000000025 е от 14.11.2026. Датата на издаване не може да е след нея.',
    });
  });

  test('a neighbour without a date is not compared with', () => {
    const others = [{ number: '0000000023', issueDate: null, issued: true }, { number: '0000000025', issueDate: null, issued: true }];
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-12-16', others }).ok).toBe(true);
  });

  test('forward is free whatever the dates: 31 of 20.11.2026 is taken though the issued 30 under it is of 28.11.2026', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000031', issueDate: '2026-11-20', others: OTHERS })).toEqual({ ok: true, warning: null });
  });

  test('the date of a draft next to the gap does not count: the nearest issued numbers do', () => {
    // 25 is a draft of 1.11.2026; the issued number above the gap is 26, of 16.11.2026.
    const others: SequenceNumber[] = [
      { number: '0000000023', issueDate: '2026-11-10', issued: true },
      { number: '0000000025', issueDate: '2026-11-01', issued: false },
      { number: '0000000026', issueDate: '2026-11-16', issued: true },
    ];
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-15', others }).ok).toBe(true);
    expect(changeNumber({ sequence: 'invoice', number: '0000000024', issueDate: '2026-11-17', others })).toMatchObject({
      ok: false,
      message: 'Номер 0000000026 е от 16.11.2026. Датата на издаване не може да е след нея.',
    });
  });

  test('a void number that fills a gap is of the day it was made void and is not in the order of the dates', () => {
    // „Анулирай номера“ on 25 on 16.12.2026: 26 of 12.11.2026 is still between the issued 23 and 27.
    const others: SequenceNumber[] = [
      { number: '0000000023', issueDate: '2026-11-10', issued: true },
      { number: '0000000025', issueDate: '2026-12-16', issued: false },
      { number: '0000000027', issueDate: '2026-11-16', issued: true },
    ];
    expect(changeNumber({ sequence: 'invoice', number: '0000000026', issueDate: '2026-11-12', others }).ok).toBe(true);
  });

  test('a number another document carries is refused', () => {
    expect(changeNumber({ sequence: 'invoice', number: '0000000025', issueDate: '2026-11-14', others: OTHERS })).toEqual({
      ok: false,
      code: 'NUMBER_TAKEN',
      message: 'Номер 0000000025 вече е на друг документ',
    });
  });

  test.each(['4311', '00000000311', ' 000000031', '000000031а', '', '0000000000'])('„%s“ is not a number of ten digits and is refused', (number) => {
    expect(changeNumber({ sequence: 'invoice', number, issueDate: '2026-12-16', others: OTHERS })).toEqual({
      ok: false,
      code: 'NUMBER_INVALID',
      message: 'Номерът е десет цифри',
    });
  });

  test('a proforma goes back to a free number with no warning: the proformas have no gaps', () => {
    expect(changeNumber({ sequence: 'proforma', number: '0000000024', issueDate: '2026-11-12', others: OTHERS })).toEqual({ ok: true, warning: null });
  });
});

describe('a document is issued with a date between the dates of the issued numbers next to it', () => {
  const issued: readonly SequenceNumber[] = [
    { number: '0000000023', issueDate: '2026-11-10', issued: true },
    { number: '0000000025', issueDate: '2026-11-14', issued: true },
  ];

  test('after „Анулирай номера“ on 27 today, 28 of 20.11.2026 is issued: the void number is not in the order of the dates', () => {
    const others = [...issued, { number: '0000000027', issueDate: '2026-12-16', issued: false }, { number: '0000000029', issueDate: '2026-11-25', issued: true }];
    expect(issueDateRefusal({ number: '0000000028', issueDate: '2026-11-20', others })).toBeNull();
    expect(issueDateRefusal({ number: '0000000028', issueDate: '2026-11-13', others })).toMatchObject({ message: 'Номер 0000000025 е от 14.11.2026. Датата на издаване не може да е преди нея.' });
  });

  test('24 of 12.11.2026 is issued', () => {
    expect(issueDateRefusal({ number: '0000000024', issueDate: '2026-11-12', others: issued })).toBeNull();
  });

  test('26 of 13.11.2026 is before the 25 under it and is refused', () => {
    expect(issueDateRefusal({ number: '0000000026', issueDate: '2026-11-13', others: issued })).toEqual({
      code: 'INVOICE_DATE_OUT_OF_ORDER',
      message: 'Номер 0000000025 е от 14.11.2026. Датата на издаване не може да е преди нея.',
    });
  });

  test('24 of 15.11.2026 is after the 25 above it and is refused', () => {
    expect(issueDateRefusal({ number: '0000000024', issueDate: '2026-11-15', others: issued })).toEqual({
      code: 'INVOICE_DATE_OUT_OF_ORDER',
      message: 'Номер 0000000025 е от 14.11.2026. Датата на издаване не може да е след нея.',
    });
  });
});

describe('„Анулирай номера“ fills a gap with a void invoice', () => {
  // „Фючър Екс“ of the prototype: 101 to 112 without 108.
  const taken = numbers(101, 112, [108]);

  test('number 108 is a gap: it becomes a void invoice with that number, of today, with the reason of a filled gap', () => {
    expect(voidNumber({ number: '0000000108', taken, today: '2026-12-16' })).toEqual({
      ok: true,
      document: { kind: 'invoice', status: 'void', number: '0000000108', issueDate: '2026-12-16', voidReason: 'Анулиран номер, запълва пропуск' },
    });
    expect(VOIDED_NUMBER_REASON).toBe('Анулиран номер, запълва пропуск');
  });

  test('after it number 108 is not a gap any more and is not voided again', () => {
    const after = [...taken, '0000000108'];
    expect(gapsOf(after)).toEqual([]);
    expect(voidNumber({ number: '0000000108', taken: after, today: '2026-12-16' })).toMatchObject({ ok: false, code: 'NUMBER_NOT_A_GAP' });
  });

  test('a number of a document, one under the smallest and one above the largest are not gaps', () => {
    for (const number of ['0000000107', '0000000100', '0000000113', '108']) {
      expect(voidNumber({ number, taken, today: '2026-12-16' })).toEqual({
        ok: false,
        code: 'NUMBER_NOT_A_GAP',
        message: 'Този номер не е пропуск в поредицата',
      });
    }
  });
});

describe('the two sequences', () => {
  test('an invoice and its notes share one sequence, the proformas have their own', () => {
    expect(['invoice', 'credit_note', 'debit_note', 'proforma'].map((kind) => sequenceOf(kind as 'invoice'))).toEqual(['invoice', 'invoice', 'invoice', 'proforma']);
    expect(SEQUENCE_DOCUMENT_KINDS).toEqual({ invoice: ['invoice', 'debit_note', 'credit_note'], proforma: ['proforma'] });
  });
});

describe('a void invoice that fills a gap', () => {
  const AT = new Date('2026-12-16T10:00:00Z');

  test('is a void document that was never issued: the one „Анулирай номера“ made', () => {
    expect(fillsGap({ status: 'void', issuedAt: null })).toBe(true);
  });

  test('an issued document made void, a draft and an issued document are not', () => {
    expect(fillsGap({ status: 'void', issuedAt: AT })).toBe(false);
    expect(fillsGap({ status: 'draft', issuedAt: null })).toBe(false);
    expect(fillsGap({ status: 'issued', issuedAt: AT })).toBe(false);
  });
});
