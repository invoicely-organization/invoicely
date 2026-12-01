// entities/bank-account: a bank account of a company („Банкова сметка“, INV-92; ADR-003 §3): the query of
// GET /bank-accounts, how an IBAN is shown and the row of a list.
export { bankAccountKeys, useBankAccounts } from './bank-account-queries';
export type { BankAccount, BankAccountList } from './bank-account-queries';
export { BankAccountRow } from './bank-account-row';
export { groupedIban, shortIban } from './iban-text';
export { bankAccountTexts } from './texts';
