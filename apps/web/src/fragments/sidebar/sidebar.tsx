import { useState, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { ChevronDown, Plus, Settings, Users } from 'lucide-react';
import { FirmDot } from '../../components/firm-dot';
import { Logo } from '../../components/logo';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { SectionLabel } from '../../components/section-label';
import { Skeleton } from '../../components/skeleton';
import { cn } from '../../components/utils';
import { LogoutButton } from '../auth/logout-button';
import { useCompanies } from '../../services/companies';
import { COMPANY_SECTION_GROUPS, groupOfPath, showsSections } from './company-sections';
import { showsCompanySearch, sidebarCompanies } from './sidebar-companies';
import { useMe, type WorkspaceEntry } from '../../services/workspaces';
import { AvatarInitial } from '../../components/avatar';
import { WorkspaceSwitch } from './workspace-switch';
import { t } from '../../i18n/t';

// A row of the sidebar: grey under the pointer, the current one grey and bold.
const ROW = 'flex min-w-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring';
const CURRENT = 'bg-secondary font-semibold';

interface CompanyListProps {
  readonly workspace: WorkspaceEntry;
  readonly companyId: string | undefined;
}

// „Фирми“ with „+“ (only for a user who manages the workspace), the search over them when they are more than 6, and
// the companies by the Bulgarian alphabet. The open company unfolds the groups of its sections under its name.
function CompanyList({ workspace, companyId }: CompanyListProps) {
  const list = useCompanies(workspace.id, '');
  const [q, setQ] = useState('');
  const all = list.data ?? [];
  const shown = sidebarCompanies(all, q);

  let body: ReactNode;
  if (list.isError && list.data === undefined) {
    body = <PageState kind="error" title={t('company.list.loadError')} onRetry={() => void list.refetch()} />;
  } else if (list.data === undefined) {
    body = <Skeleton className="mx-2.5 h-8 rounded-md" />;
  } else if (shown.length === 0) {
    body = <p className="px-2.5 text-sm text-muted-foreground">{all.length === 0 ? t('sidebar.noCompanies') : t('sidebar.noMatch')}</p>;
  } else {
    body = (
      <ul className="flex flex-col gap-0.5">
        {shown.map((company) => {
          const open = company.id === companyId;
          return (
            <li key={company.id} className="flex flex-col gap-0.5">
              <Link to="/c/$companyId/sales" params={{ companyId: company.id }} className={cn(ROW, open && CURRENT)}>
                <FirmDot name={company.name} />
                <span className="truncate">{company.name}</span>
              </Link>
              {open && <CompanySections companyId={company.id} companyName={company.name} />}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <SectionLabel>{t('sidebar.companies')}</SectionLabel>
        {workspace.manages && (
          <Link
            to="/w/$workspaceId/companies/new"
            params={{ workspaceId: workspace.id }}
            aria-label={t('sidebar.addCompany')}
            title={t('sidebar.addCompany')}
            className="rounded-md p-1 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus aria-hidden="true" className="size-4" />
          </Link>
        )}
      </div>
      {showsCompanySearch(all.length) && (
        <SearchField label={t('sidebar.search')} clearLabel={t('sidebar.clearSearch')} onSearch={setQ} className="bg-secondary md:w-full" />
      )}
      <div className="min-h-0 overflow-y-auto">{body}</div>
    </div>
  );
}

// The sections of the open company (company-sections.ts) in their groups, under its name. The group of the open
// section is always unfolded; another one folds and unfolds with a click on its name. The section of the address is
// marked.
function CompanySections({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const currentGroup = useLocation({ select: (location) => groupOfPath(location.pathname) });
  const [unfolded, setUnfolded] = useState<readonly string[]>([]);
  return (
    <ul aria-label={t('companySections.label', { name: companyName })} className="ml-4 flex flex-col gap-0.5 border-l pl-2">
      {COMPANY_SECTION_GROUPS.map((group) => {
        const open = showsSections(group.id, currentGroup, unfolded);
        return (
          <li key={group.id} className="flex flex-col gap-0.5">
            <button
              type="button"
              aria-expanded={open}
              // The group of the open section stays unfolded: its click only forgets an earlier one.
              onClick={() => setUnfolded(open ? unfolded.filter((id) => id !== group.id) : [...unfolded, group.id])}
              className={cn(ROW, 'justify-between py-1.5 font-semibold')}
            >
              <span className="truncate">{t(group.label)}</span>
              <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
            </button>
            {open && (
              <ul aria-label={t(group.label)} className="ml-2 flex flex-col gap-0.5">
                {group.sections.map((section) => (
                  <li key={section.id} className="flex flex-col">
                    <Link
                      to={section.to}
                      params={{ companyId }}
                      activeOptions={{ exact: section.exact }}
                      className={cn(ROW, 'py-1.5 text-muted-foreground')}
                      activeProps={{ className: 'bg-primary-soft font-semibold text-primary-text' }}
                    >
                      <span className="truncate">{t(section.label)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// The name and the email of the user, with „Изход“ next to them.
function UserRow() {
  const me = useMe();
  const name = me.data?.fullName.trim() ?? '';
  return (
    <div className="mt-2 flex items-center gap-2.5 pl-2.5">
      <AvatarInitial name={name} className="size-8" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{me.data?.email}</span>
      </span>
      <LogoutButton />
    </div>
  );
}

interface SidebarProps {
  /** The workspace of the frame; none while GET /me loads. */
  readonly workspace: WorkspaceEntry | undefined;
  readonly workspaces: readonly WorkspaceEntry[];
  /** The open company (the one of the address), if any. */
  readonly companyId: string | undefined;
}

// The sidebar of the frame A (the prototype's ShellA), the same on a desktop and in the panel of a phone: the logo, the
// switcher of the workspaces, the companies of the chosen workspace with the sections of the open one, and at the
// bottom „Хора и достъп“ and „Пространството“ (for a user who manages the workspace) and the user with „Изход“.
export function Sidebar({ workspace, workspaces, companyId }: SidebarProps) {
  return (
    <nav aria-label={t('sidebar.label')} className="flex min-h-0 flex-1 flex-col gap-4">
      <Logo compact className="w-fit bg-canvas">
        {t('sidebar.product')}
      </Logo>
      <WorkspaceSwitch workspace={workspace} workspaces={workspaces} />
      {workspace === undefined ? <div className="flex-1" /> : <CompanyList workspace={workspace} companyId={companyId} />}
      <div className="flex flex-col gap-0.5 border-t pt-3">
        {workspace?.manages === true && (
          <>
            <Link to="/w/$workspaceId/people" params={{ workspaceId: workspace.id }} className={ROW} activeProps={{ className: CURRENT }}>
              <Users aria-hidden="true" className="size-4 shrink-0" />
              {t('sidebar.people')}
            </Link>
            <Link to="/w/$workspaceId/settings" params={{ workspaceId: workspace.id }} className={ROW} activeProps={{ className: CURRENT }}>
              <Settings aria-hidden="true" className="size-4 shrink-0" />
              {t('sidebar.workspace')}
            </Link>
          </>
        )}
        <UserRow />
      </div>
    </nav>
  );
}
