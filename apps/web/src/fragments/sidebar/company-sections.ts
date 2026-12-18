import type { TextKey } from '../../i18n/t';

// The sections of an open company, nested under its name in the sidebar in groups that fold (A+). The one list of
// them: a sector that brings a section adds it to its group here, and a group that is not here yet comes with its
// first section, in the order of the finished product: Продажби, Разходи, Пари, Данъци, Счетоводство, Хора и
// договори, Активи и склад, Фирмата. So there is never an empty group. `to` is the address of the section; „Данни на
// фирмата“ is the company's own address, so it is current only there (`exact`), not under the other sections.
export const COMPANY_SECTION_GROUPS = [
  {
    id: 'sales',
    label: 'companySections.group.sales',
    sections: [
      { id: 'sales', label: 'companySections.sales', to: '/c/$companyId/sales', exact: false },
      { id: 'counterparties', label: 'companySections.counterparties', to: '/c/$companyId/counterparties', exact: false },
      { id: 'products', label: 'companySections.products', to: '/c/$companyId/products', exact: false },
    ],
  },
  {
    id: 'expenses',
    label: 'companySections.group.expenses',
    sections: [{ id: 'expenses', label: 'companySections.expenses', to: '/c/$companyId/expenses', exact: false }],
  },
  {
    // PROTOTYPE, throwaway: „Счетоводство“ of the sector „Контиране и сметкоплан“.
    id: 'accounting',
    label: 'companySections.group.accounting',
    sections: [
      { id: 'posting', label: 'companySections.posting', to: '/c/$companyId/posting', exact: false },
      { id: 'journal', label: 'companySections.journal', to: '/c/$companyId/journal', exact: false },
      { id: 'trial-balance', label: 'companySections.trialBalance', to: '/c/$companyId/trial-balance', exact: false },
      { id: 'accounts', label: 'companySections.accounts', to: '/c/$companyId/accounts', exact: false },
    ],
  },
  {
    id: 'company',
    label: 'companySections.group.company',
    sections: [
      { id: 'data', label: 'companySections.data', to: '/c/$companyId', exact: true },
      { id: 'bank-accounts', label: 'companySections.bankAccounts', to: '/c/$companyId/bank-accounts', exact: false },
    ],
  },
] as const satisfies readonly {
  id: string;
  label: TextKey;
  sections: readonly { id: string; label: TextKey; to: string; exact: boolean }[];
}[];

export type CompanySectionGroupId = (typeof COMPANY_SECTION_GROUPS)[number]['id'];

const COMPANY_ADDRESS = '/c/$companyId';

/** The group of the section the address `pathname` is in, or under; none outside the sections of a company. */
export function groupOfPath(pathname: string): CompanySectionGroupId | undefined {
  const [, root, companyId, segment = ''] = pathname.split('/');
  if (root !== 'c' || companyId === undefined || companyId === '') return undefined;
  return COMPANY_SECTION_GROUPS.find((group) => group.sections.some((section) => section.to === (segment === '' ? COMPANY_ADDRESS : `${COMPANY_ADDRESS}/${segment}`)))?.id;
}

/** Whether a group shows its sections: the one of the open section always, another one after a click on its name. */
export function showsSections(groupId: string, currentGroupId: string | undefined, unfolded: readonly string[]): boolean {
  return groupId === currentGroupId || unfolded.includes(groupId);
}
