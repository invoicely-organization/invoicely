import { describe, expect, test } from 'vitest';
import { companyList } from './company-list.js';

const A = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881', name: 'фирма а ЕООД', eik: '204567893', city: null, people: [] };
const B = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0882', name: 'Фирма Б ООД', eik: '999000121', city: null, people: [] };
const CH = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0883', name: 'Чешма АД', eik: '999000139', city: null, people: [] };
const Z = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0884', name: 'Zeta Ltd', eik: '999000147', city: null, people: [] };
const ALL = [CH, Z, B, A];
const EVERY_ID = new Set(ALL.map((c) => c.id));

describe('companyList', () => {
  test('gives every accessible company by name in the order of the Bulgarian alphabet, whatever the case', () => {
    expect(companyList(ALL, EVERY_ID, undefined)).toEqual([A, B, CH, Z]);
  });

  test('leaves out a company without an active access', () => {
    expect(companyList(ALL, new Set([B.id, Z.id]), undefined)).toEqual([B, Z]);
  });

  test('finds by a part of the name in any case or by a part of the ЕИК', () => {
    expect(companyList(ALL, EVERY_ID, '  ФИРМА ')).toEqual([A, B]);
    expect(companyList(ALL, EVERY_ID, '9990001')).toEqual([B, CH, Z]);
    expect(companyList(ALL, EVERY_ID, '')).toEqual([A, B, CH, Z]);
  });
});
