import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { companyTexts, useDashboard } from '../../entities/company';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { IncomingTransfers } from '../../features/company-transfer';
import { PageState } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { dashboardTexts } from './texts';

// "/": the companies of the workspace with name and ЕИК (INV-82 К14), from GET /workspaces/{id}/dashboard?q= (ADR-001
// §8; the state of each company comes with INV-88). The search by a part of the name or the ЕИК is done by the api.
export function DashboardScreen() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const [q, setQ] = useState('');
  const dashboard = useDashboard(workspaceId, q.trim());

  function retry(): void {
    void me.refetch();
    void dashboard.refetch();
  }

  // A user without a workspace yet (GET /me without `workspaces`) has no companies.
  const noWorkspace = me.data !== undefined && workspaceId === undefined;
  const items = noWorkspace ? [] : dashboard.data?.companies.items;
  let body;
  if (me.isError || dashboard.isError) {
    body = <PageState kind="error" title={companyTexts.list.loadError} onRetry={retry} />;
  } else if (items === undefined) {
    body = <PageState kind="loading" />;
  } else if (items.length === 0) {
    body = <PageState kind="empty" title={q.trim() === '' ? companyTexts.list.empty : companyTexts.list.noMatch} />;
  } else {
    body = (
      <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
        {items.map((c) => (
          <li key={c.companyId}>
            <Link
              to="/c/$companyId"
              params={{ companyId: c.companyId }}
              className="flex items-center justify-between gap-4 px-card py-4 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:inset-shadow-line-strong"
            >
              <span className="font-semibold">{c.companyName}</span>
              <span className="font-mono text-sm tabular-nums text-muted-foreground">{c.eik}</span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-display font-bold tracking-tight">{dashboardTexts.title}</h1>
        <Button asChild>
          <Link to="/companies/new">{dashboardTexts.addCompany}</Link>
        </Button>
      </div>
      {/* INV-87: the requests to move a company into this workspace, above the list. */}
      <IncomingTransfers workspaceId={workspaceId} />
      <Input
        type="search"
        aria-label={dashboardTexts.search}
        placeholder={dashboardTexts.search}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {body}
    </section>
  );
}
