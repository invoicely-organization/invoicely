// The points of the menu of a company, in one file (INV-109). INV-109 builds the menu and adds its rows and their
// labels, places and phone flags here; INV-134 turns "Документи" on. Until then the file holds only what INV-210 К7
// reads: after "Добави фирма" the user lands in "Документи" only when that row is on.
export interface CompanyNavItem {
  readonly id: string;
  /** The address, with `$companyId` in the place of the company. */
  readonly to: string;
  /** A point that is not on is not shown, and nothing leads to it. */
  readonly enabled: boolean;
}

export const companyNavItems: readonly CompanyNavItem[] = [{ id: 'documents', to: '/c/$companyId/documents', enabled: false }];
