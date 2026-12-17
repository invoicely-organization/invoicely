// What is flagged on an expense: the errors stop the confirmation, the warnings ask for a check. The world is the one
// of the prototype: „Хотел Рила“ with two rates (180,00 + 16,20 + 35,00 + 7,00 = 238,20), the fuel whose number cannot
// be read, and a file no scan has read.
import { describe, expect, test } from 'vitest';
import { type ExpenseFacts, SCAN_OFF_NOTE, expenseProblems, problemCounts } from './index.ts';

const HOTEL: ExpenseFacts = {
  supplierName: 'Хотел Рила АД',
  number: '0000004512',
  issueDate: '2026-12-10',
  netCents: 21500,
  grossCents: 23820,
  scanNotes: [],
};

describe('what is flagged on an expense', () => {
  test('a read expense with every required field has nothing flagged', () => {
    expect(expenseProblems(HOTEL)).toEqual([]);
    expect(problemCounts(expenseProblems(HOTEL))).toEqual({ errors: 0, warnings: 0 });
  });

  test('the fuel without a number: one error at the number, which stops the confirmation', () => {
    const fuel: ExpenseFacts = {
      ...HOTEL,
      supplierName: 'Петрол Трейд ООД',
      number: null,
      scanNotes: [{ field: 'number', severity: 'warning', text: 'Номерът не се чете: листът е смачкан' }],
    };
    const problems = expenseProblems(fuel);
    // The errors come before the warnings.
    expect(problems.map((p) => [p.field, p.severity])).toEqual([
      ['number', 'error'],
      ['number', 'warning'],
    ]);
    expect(problems[0]?.text).toBe('Липсва номерът на документа');
    expect(problemCounts(problems)).toEqual({ errors: 1, warnings: 1 });
  });

  test('a sum of 0,00 is a sum: only a missing one is flagged', () => {
    expect(expenseProblems({ ...HOTEL, netCents: 0, grossCents: 0 })).toEqual([]);
  });

  test('a file no scan has read: the five required fields are errors, the note of the scan a warning for the whole expense', () => {
    const empty: ExpenseFacts = { supplierName: null, number: null, issueDate: null, netCents: null, grossCents: null, scanNotes: [SCAN_OFF_NOTE] };
    const problems = expenseProblems(empty);
    expect(problems.filter((p) => p.severity === 'error').map((p) => p.field)).toEqual(['supplierName', 'number', 'issueDate', 'net', 'gross']);
    expect(problems.at(-1)).toEqual({ field: null, severity: 'warning', text: 'Сканирането не е включено. Попълни разхода на ръка.' });
    expect(problemCounts(problems)).toEqual({ errors: 5, warnings: 1 });
  });
});
