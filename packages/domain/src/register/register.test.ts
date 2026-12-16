// The register of the sales documents: the state of a row, the months with the sum of what was issued and the gaps of
// the numbering in their place. The documents are the ones of „Фючър Екс“ of the prototype's world, on 16.12.2026; the
// sums are written by hand.
import { describe, expect, test } from 'vitest';
import { type RegisterDocument, issuedEurCents, owedEurCents, paymentOf, registerRows, rowStateOf, showsGaps } from './index.ts';

const TODAY = '2026-12-16';

describe('the state of a row', () => {
  const issued = { kind: 'invoice', status: 'issued', dueDate: '2026-12-18', paidOn: null } as const;

  test('a draft is „Чернова“ and a void document „Анулирана“, whatever their dates', () => {
    expect(rowStateOf({ ...issued, status: 'draft', dueDate: '2026-12-01' }, TODAY)).toBe('draft');
    expect(rowStateOf({ ...issued, status: 'void', dueDate: '2026-12-01' }, TODAY)).toBe('voided');
  });

  test('an issued document with a day of payment is „Платена“, also after its due date', () => {
    expect(rowStateOf({ ...issued, dueDate: '2026-12-08', paidOn: '2026-12-10' }, TODAY)).toBe('paid');
  });

  test('an issued unpaid document is „Неплатена“ until its due date has passed', () => {
    expect(rowStateOf(issued, TODAY)).toBe('unpaid');
    expect(rowStateOf({ ...issued, dueDate: TODAY }, TODAY)).toBe('unpaid');
    expect(rowStateOf({ ...issued, dueDate: null }, TODAY)).toBe('unpaid');
  });

  test('an issued unpaid document with a due date in the past is „Просрочена“', () => {
    expect(rowStateOf({ ...issued, dueDate: '2026-12-08' }, TODAY)).toBe('overdue');
  });

  test('a proforma is never „Просрочена“', () => {
    expect(rowStateOf({ ...issued, kind: 'proforma', dueDate: '2026-12-08' }, TODAY)).toBe('unpaid');
  });
});

describe('the sum of what was issued in a month, in euro', () => {
  test('December 2026 of „Фючър Екс“: the invoices less the credit note, without the draft and the proforma', () => {
    const december = [
      { kind: 'invoice', status: 'issued', grossEurCents: 118_800 }, // 107: 990,00 € and 20 %
      { kind: 'invoice', status: 'issued', grossEurCents: 378_000 }, // 109: an intra-community supply, no VAT
      { kind: 'invoice', status: 'issued', grossEurCents: 10_200 }, // 110: 85,00 € and 20 %
      { kind: 'credit_note', status: 'issued', grossEurCents: 6_000 }, // 111: 50,00 € and 20 %, taken off
      { kind: 'invoice', status: 'draft', grossEurCents: 168_000 }, // 112
      { kind: 'proforma', status: 'issued', grossEurCents: 307_200 },
    ] as const;
    expect(issuedEurCents(december)).toBe(501_000);
  });

  test('a debit note adds to the sum and a void document does not count', () => {
    expect(
      issuedEurCents([
        { kind: 'invoice', status: 'issued', grossEurCents: 54_000 },
        { kind: 'debit_note', status: 'issued', grossEurCents: 1_200 },
        { kind: 'invoice', status: 'void', grossEurCents: 14_400 },
      ]),
    ).toBe(55_200);
  });

  test('a month with nothing issued is 0', () => {
    expect(issuedEurCents([{ kind: 'invoice', status: 'draft', grossEurCents: 100 }])).toBe(0);
  });
});

// A document of the register as the service reads it: from the newest date down, in a day from the largest number
// down, each with the next number above it in its sequence.
function doc(number: number, issueDate: string, more: Partial<RegisterDocument> = {}): RegisterDocument {
  return {
    kind: 'invoice',
    status: 'issued',
    number: String(number).padStart(10, '0'),
    issueDate,
    dueDate: null,
    paidOn: null,
    grossCents: 10_000,
    numberAbove: null,
    ...more,
  };
}

