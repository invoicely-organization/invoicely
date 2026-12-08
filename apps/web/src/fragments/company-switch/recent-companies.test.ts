// @vitest-environment jsdom
// INV-90 К5 and the Agent notes: the last opened firms are kept in the browser, per user, at most 5, the last one
// first; when the storage fails, the menu works without them. К9: they are kept by id only; what the menu shows of them
// comes from the dashboard of the workspace (tested in company-switch.test.tsx).
//
// Contract this test assumes: fragments/company-switch/recent-companies.ts exports `recentCompanyIds(userId)` (the ids,
// the last opened first) and `rememberCompany(userId, companyId)`.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { recentCompanyIds, rememberCompany } from './recent-companies';

const MARIA = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0001';
const GEORGI = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0002';
const FIRMS = ['a', 'b', 'v', 'g', 'd', 'e', 'zh'].map((x) => `0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0f${x.padStart(2, '0')}`);
const [A = '', B = '', V = ''] = FIRMS;

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('К5: when I open Фирма А, then Фирма Б, then the last opened are Фирма Б and Фирма А, in this order', () => {
  expect(recentCompanyIds(MARIA)).toEqual([]);
  rememberCompany(MARIA, A);
  rememberCompany(MARIA, B);
  expect(recentCompanyIds(MARIA)).toEqual([B, A]);
});

test('К5: a firm opened again goes first and is not there twice', () => {
  rememberCompany(MARIA, A);
  rememberCompany(MARIA, B);
  rememberCompany(MARIA, V);
  rememberCompany(MARIA, A);
  expect(recentCompanyIds(MARIA)).toEqual([A, V, B]);
});

test('К5: at most 5 are kept; the oldest goes', () => {
  for (const id of FIRMS) rememberCompany(MARIA, id);
  expect(recentCompanyIds(MARIA)).toEqual(FIRMS.slice(-5).reverse());
});

test('К5: per user: the firms Мария opened are not the last opened of Георги in the same browser', () => {
  rememberCompany(MARIA, A);
  rememberCompany(GEORGI, B);
  expect(recentCompanyIds(MARIA)).toEqual([A]);
  expect(recentCompanyIds(GEORGI)).toEqual([B]);
});

test('Agent notes: when the storage of the browser fails, reading gives none and remembering does not throw', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  expect(() => rememberCompany(MARIA, A)).not.toThrow();
  expect(recentCompanyIds(MARIA)).toEqual([]);
});

test('Agent notes: a stored value that is not a list of ids is read as none', () => {
  rememberCompany(MARIA, A);
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key !== null) window.localStorage.setItem(key, '{not json');
  }
  expect(recentCompanyIds(MARIA)).toEqual([]);
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key !== null) window.localStorage.setItem(key, JSON.stringify([1, { id: A }, A]));
  }
  expect(recentCompanyIds(MARIA)).toEqual([A]);
});
