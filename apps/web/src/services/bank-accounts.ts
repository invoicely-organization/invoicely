import { getListBankAccountsQueryKey, listBankAccounts, useListBankAccounts } from './generated';
import { prefetch } from './query-client';
import type { ListBankAccounts200, ListBankAccounts200ItemsItem } from './generated/model';

// The bank accounts of a company (INV-92; ADR-003 §3): GET /companies/{companyId}/bank-accounts through the generated
// client (ADR-001 §4), the oldest first.
export type BankAccount = ListBankAccounts200ItemsItem;
export type BankAccountList = ListBankAccounts200;

// ADR-001 §4: the key starts with the company; a write refreshes it.
export const bankAccountKeys = {
  list: (companyId: string) => getListBankAccountsQueryKey(companyId),
};

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function useBankAccounts(companyId: string) {
  return useListBankAccounts(companyId, { query: { retry: false } });
}

// Ahead of the screen (a link pointed at): the same key and request as useBankAccounts.
export function prefetchBankAccounts(companyId: string): void {
  prefetch(bankAccountKeys.list(companyId), (signal) => listBankAccounts(companyId, { signal }));
}
