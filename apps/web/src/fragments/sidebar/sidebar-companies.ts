// The companies under the switcher of the sidebar, by the Bulgarian alphabet. `q` (trimmed, any case) keeps those
// with it in their name or their ЕИК; an empty one keeps them all.
interface SidebarCompany {
  readonly name: string;
  readonly eik: string;
}

export function sidebarCompanies<T extends SidebarCompany>(companies: readonly T[], q: string): T[] {
  const text = q.trim().toLocaleLowerCase('bg');
  return companies
    .filter((c) => text === '' || c.name.toLocaleLowerCase('bg').includes(text) || c.eik.includes(text))
    .sort((a, b) => a.name.localeCompare(b.name, 'bg'));
}

// Up to this many companies are all in sight; over it the sidebar gives a search over them.
const WITHOUT_SEARCH = 6;

export function showsCompanySearch(count: number): boolean {
  return count > WITHOUT_SEARCH;
}
