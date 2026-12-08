import { companyHomePath } from '../company-nav/company-nav-items';

// INV-90 К3 (ADR-001 §3 „Смяна на фирма“): the address of the same section in another firm, without identifiers and
// filters. The first part after /c/$companyId/ stays and the rest goes: /c/A/documents/123 → /c/B/documents. The search
// part (the filters) is not in a pathname, so it goes too. Outside a firm the choice opens the firm where every way into
// it opens it: „Задачи“ while that point of its menu is on (INV-109 К23), else its card.
export function switchPath(pathname: string, companyId: string): string {
  const firm = `/c/${encodeURIComponent(companyId)}`;
  const [, c, , section] = pathname.split('/');
  if (c !== 'c') return companyHomePath(companyId);
  return section !== undefined && section !== '' ? `${firm}/${section}` : firm;
}
