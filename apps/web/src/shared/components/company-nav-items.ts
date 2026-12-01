// The points of the menu of a company, all in one file (INV-109; the decision of Yoan of 01.12.2026). Each has a label,
// an address (with `$companyId` in the place of the company), a place, a sentence for the rows of a panel, `enabled`
// and `phone`:
// - `bar`: a point of the bar on top, in this order, before „Още“;
// - `more`: a row of the panel „Още“;
// - `phone`: a row only of the panel „Меню“ of a phone, under the points of the bar (INV-148 adds „Качи документи“).
// `phone: true` is a point or row that is in the panel „Меню“ of a phone too; in v1 every one is, since a phone shows
// the whole menu (К19). A point that is not `enabled` is not shown and nothing leads to it: the task „Свързване“ of each
// section turns its row on (INV-134 „Документи“, INV-172 „Продажби“, INV-147 „Контрагенти“, INV-158 „Продукти и
// услуги“). INV-210 К7 reads „Документи“: after „Добави фирма“ the user lands there only when it is on.
import { companyNavTexts as t } from './texts';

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
  { id: 'dashboard', label: t.dashboard, to: '/', place: 'bar', enabled: true, phone: true },
  { id: 'tasks', label: t.tasks, to: '/c/$companyId/tasks', place: 'bar', enabled: true, phone: true },
  { id: 'documents', label: t.documents, to: '/c/$companyId/documents', place: 'bar', enabled: false, phone: true },
  { id: 'sales', label: t.sales, to: '/c/$companyId/sales', place: 'bar', enabled: false, phone: true },
  { id: 'data', label: t.data, hint: t.dataHint, to: '/c/$companyId', place: 'more', enabled: true, phone: true },
  { id: 'deadlines', label: t.deadlines, hint: t.deadlinesHint, to: '/c/$companyId/deadlines', place: 'more', enabled: true, phone: true },
  {
    id: 'counterparties',
    label: t.counterparties,
    hint: t.counterpartiesHint,
    to: '/c/$companyId/counterparties',
    place: 'more',
    enabled: false,
    phone: true,
  },
  { id: 'products', label: t.products, hint: t.productsHint, to: '/c/$companyId/products', place: 'more', enabled: false, phone: true },
  { id: 'numbering', label: t.numbering, hint: t.numberingHint, to: '/c/$companyId/numbering', place: 'more', enabled: true, phone: true },
  // INV-92 К18: the section of the card, with no address of its own.
  {
    id: 'bank-accounts',
    label: t.bankAccounts,
    hint: t.bankAccountsHint,
    to: '/c/$companyId#bank-accounts',
    place: 'more',
    enabled: true,
    phone: true,
  },
  { id: 'periods', label: t.periods, hint: t.periodsHint, to: '/c/$companyId/periods', place: 'more', enabled: true, phone: true },
  { id: 'chart', label: t.chart, hint: t.chartHint, to: '/c/$companyId/chart-accounts', place: 'more', enabled: true, phone: true },
];

/** The path and the anchor of an item in one company: { path: "/c/<id>", hash: "bank-accounts" }. */
export function companyNavTarget(item: Pick<CompanyNavItem, 'to'>, companyId: string): { readonly path: string; readonly hash: string } {
  const [path = '', hash = ''] = item.to.replace('$companyId', encodeURIComponent(companyId)).split('#');
  return { path, hash };
}

/** The address of an item in one company: "/c/<id>/deadlines", "/c/<id>#bank-accounts". */
export function companyNavHref(item: Pick<CompanyNavItem, 'to'>, companyId: string): string {
  const { path, hash } = companyNavTarget(item, companyId);
  return hash === '' ? path : `${path}#${hash}`;
}

// К23: a company opens on „Задачи“ (from the dashboard and from the switcher outside a company) while that point is on;
// before, on „Данни на фирмата“, /c/$companyId.
export function companyHomePath(companyId: string, items: readonly CompanyNavItem[] = companyNavItems): string {
  const tasks = items.find((item) => item.id === 'tasks' && item.enabled);
  return tasks === undefined ? `/c/${encodeURIComponent(companyId)}` : companyNavHref(tasks, companyId);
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