describe('the rows of the register', () => {
  test('every document is a row with its month, its state and its sum', () => {
    const rows = registerRows(
      [
        doc(110, '2026-12-09', { paidOn: '2026-12-09', grossCents: 10_200 }),
        doc(107, '2026-12-01', { dueDate: '2026-12-08', grossCents: 118_800, numberAbove: '0000000110' }),
        doc(105, '2026-11-25', { status: 'draft', grossCents: 356, numberAbove: '0000000107' }),
      ],
      { today: TODAY, gaps: false },
    );
    expect(rows.map((row) => (row.type === 'document' ? [row.document.number, row.month, row.state, row.grossCents] : row.type))).toEqual([
      ['0000000110', '2026-12', 'paid', 10_200],
      ['0000000107', '2026-12', 'overdue', 118_800],
      ['0000000105', '2026-11', 'draft', 356],
    ]);
  });

  test('the sum of a credit note is with a minus', () => {
    const [row] = registerRows([doc(111, '2026-12-10', { kind: 'credit_note', grossCents: 6_000 })], { today: TODAY, gaps: false });
    expect(row).toMatchObject({ type: 'document', grossCents: -6_000 });
  });

  test('number 108 is a row of a gap between 109 and 107, in the month of the document under it', () => {
    const rows = registerRows(
      [doc(109, '2026-12-04', { numberAbove: '0000000110' }), doc(107, '2026-11-30', { numberAbove: '0000000109' })],
      { today: TODAY, gaps: true },
    );
    expect(rows.map((row) => (row.type === 'gap' ? ['gap', row.from, row.to, row.month] : row.document.number))).toEqual([
      '0000000109',
      ['gap', '0000000108', '0000000108', '2026-11'],
      '0000000107',
    ]);
  });

  test('after number 108 is void it is a document and no gap is left', () => {
    const rows = registerRows(
      [
        doc(108, '2026-12-16', { status: 'void', numberAbove: '0000000109' }),
        doc(109, '2026-12-04', { numberAbove: '0000000110' }),
        doc(107, '2026-12-01', { numberAbove: '0000000108' }),
      ],
      { today: TODAY, gaps: true },
    );
    expect(rows.map((row) => row.type)).toEqual(['document', 'document', 'document']);
    expect(rows[0]).toMatchObject({ state: 'voided' });
  });

  test('numbers in a row that are missing are a row each, the largest first', () => {
    const rows = registerRows([doc(104, '2026-11-18', { numberAbove: '0000000107' })], { today: TODAY, gaps: true });
    expect(rows.map((row) => (row.type === 'gap' ? row.from : row.document.number))).toEqual(['0000000106', '0000000105', '0000000104']);
  });

  test('a long run of missing numbers is one row from its first to its last number', () => {
    const rows = registerRows([doc(1, '2026-11-18', { numberAbove: '0000004311' })], { today: TODAY, gaps: true });
    expect(rows[0]).toEqual({ type: 'gap', month: '2026-11', from: '0000000002', to: '0000004310' });
    expect(rows).toHaveLength(2);
  });

  test('the proformas have no gaps, and with the gaps off nobody has', () => {
    const proforma = doc(20, '2026-11-01', { kind: 'proforma', numberAbove: '0000000025' });
    expect(registerRows([proforma], { today: TODAY, gaps: true })).toHaveLength(1);
    expect(registerRows([doc(107, '2026-12-01', { numberAbove: '0000000109' })], { today: TODAY, gaps: false })).toHaveLength(1);
  });
});

describe('the gaps are shown only in the whole sequence of the invoices', () => {
  test('with no search and no filter, or with the filter „Фактури“', () => {
    expect(showsGaps({ q: '', kind: null, state: null })).toBe(true);
    expect(showsGaps({ q: '', kind: 'invoice', state: null })).toBe(true);
  });

  test('not while searching, with a filter by state, or among the notes or the proformas', () => {
    expect(showsGaps({ q: '108', kind: null, state: null })).toBe(false);
    expect(showsGaps({ q: '', kind: null, state: 'unpaid' })).toBe(false);
    expect(showsGaps({ q: '', kind: 'notes', state: null })).toBe(false);
    expect(showsGaps({ q: '', kind: 'proforma', state: null })).toBe(false);
  });
});

describe('„Платена“ and „Неплатена“', () => {
  test('an issued document is marked paid with today and unpaid with no day', () => {
    expect(paymentOf({ status: 'issued', paidOn: null }, true, TODAY)).toEqual({ ok: true, paidOn: TODAY });
    expect(paymentOf({ status: 'issued', paidOn: '2026-12-10' }, false, TODAY)).toEqual({ ok: true, paidOn: null });
  });

  test('a document already paid keeps the day it was paid when it is marked paid again', () => {
    expect(paymentOf({ status: 'issued', paidOn: '2026-12-10' }, true, TODAY)).toEqual({ ok: true, paidOn: '2026-12-10' });
  });

  test('a draft and a void document are not paid', () => {
    expect(paymentOf({ status: 'draft', paidOn: null }, true, TODAY)).toEqual({ ok: false, code: 'NOT_ISSUED', message: 'Документът не е издаден' });
    expect(paymentOf({ status: 'void', paidOn: null }, true, TODAY)).toEqual({ ok: false, code: 'DOCUMENT_VOID', message: 'Документът е анулиран' });
  });
});

describe('what a counterparty owes, in euro', () => {
  const unpaid = { status: 'issued', paidOn: null } as const;

  test('„Алфа Софт“: the unpaid invoice and debit note less the unpaid credit note', () => {
    expect(
      owedEurCents([
        { ...unpaid, kind: 'invoice', grossEurCents: 118_800 }, // 107: 990,00 € and 20 %
        { ...unpaid, kind: 'debit_note', grossEurCents: 1_200 },
        { ...unpaid, kind: 'credit_note', grossEurCents: 6_000 }, // 111: 50,00 € and 20 %, taken off
      ]),
    ).toBe(114_000);
  });

  test('„Платена“ takes the sum of the invoice off the debt, and „Неплатена“ puts it back', () => {
    const other = { ...unpaid, kind: 'invoice', grossEurCents: 54_000 } as const;
    const invoice = { ...unpaid, kind: 'invoice', grossEurCents: 10_200 } as const;
    expect(owedEurCents([other, invoice])).toBe(64_200);
    expect(owedEurCents([other, { ...invoice, paidOn: '2026-12-16' }])).toBe(54_000);
  });

  test('a paid credit note no longer lowers the debt', () => {
    expect(
      owedEurCents([
        { ...unpaid, kind: 'invoice', grossEurCents: 54_000 },
        { ...unpaid, kind: 'credit_note', grossEurCents: 6_000, paidOn: '2026-12-10' },
      ]),
    ).toBe(54_000);
  });

  test('the proformas, the drafts and the void documents are not owed', () => {
    expect(
      owedEurCents([
        { ...unpaid, kind: 'proforma', grossEurCents: 307_200 },
        { ...unpaid, kind: 'invoice', status: 'draft', grossEurCents: 168_000 },
        { ...unpaid, kind: 'invoice', status: 'void', grossEurCents: 14_400 },
      ]),
    ).toBe(0);
  });

  test('an unpaid credit note alone is a debt to the counterparty: below zero', () => {
    expect(owedEurCents([{ ...unpaid, kind: 'credit_note', grossEurCents: 6_000 }])).toBe(-6_000);
  });
});
