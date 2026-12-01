// INV-90 „Превключвам фирма от падащо меню горе“: the switcher of the firm in the top bar, for S-16, S-06 step 6 and
// e2e/scenarios/inv90-prevklyuchvatel.spec.ts. Texts exactly as in the task.
//
// Contract these helpers assume: the switcher is the pill of shared/ui FirmPill in the top bar (role "banner"), a
// button with aria-haspopup="dialog"; its menu is the floating panel of shared/ui Popover (role "dialog") with the
// search field „Търси фирма или ЕИК“ (role "searchbox"), the row „Всички фирми“ and a list per group, named by its label
// („Последно отворени“, „Фирми“), with one button per firm.
import { expect, type Locator, type Page } from '@playwright/test';

export const S = {
  allFirms: 'Всички фирми', // К1, К4, К12, К15
  allFirmsHint: 'Таблото и сроковете', // К12
  search: 'Търси фирма или ЕИК', // К12
  recent: 'Последно отворени', // К5, К16
  firms: 'Фирми', // К16
  noMatch: 'Няма фирми по търсенето', // К10
  noFirms: 'Още нямаш фирми', // К10
  unsaved: 'Имаш незаписани промени. Да ги откажа ли?', // К6
  stay: 'Остани', // К6
  discard: 'Откажи промените', // К6
  product: 'Invoicely', // К15: the logo
  data: 'Данни на фирмата', // the section of the card (INV-83)
  periods: 'Периоди', // the section of the card (INV-83)
} as const;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function logo(page: Page): Locator {
  return page.getByRole('banner').getByRole('link', { name: S.product, exact: true });
}

export function switcher(page: Page): Locator {
  return page.getByRole('banner').locator('button[aria-haspopup="dialog"]');
}

// The open menu: the panel that holds the search field „Търси фирма или ЕИК“.
export function menu(page: Page): Locator {
  return page.getByRole('dialog').filter({ has: page.getByRole('searchbox', { name: S.search }) });
}

export function menuSearch(page: Page): Locator {
  return menu(page).getByRole('searchbox', { name: S.search });
}

export async function openMenu(page: Page): Promise<Locator> {
  await switcher(page).click();
  await expect(menu(page)).toBeVisible();
  return menu(page);
}

// The row of a firm in the menu.
export function firmRow(page: Page, name: string): Locator {
  return menu(page).getByRole('button', { name: new RegExp(escape(name)) });
}

export function allFirmsRow(page: Page): Locator {
  return menu(page).getByRole('button', { name: new RegExp(`^${escape(S.allFirms)}`) });
}

export function group(page: Page, label: string): Locator {
  return menu(page).getByRole('list', { name: label, exact: true });
}

// The names of the firms of a group, in their order.
export async function namesIn(list: Locator, names: readonly string[]): Promise<string[]> {
  const texts = await list.getByRole('button').allTextContents();
  return texts.map((t) => names.find((n) => t.includes(n)) ?? t);
}

// The unsaved changes question of К6.
export function unsavedQuestion(page: Page): Locator {
  return page.getByRole('dialog', { name: S.unsaved });
}

// A made-up 9-digit ЕИК with its check digit (the rule of the БУЛСТАТ number: the weights 1 to 8 modulo 11; when that
// gives 10, the weights 3 to 10; when that gives 10 again, 0). 203456783 (Фирма А ЕООД of the seeds) is one.
export function madeUpEik(first8: string): string {
  const digits = [...first8].map(Number);
  const rest = (from: number) => digits.reduce((sum, d, i) => sum + d * (from + i), 0) % 11;
  let check = rest(1);
  if (check === 10) check = rest(3) % 10;
  return `${first8}${check}`;
}
