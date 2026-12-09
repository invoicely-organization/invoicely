// @vitest-environment jsdom
// INV-161 К9: StartNumberNotice shows "Преди първия документ задай началния номер" with a link to /c/{companyId}/numbering
// for a sequence without a start number, and nothing for a sequence with one.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/fragments/sequences/start-number-notice.tsx exports `StartNumberNotice` with the props `companyId: string` and
//   `sequence`: a sequence of GET /sequences (the generated `ListSequences200ItemsItem`, INV-160);
// - the link is a router link (or an <a>) whose href is /c/{companyId}/numbering; it renders inside a TanStack router.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'vitest';
import type { ListSequences200ItemsItem } from '../../services/generated/model';
import { StartNumberNotice } from './start-number-notice';

afterEach(cleanup);

// A made-up company (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e62';

const NOTICE = 'Преди първия документ задай началния номер'; // К9; "Какво правим"
const NUMBERING_HREF = `/c/${COMPANY_ID}/numbering`; // К9: връзка към /c/{companyId}/numbering

// К9: "поредица без начален номер" (INV-160: a company with nothing set).
const NOT_SET: ListSequences200ItemsItem = {
  kind: 'invoice',
  startNumberSetAt: null,
  lastNumber: null,
  lastIssueDate: null,
  nextNumber: null,
  suggestedStartNumber: '0000000001',
  version: 1,
};

// К9: "поредица със зададен номер" (the table of the states: зададен на 01.12.2026, следващ 0000000150).
const SET: ListSequences200ItemsItem = {
  kind: 'invoice',
  startNumberSetAt: '2026-12-01T08:05:00Z',
  lastNumber: null,
  lastIssueDate: null,
  nextNumber: '0000000150',
  suggestedStartNumber: null,
  version: 2,
};

// The notice inside a router (its link needs one), on the page of a form of the company; the numbering route is there
// too, so the link has a target.
async function renderNotice(sequence: ListSequences200ItemsItem): Promise<HTMLElement> {
  const rootRoute = createRootRoute();
  const formRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/c/$companyId/invoices/new',
    component: () => (
      <div data-testid="form-page">
        <StartNumberNotice companyId={COMPANY_ID} sequence={sequence} />
      </div>
    ),
  });
  const numberingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/c/$companyId/numbering',
    component: () => <div data-testid="numbering-page" />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([formRoute, numberingRoute]),
    history: createMemoryHistory({ initialEntries: [`/c/${COMPANY_ID}/invoices/new`] }),
  });
  render(<RouterProvider router={router} />);
  return waitFor(() => screen.getByTestId('form-page'), { timeout: 5_000 });
}

describe('К9: StartNumberNotice', () => {
  test('К9: for a sequence without a start number, "Преди първия документ задай началния номер" with a link to /c/{companyId}/numbering', async () => {
    const page = await renderNotice(NOT_SET);
    expect((page.textContent ?? '').replace(/\s+/g, ' ')).toContain(NOTICE); // К9
    const hrefs = Array.from(page.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(NUMBERING_HREF); // К9
  });

  test('К9: for a sequence with the start number set, nothing', async () => {
    const page = await renderNotice(SET);
    expect((page.textContent ?? '').trim()).toBe(''); // К9: не показва нищо
    expect(page.querySelectorAll('a')).toHaveLength(0);
    expect(page.querySelector('[role="alert"], [role="status"]')).toBeNull();
  });
});
