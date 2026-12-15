import type { TextKey } from '../../i18n/t';

// The sections of an open company, nested under its name in the sidebar, in this order. The one list of them: a later
// sector that brings the groups of A+ changes this list, not the frame. `to` is the address of the section; „Данни на
// фирмата“ is the company's own address, so it is current only there (`exact`), not under the other sections.
export const COMPANY_SECTIONS = [
  { id: 'sales', label: 'companySections.sales', to: '/c/$companyId/sales', exact: false },
  { id: 'counterparties', label: 'companySections.counterparties', to: '/c/$companyId/counterparties', exact: false },
  { id: 'products', label: 'companySections.products', to: '/c/$companyId/products', exact: false },
  { id: 'data', label: 'companySections.data', to: '/c/$companyId', exact: true },
  { id: 'bank-accounts', label: 'companySections.bankAccounts', to: '/c/$companyId/bank-accounts', exact: false },
  { id: 'numbering', label: 'companySections.numbering', to: '/c/$companyId/numbering', exact: false },
] as const satisfies readonly { id: string; label: TextKey; to: string; exact: boolean }[];
