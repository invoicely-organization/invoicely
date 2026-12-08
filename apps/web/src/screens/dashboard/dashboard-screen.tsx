import { useCallback } from 'react';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { DashboardFilter, DashboardState } from '../../services/companies';
import { useDashboardPages } from '../../services/companies';
import { useCurrentWorkspace } from '../../services/workspaces';
import { IncomingTransfers } from '../../fragments/company-transfer/incoming-transfers';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { SearchField } from '../../components/search-field';
import { CompanyTable } from '../../fragments/dashboard/company-table';
import { DashboardTiles, isPressed } from '../../fragments/dashboard/dashboard-tiles';
import { TodayCard } from '../../fragments/dashboard/today-card';
import { UpcomingCard } from '../../fragments/dashboard/upcoming-card';
import { t } from '../../i18n/t';

const NO_COUNTS = { red: 0, yellow: 0, green: 0, total: 0 };

// The filters of the list, kept in the address by the route of "/" (ADR-001 §2): the state of a tile or of
// "Виж всички (N)", and the search.
export interface DashboardSearch {
  readonly state?: DashboardFilter;
  readonly q?: string;
}

interface DashboardScreenProps {
  readonly search: DashboardSearch;
  readonly onSearchChange: (next: DashboardSearch) => void;
}

// "/": „Табло“, the dashboard of all the firms of the workspace (INV-88; ADR-001 §8; A1-tablo.png), top to bottom: the
// title „Табло“ with „Всички фирми“ and, on the right, the search and „Добави фирма“ (the one orange button; a link to
// the adding of a firm, which INV-210 К11 makes work on a phone too: the dashboard itself changes nothing, ADR-001 §17
// "таблото само за четене"); the requests to move a firm into the workspace (INV-87); the
// three tiles; „Днес“; „Следващите 7 дни“; the list. Everything comes counted and ordered from one request,
// GET /workspaces/{id}/dashboard (the browser does not count, ADR-001 §8), page after page for the list; it follows the
// server every 60 s and when the tab is shown again (К14). The search and the filter are of the list only, and are kept
// in the address (the route of "/").
export function DashboardScreen({ search, onSearchChange }: DashboardScreenProps) {
  const { me, workspaceId, noWorkspace } = useCurrentWorkspace();
  const q = search.q ?? '';
  const filter = search.state;
  const dashboard = useDashboardPages(workspaceId, { q, state: filter });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = dashboard;

  const nextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  function retry(): void {
    void me.refetch();
    void dashboard.refetch();
  }

  function setFilter(state: DashboardFilter | undefined): void {
    onSearchChange({ ...(state === undefined ? {} : { state }), ...(q === '' ? {} : { q }) });
  }

  function setQ(text: string): void {
    const trimmed = text.trim();
    onSearchChange({ ...(filter === undefined ? {} : { state: filter }), ...(trimmed === '' ? {} : { q: trimmed }) });
  }

  // К21: a pressed tile a second time removes its filter.
  function filterBy(next: DashboardState): void {
    setFilter(isPressed(filter, next) ? undefined : next);
  }

  // A user without a workspace yet has no firms.
  const first = dashboard.data?.pages[0];
  const companies = noWorkspace ? [] : dashboard.data?.pages.flatMap((p) => p.companies.items);
  const counts = first?.counts ?? NO_COUNTS;

  let body;
  if (me.isError || dashboard.isError) {
    body = <PageState kind="error" title={t('company.list.loadError')} onRetry={retry} />;
  } else if (companies === undefined) {
    body = <PageState kind="loading" />;
  } else {
    const list =
      companies.length === 0 ? (
        <PageState kind="empty" title={q === '' && filter === undefined ? t('company.list.empty') : t('company.list.noMatch')} />
      ) : (
        <CompanyTable companies={companies} onNearEnd={nextPage} />
      );
    body = (
      <>
        <DashboardTiles counts={counts} filter={filter} onFilter={filterBy} />
        <TodayCard companies={first?.today ?? []} total={counts.red + counts.yellow} onSeeAll={() => setFilter('red_yellow')} />
        <UpcomingCard week={first?.week ?? []} later={first?.later ?? []} />
        {list}
      </>
    );
  }

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.subtitle')}
        actions={
          <>
            <SearchField label={t('dashboard.search')} clearLabel={t('dashboard.clearSearch')} defaultValue={q} onSearch={setQ} />
            <Button asChild>
              <Link to="/companies/new">
                <Plus aria-hidden="true" />
                {t('dashboard.addCompany')}
              </Link>
            </Button>
          </>
        }
      />
      {/* INV-87: the requests to move a firm into this workspace, above the tiles. */}
      <IncomingTransfers workspaceId={workspaceId} />
      {body}
    </section>
  );
}
