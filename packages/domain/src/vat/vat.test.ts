// INV-82 К1: the check digits of an ЕИК and the VAT number built from it.
import { describe, expect, test } from 'vitest';
import * as shared from '@invoicely/shared';
import { isValidEik, vatNumberOf } from './index.js';

describe('isValidEik', () => {
  test('К1: 175074752 is valid and 175074753, with the wrong check digit, is not', () => {
    expect(isValidEik('175074752')).toBe(true);
    expect(isValidEik('175074753')).toBe(false);
  });

  test('a first remainder of 10 is counted again with the second weights', () => {
    expect(isValidEik('200000015')).toBe(true); // second remainder 5
    expect(isValidEik('200000010')).toBe(false);
  });

  test('a second remainder of 10 gives the check digit 0', () => {
    expect(isValidEik('200000900')).toBe(true);
    expect(isValidEik('200000901')).toBe(false);
  });

  test('13 digits of a branch: the 9th and the 13th are both checked', () => {
    expect(isValidEik('1750747520004')).toBe(true);
    expect(isValidEik('1750747520005')).toBe(false); // the 13th is wrong
    expect(isValidEik('1750747530004')).toBe(false); // the 9th is wrong
    expect(isValidEik('1750747520360')).toBe(true); // both remainders of the branch part are 10: the digit is 0
  });

  test('anything but 9 or 13 digits is not an ЕИК', () => {
    for (const eik of ['', '17507475', '1750747520', '17507475a', ' 175074752', 'BG175074752']) {
      expect(isValidEik(eik)).toBe(false);
    }
  });
});

test('vatNumberOf: BG plus the ЕИК', () => {
  expect(vatNumberOf('175074752')).toBe('BG175074752');
});

// INV-132 Agent notes: the check of the ЕИК moved to packages/shared, so the web and the api check the same way; this
// place calls it, and there is no second check.
test('the check of the ЕИК and the VAT number are the functions of packages/shared', () => {
  expect(isValidEik).toBe(shared.isValidEik);
  expect(vatNumberOf).toBe(shared.vatNumberOf);
});
