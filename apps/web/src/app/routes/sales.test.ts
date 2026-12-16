// The tests of the address of „Фактури за продажба“ (sales.tsx): what of it the screen is given.
import { describe, expect, test } from 'vitest';
import { salesSearch } from './sales';

const DOC = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';

describe('the address of the register', () => {
  test('the open document and its form are kept, so a reload leaves the form open', () => {
    expect(salesSearch({ doc: DOC, edit: true })).toEqual({ doc: DOC, edit: true });
  });

  test('a document opens in the panel unless the address says its form', () => {
    expect(salesSearch({ doc: DOC })).toEqual({ doc: DOC });
    expect(salesSearch({ doc: DOC, edit: 'yes' })).toEqual({ doc: DOC });
  });

  test('there is no form without a document', () => {
    expect(salesSearch({ edit: true })).toEqual({});
    expect(salesSearch({ doc: 'not-an-id', edit: true })).toEqual({});
  });
});
