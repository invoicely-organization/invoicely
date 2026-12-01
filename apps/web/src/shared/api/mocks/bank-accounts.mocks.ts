import type { BankAccount } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of the bank accounts of a company (INV-92): the examples of the task, Банка ДСК in EUR (the default, 503.1)
// and УниКредит Булбанк in USD (504.1). Made-up IBANs with a right check sum.
const dsk: BankAccount = {
  id: '01a23290-0000-7000-8000-000000000001',
  iban: 'BG21STSA93000012345678',
  bankCode: 'STSA',
  bankName: 'Банка ДСК',
  currency: 'EUR',
  isDefault: true,
  chartAccountId: '01a23290-0000-7000-8000-000000000503',
  version: 1,
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T08:00:00.000Z',
  updatedBy: { id: '01a23290-0000-7000-8000-0000000000aa', fullName: 'Мария Тестова' },
};
const unicredit: BankAccount = {
  ...dsk,
  id: '01a23290-0000-7000-8000-000000000002',
  iban: 'BG44UNCR70001512345678',
  bankCode: 'UNCR',
  bankName: 'УниКредит Булбанк',
  currency: 'USD',
  isDefault: false,
  chartAccountId: '01a23290-0000-7000-8000-000000000504',
};

const LIST = '*/api/v1/companies/:companyId/bank-accounts';
const ONE = `${LIST}/:bankAccountId`;

export const bankAccountsHandlers = [
  http.get(LIST, () => HttpResponse.json({ items: [dsk, unicredit], nextCursor: null })),
  http.post(LIST, () => HttpResponse.json(dsk, { status: 201 })),
  http.patch(ONE, () => HttpResponse.json({ ...unicredit, version: 2 })),
  http.delete(ONE, () => new HttpResponse(null, { status: 204 })),
];
