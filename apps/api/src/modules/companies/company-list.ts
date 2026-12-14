import type { CompanyListItem } from '@invoicely/shared';

// By name in the order of the Bulgarian alphabet, whatever the case; the id orders two companies of one name.
const collator = new Intl.Collator('bg', { sensitivity: 'base' });
function byName(a: CompanyListItem, b: CompanyListItem): number {
  return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
}

// The list of „/“ and of the switcher: the companies the user has an active access to that match `q` (a part of the
// name in any case, "фирма а" finds "Фирма А ЕООД", or a part of the ЕИК), by name.
export function companyList(
  companies: readonly CompanyListItem[],
  accessible: ReadonlySet<string>,
  q: string | undefined,
): CompanyListItem[] {
  const query = (q ?? '').trim().toLocaleLowerCase('bg');
  return companies
    .filter((c) => accessible.has(c.id))
    .filter((c) => query === '' || c.name.toLocaleLowerCase('bg').includes(query) || c.eik.includes(query))
    .sort(byName);
}
