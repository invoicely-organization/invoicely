// @vitest-environment jsdom
// INV-109: CompanyNav, the menu of a company, alone in a router of its own: К10 and К11 (the points of the bar and the
// current one), К14 and К15 (the panel „Още“ and where its rows lead), К16 (Esc, a click outside, the focus), К17 (two
// clicks at most) and К19 (the panel „Меню“ of a phone). The menu in the frame of the app (between the switcher and the
// avatar, К10, К18, К20–К23) is in apps/web/src/screens/app-layout/app-layout.test.tsx; the widths, the real keyboard
// and axe (К12, К19, К22) against the local stack in e2e/scenarios/inv109-menyu.spec.ts.
//
// Contract this test assumes: shared/components exports `CompanyNav` with `companyId` and `items` (default: the file
// company-nav-items.ts). It is one <nav> „Меню на фирмата“ (shared/ui NavPills): the points of the bar as links, „Още“
// and, for a phone, „Меню“, both buttons (`aria-expanded`); on a wide screen „Меню“ is hidden by the class
// `md:hidden`, under 768 px the other points by `max-md:hidden`. A panel is a dialog named by its title („Още“,
// „Меню“) with one link per row, named by the label of the row and described by its sentence.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'vitest';
import { CompanyNav, type CompanyNavItem, companyNavItems } from './index';

const ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9101';
const C = `/c/${ID}`;
const WAIT = { timeout: 5_000 };

// The texts of the task, exactly as written there.
const T = {
  nav: 'Меню на фирмата',
  dashboard: 'Табло', // К10
  tasks: 'Задачи', // К10
  documents: 'Документи', // К10, К11
  sales: 'Продажби', // К10
  more: 'Още', // К10, К14
  menu: 'Меню', // К19
  counterparties: 'Контрагенти', // К11, К14
  products: 'Продукти и услуги', // К14
};
// К14: the rows of „Още“ and the sentence under each, in this order.
const MORE_ROWS = [
  ['Данни на фирмата', 'Име, ЕИК, ДДС и адрес'],
  ['Срокове', 'Законовите срокове и напомнянията'],
  ['Номерация', 'Началните номера на фактурите и протоколите'],
  ['Банкови сметки', 'Сметките, които излизат във фактурите'],
  ['Периоди', 'Месеците на фирмата и кои са заключени'],
  ['Сметкоплан', 'Сметките на фирмата'],
] as const;

afterEach(() => cleanup());

