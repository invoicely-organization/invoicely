import { useEffect, useState } from 'react';
import { Outlet, useLocation, useParams } from '@tanstack/react-router';
import { Menu } from 'lucide-react';
import { FirmDot } from '../../components/firm-dot';
import { Sheet, SheetContent, SheetTitle } from '../../components/sheet';
import { Sidebar } from '../../fragments/sidebar/sidebar';
import { useWorkspaces } from '../../fragments/sidebar/use-workspaces';
import { useCompany } from '../../services/companies';
import { useKeepApiAwake } from '../../services/keep-api-awake';
import { t } from '../../i18n/t';

// The frame A of every screen after the login (the prototype's ShellA): the sidebar on the left and the screen on the
// right. The workspace of the frame comes from the address: /w/$workspaceId/… names it, a company (/c/$companyId/…)
// brings its own; any other address shows the one the login opens. So a reload keeps the workspace and the company.
// On a phone (under md) the sidebar is a panel behind the button at the top, which shows the open company and the
// workspace; every navigation closes the panel.
export function AppShell() {
  // While the user is in the platform the api does not fall asleep.
  useKeepApiAwake();
  const params = useParams({ strict: false });
  const company = useCompany(params.companyId);
  const { workspaces, startId } = useWorkspaces();
  const workspaceId = params.workspaceId ?? (params.companyId === undefined ? startId : company.data?.workspaceId);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const openCompany = params.companyId === undefined ? undefined : company.data;

  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = useLocation({ select: (location) => location.pathname });
  useEffect(() => setMenuOpen(false), [pathname]);

  const sidebar = <Sidebar workspace={workspace} workspaces={workspaces} companyId={params.companyId} />;

  return (
    <div className="flex min-h-screen bg-canvas max-md:flex-col">
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col bg-card p-4 md:flex">{sidebar}</aside>
      <header className="sticky top-0 z-10 flex items-center bg-canvas px-4 py-3 md:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-expanded={menuOpen}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-card py-2 pr-4 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Menu aria-hidden="true" className="size-4 shrink-0" />
          <span className="sr-only">{t('shell.menu')}</span>
          {openCompany !== undefined && <FirmDot name={openCompany.name} />}
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-semibold">{openCompany?.name ?? workspace?.name}</span>
            {openCompany !== undefined && <span className="truncate text-xs text-muted-foreground">{workspace?.name}</span>}
          </span>
        </button>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        {/* A link closes the panel even when it leads to the address already open (the company of the screen). */}
        <SheetContent
          className="p-4"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest('a') !== null) setMenuOpen(false);
          }}
        >
          <SheetTitle className="sr-only">{t('shell.menu')}</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>
      <main className="min-w-0 flex-1 px-4 pt-4 pb-16 md:px-8 md:pt-8">
        <div className="mx-auto max-w-content">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
