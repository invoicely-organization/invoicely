import { companyNavTexts } from './texts';

// The points of the menu of a company, in one file (INV-109): each has a label, an address under /c/$companyId, a place
// (`bar` is the strip at the top, `more` the panel "Още"), a sentence for the rows of the panel, `enabled` and `phone`
// (shown on a phone, ADR-001 §17). A point that is not `enabled` is described but not shown, and nothing leads to it.
// INV-210 К7 reads the row "Документи" here: after "Добави фирма" the user lands in "Документи" only when it is on.
// The menu itself (CompanyNav) and the other rows come with INV-109; INV-134 turns "Документи" on.
export interface CompanyNavItem {
  readonly id: string;
  readonly label: string;
  /** The address, with `$companyId` in the place of the company. */
  readonly to: string;
  readonly place: 'bar' | 'more';
  readonly description?: string;
  readonly enabled: boolean;
  readonly phone: boolean;
}

export const companyNavItems: readonly CompanyNavItem[] = [
  // On a phone too (INV-109: under 768 px the panel has "Табло", then "Документи" once INV-134 turns it on).
  { id: 'documents', label: companyNavTexts.documents, to: '/c/$companyId/documents', place: 'bar', enabled: false, phone: true },
];

/** The address of a point of the menu for one company. */
export function companyNavPath(item: CompanyNavItem, companyId: string): string {
  return item.to.replace('$companyId', encodeURIComponent(companyId));
}
