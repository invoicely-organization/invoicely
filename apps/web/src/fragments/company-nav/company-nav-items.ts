import { t } from '../../i18n/t';

export type CompanyNavPlace = 'bar' | 'more' | 'phone';

interface CompanyNavPoint {
  readonly id: string;
  readonly label: string;
  /** The address, with `$companyId` in the place of the company; "#…" is an anchor on that screen. */
  readonly to: string;
  /** A point that is not on is not shown, and nothing leads to it. */
  readonly enabled: boolean;
  /** Also in the panel „Меню“ of a phone (К19). */
  readonly phone: boolean;
}

// A point of the bar has no sentence; a row of a panel has one, under its name (К14).
export type CompanyNavItem = CompanyNavPoint &
  ({ readonly place: 'bar'; readonly hint?: undefined } | { readonly place: 'more' | 'phone'; readonly hint: string });

export const companyNavItems: readonly CompanyNavItem[] = [
  { id: 'dashboard', label: t('companyNav.dashboard'), to: '/', place: 'bar', enabled: true, phone: true },
  { id: 'sales', label: t('companyNav.sales'), to: '/c/$companyId/sales', place: 'bar', enabled: true, phone: true },
  { id: 'data', label: t('companyNav.data'), hint: t('companyNav.dataHint'), to: '/c/$companyId', place: 'more', enabled: true, phone: true },
  {
    id: 'counterparties',
    label: t('companyNav.counterparties'),
    hint: t('companyNav.counterpartiesHint'),
    to: '/c/$companyId/counterparties',
    place: 'more',
    enabled: true,
    phone: true,
  },
  { id: 'products', label: t('companyNav.products'), hint: t('companyNav.productsHint'), to: '/c/$companyId/products', place: 'more', enabled: true, phone: true },
  { id: 'numbering', label: t('companyNav.numbering'), hint: t('companyNav.numberingHint'), to: '/c/$companyId/numbering', place: 'more', enabled: true, phone: true },
  // INV-92 К18: the section of the card, with no address of its own.
  {
    id: 'bank-accounts',
    label: t('companyNav.bankAccounts'),
    hint: t('companyNav.bankAccountsHint'),
    to: '/c/$companyId#bank-accounts',
    place: 'more',
    enabled: true,
    phone: true,
  },
];

/** The path and the anchor of an item in one company: { path: "/c/<id>", hash: "bank-accounts" }. */
export function companyNavTarget(item: Pick<CompanyNavItem, 'to'>, companyId: string): { readonly path: string; readonly hash: string } {
  const [path = '', hash = ''] = item.to.replace('$companyId', encodeURIComponent(companyId)).split('#');
  return { path, hash };
}

/** The address of an item in one company: "/c/<id>/sales", "/c/<id>#bank-accounts". */
export function companyNavHref(item: Pick<CompanyNavItem, 'to'>, companyId: string): string {
  const { path, hash } = companyNavTarget(item, companyId);
  return hash === '' ? path : `${path}#${hash}`;
}

// A company opens (from the list of companies and from the switcher outside a company) on „Данни на фирмата“,
// /c/$companyId.
export function companyHomePath(companyId: string): string {
  return `/c/${encodeURIComponent(companyId)}`;
}

// The item of the address: the one whose path is the address or the start of it, the longest one (/c/<id>/documents/7
// is „Документи“); the card itself (/c/<id>) only at its own address. An item with an anchor is current only with that
// anchor in the address (/c/<id>#bank-accounts is „Банкови сметки“, not „Данни на фирмата“).
export function currentCompanyNavItem(
  items: readonly CompanyNavItem[],
  companyId: string,
  pathname: string,
  hash: string,
): CompanyNavItem | undefined {
  const at = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const anchor = hash.replace(/^#/, '');
  const card = `/c/${encodeURIComponent(companyId)}`;
  let best: { item: CompanyNavItem; score: number } | undefined;
  for (const item of items) {
    if (!item.enabled) continue;
    const target = companyNavTarget(item, companyId);
    if (!target.path.startsWith(card)) continue;
    const under = target.path !== card && at.startsWith(`${target.path}/`);
    if (at !== target.path && !under) continue;
    if (target.hash !== '' && target.hash !== anchor) continue;
    const score = target.path.length * 2 + (target.hash === '' ? 0 : 1);
    if (best === undefined || score > best.score) best = { item, score };
  }
  return best?.item;
}
