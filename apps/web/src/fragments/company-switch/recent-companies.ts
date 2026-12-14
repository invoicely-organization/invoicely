// INV-90 К5: the last opened firms, kept in this browser per user, at most RECENT_LIMIT, the last one first. Only the
// ids are kept; the menu shows them through the list of the companies of the workspace, so a firm the user no longer sees is not
// shown (К9). The storage may be off or full (a private window): then the menu works without them.
const RECENT_LIMIT = 5;

const keyOf = (userId: string) => `invoicely.recent-companies.${userId}`;

export function recentCompanyIds(userId: string): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function rememberCompany(userId: string, companyId: string): void {
  const next = [companyId, ...recentCompanyIds(userId).filter((id) => id !== companyId)].slice(0, RECENT_LIMIT);
  try {
    window.localStorage.setItem(keyOf(userId), JSON.stringify(next));
  } catch {
    // The storage is off or full: the menu shows no last opened firms.
  }
}