// The menu at `path`, in a router whose every address shows it (as the frame does under /c/$companyId).
function renderNav(path: string, items: readonly CompanyNavItem[] = companyNavItems) {
  const rootRoute = createRootRoute({
    component: function Frame() {
      return (
        <>
          <header>
            <CompanyNav companyId={ID} items={items} />
          </header>
          <main>
            <Outlet />
          </main>
        </>
      );
    },
  });
  const index = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null });
  const any = createRoute({ getParentRoute: () => rootRoute, path: '$', component: () => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([index, any]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

const nav = () => screen.getByRole('navigation', { name: T.nav });
const navItem = (name: string) => within(nav()).getByRole(name === T.more || name === T.menu ? 'button' : 'link', { name });
// The points of the bar a wide screen shows: everything but „Меню“.
const widePoints = () =>
  [...nav().querySelectorAll<HTMLElement>('a, button')].filter((el) => !el.className.split(/\s+/).includes('md:hidden'));
const current = () => [...nav().querySelectorAll<HTMLElement>('[aria-current="page"]')].map((el) => el.textContent);
const location = (router: ReturnType<typeof renderNav>) => `${router.state.location.pathname}${router.state.location.hash ? `#${router.state.location.hash.replace(/^#/, '')}` : ''}`;

async function openPanel(trigger: string): Promise<HTMLElement> {
  await act(async () => {
    fireEvent.click(navItem(trigger));
  });
  return screen.findByRole('dialog', { name: trigger }, WAIT);
}

// The rows of a panel: [label, sentence], each a link named by its label and described by its sentence.
function rowsOf(panel: HTMLElement): string[][] {
  return within(panel)
    .getAllByRole('link')
    .map((link) => {
      const described = (link.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      const labelledBy = link.getAttribute('aria-labelledby');
      const name = labelledBy === null ? (link.textContent ?? '') : (document.getElementById(labelledBy)?.textContent ?? '');
      return described === '' ? [name] : [name, described];
    });
}

const enable = (...ids: string[]) => companyNavItems.map((item) => (ids.includes(item.id) ? { ...item, enabled: true } : item));

describe('К10, К11: the points of the bar', () => {
  test('К10: on /c/{companyId} the menu has „Табло“, „Задачи“ and „Още“, in this order; no „Документи“ and „Продажби“ while they are off', () => {
    renderNav(C);
    expect(widePoints().map((el) => el.textContent)).toEqual([T.dashboard, T.tasks, T.more]);
    expect(within(nav()).queryByText(T.documents)).toBeNull();
    expect(within(nav()).queryByText(T.sales)).toBeNull();
  });

  test('К10: the current point of /c/{companyId} is „Още“ (its row „Данни на фирмата“ is in the panel), a black pill with white text', () => {
    renderNav(C);
    expect(current()).toEqual([T.more]);
    expect(navItem(T.more).className).toMatch(/\bbg-inverse\b/);
    expect(navItem(T.more).className).toMatch(/\btext-inverse-foreground\b/);
    expect(navItem(T.tasks).className).not.toMatch(/\bbg-inverse\b/);
  });

  test('К10: on „Задачи“ the current point is „Задачи“', () => {
    renderNav(`${C}/tasks`);
    expect(current()).toEqual([T.tasks]);
    expect(navItem(T.tasks).getAttribute('href')).toBe(`${C}/tasks`);
  });

  test('К11: „Документи“ with `enabled: true` stands between „Задачи“ and „Още“ and is current on every address under /c/{companyId}/documents', () => {
    renderNav(`${C}/documents/0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9999`, enable('documents'));
    expect(widePoints().map((el) => el.textContent)).toEqual([T.dashboard, T.tasks, T.documents, T.more]);
    expect(navItem(T.documents).getAttribute('href')).toBe(`${C}/documents`);
    expect(current()).toEqual([T.documents]);
  });

  test('К11: „Контрагенти“ with `enabled: true` is a row of „Още“ that leads to /c/{companyId}/counterparties; under it „Още“ is current and the row is marked', async () => {
    const items = enable('counterparties');
    renderNav(`${C}/counterparties/0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9999`, items);
    expect(current()).toEqual([T.more]);
    const panel = await openPanel(T.more);
    const row = within(panel).getByRole('link', { name: T.counterparties });
    expect(row.getAttribute('href')).toBe(`${C}/counterparties`);
    expect(row.getAttribute('aria-current')).toBe('page');
    expect(within(panel).getAllByRole('link').filter((el) => el.getAttribute('aria-current') === 'page')).toHaveLength(1);
  });
});

describe('К14, К15: the panel „Още“', () => {
  test('К14: „Още“ opens a panel titled „Още“ with the rows and their sentences; „Контрагенти“ and „Продукти и услуги“ are not there', async () => {
    renderNav(`${C}/tasks`);
    expect(navItem(T.more).getAttribute('aria-expanded')).toBe('false');
    const panel = await openPanel(T.more);
    expect(navItem(T.more).getAttribute('aria-expanded')).toBe('true');
    expect(rowsOf(panel)).toEqual(MORE_ROWS.map((row) => [...row]));
    expect(within(panel).queryByText(T.counterparties)).toBeNull();
    expect(within(panel).queryByText(T.products)).toBeNull();
  });

  test('К14: the panel slides in from the right (shared/ui Sheet)', async () => {
    renderNav(C);
    const panel = await openPanel(T.more);
    expect(panel.getAttribute('data-slot')).toBe('sheet-content');
    expect(panel.getAttribute('data-side')).toBe('right');
  });

  test.each([
    ['Срокове', `${C}/deadlines`],
    ['Данни на фирмата', C],
    ['Номерация', `${C}/numbering`],
    ['Периоди', `${C}/periods`],
    ['Сметкоплан', `${C}/chart-accounts`],
    ['Банкови сметки', `${C}#bank-accounts`],
  ])('К15: the row „%s“ opens %s and closes the panel', async (label, href) => {
    const router = renderNav(`${C}/tasks`);
    const panel = await openPanel(T.more);
    await act(async () => {
      fireEvent.click(within(panel).getByRole('link', { name: label }));
    });
    await waitFor(() => expect(location(router)).toBe(href), WAIT);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
  });

  test('К15: the current row is marked in the panel: on „Срокове“ the row „Срокове“, on the anchor the row „Банкови сметки“', async () => {
    renderNav(`${C}/deadlines`);
    let panel = await openPanel(T.more);
    expect(within(panel).getByRole('link', { name: 'Срокове' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    renderNav(`${C}#bank-accounts`);
    panel = await openPanel(T.more);
    expect(within(panel).getByRole('link', { name: 'Банкови сметки' }).getAttribute('aria-current')).toBe('page');
    expect(within(panel).getByRole('link', { name: 'Данни на фирмата' }).getAttribute('aria-current')).toBeNull();
  });
});

describe('К16: closing the panel', () => {
  test('К16: Esc closes the panel and the focus goes back to „Още“', async () => {
    renderNav(C);
    const panel = await openPanel(T.more);
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    await waitFor(() => expect(document.activeElement).toBe(navItem(T.more)), WAIT);
  });

  test('К16: a click outside the panel closes it and the focus goes back to „Още“', async () => {
    renderNav(C);
    await openPanel(T.more);
    const overlay = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
    if (overlay === null) throw new Error('no overlay outside the panel');
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    await waitFor(() => expect(document.activeElement).toBe(navItem(T.more)), WAIT);
  });

  test('К16: while the panel is open, Tab stays in it (from the last row to the first stop of the panel)', async () => {
    renderNav(C);
    const panel = await openPanel(T.more);
    await waitFor(() => expect(panel.contains(document.activeElement)).toBe(true), WAIT);
    const links = within(panel).getAllByRole('link');
    const last = links.at(-1);
    if (last === undefined) throw new Error('no rows');
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(last);
  });
});

describe('К17: two clicks at most', () => {
  test.each([C, `${C}/tasks`, `${C}/deadlines`, `${C}/numbering`, `${C}/periods`, `${C}/chart-accounts`])(
    'К17: from %s every section that is on is one click in the bar or two through „Още“',
    async (start) => {
      renderNav(start);
      const bar = companyNavItems.filter((item) => item.enabled && item.place === 'bar');
      for (const item of bar) expect(navItem(item.label)).toBeTruthy(); // one click
      const panel = await openPanel(T.more); // the first of two clicks
      const more = companyNavItems.filter((item) => item.enabled && item.place === 'more');
      for (const item of more) expect(within(panel).getByRole('link', { name: item.label })).toBeTruthy(); // the second
    },
  );
});

describe('К19: the panel „Меню“ of a phone', () => {
  test('К19: under 768 px the bar has only „Меню“: the other points are hidden there, „Меню“ is hidden on a wide screen', () => {
    renderNav(C);
    expect(navItem(T.menu).className.split(/\s+/)).toContain('md:hidden');
    for (const name of [T.dashboard, T.tasks, T.more]) expect(navItem(name).className.split(/\s+/)).toContain('max-md:hidden');
  });

  test('К19: „Меню“ opens the panel „Меню“: first „Табло“ and „Задачи“, then the rows of „Още“ with their sentences; no „Още“', async () => {
    renderNav(`${C}/tasks`);
    const panel = await openPanel(T.menu);
    expect(rowsOf(panel)).toEqual([[T.dashboard], [T.tasks], ...MORE_ROWS.map((row) => [...row])]);
    expect(within(panel).queryByText(T.more)).toBeNull();
    expect(within(panel).getByRole('link', { name: T.tasks }).getAttribute('aria-current')).toBe('page');
  });

  test('К19: a row opens its section and closes the panel', async () => {
    const router = renderNav(`${C}/tasks`);
    const panel = await openPanel(T.menu);
    await act(async () => {
      fireEvent.click(within(panel).getByRole('link', { name: 'Периоди' }));
    });
    await waitFor(() => expect(location(router)).toBe(`${C}/periods`), WAIT);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
  });

  test('К19: a point that is turned on („Документи“) is in the panel too, after „Задачи“', async () => {
    renderNav(`${C}/tasks`, enable('documents'));
    const panel = await openPanel(T.menu);
    expect(rowsOf(panel).slice(0, 3).map(([name]) => name)).toEqual([T.dashboard, T.tasks, T.documents]);
  });

  test('К19: a row with the place `phone` is only in this panel, under the points of the bar; on a wide screen neither in the bar nor in „Още“', async () => {
    const upload: CompanyNavItem = {
      id: 'upload',
      label: 'Качи документи',
      hint: 'Снимай или избери файлове',
      to: '/c/$companyId/upload',
      place: 'phone',
      enabled: true,
      phone: true,
    };
    renderNav(`${C}/tasks`, [...companyNavItems, upload]);
    expect(widePoints().map((el) => el.textContent)).not.toContain('Качи документи');
    let panel = await openPanel(T.more);
    expect(within(panel).queryByText('Качи документи')).toBeNull();
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    panel = await openPanel(T.menu);
    expect(rowsOf(panel).slice(0, 3)).toEqual([[T.dashboard], [T.tasks], ['Качи документи', 'Снимай или избери файлове']]);
  });
});
