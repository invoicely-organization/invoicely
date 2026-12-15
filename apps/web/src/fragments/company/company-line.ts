import { t } from '../../i18n/t';

// The muted line under the title of a section of a company: „Фирма А ЕООД · ЕИК 175074752“; none while the company
// loads.
export function companyLine(company: { readonly name: string; readonly eik: string } | undefined): string | undefined {
  return company === undefined ? undefined : t('company.line', { name: company.name, eik: company.eik });
}
