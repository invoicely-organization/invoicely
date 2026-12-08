import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { companyStateLabel } from '../company/company-state';
import type { DashboardCompany } from '../../services/companies';
import { useCompanyId } from '../../helpers/use-company-id';
import { useDashboard } from '../../services/companies';
import { useCurrentWorkspace } from '../../services/workspaces';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { FirmDot } from '../../components/firm-dot';
import { FirmPill } from '../../components/firm-pill';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/popover';
import { SearchField } from '../../components/search-field';
import { SectionLabel } from '../../components/section-label';
import { Skeleton } from '../../components/skeleton';
import { recentCompanyIds, rememberCompany } from './recent-companies';
import { switchPath } from './switch-path';
import { t } from '../../i18n/t';

// A row of the menu (the prototype's `.fp-row`, A1-tablo--menyu-za-firma.png): the ghost button of components as a row of
// the panel, the name over a muted line, grey under the pointer and on the current firm (К16), the ring of the
// buttons on the focus (К8).
const ROW = 'h-auto w-full min-w-0 justify-start gap-2.5 rounded-md px-2.5 py-2 text-left font-normal whitespace-normal aria-[current=true]:bg-muted';
// The stops of the arrows (К8): the search field, then the rows from the top.
const STOPS = 'input[type="search"], [data-switch-stop]';

function RowText({ name, line }: { readonly name: string; readonly line: string }) {
  return (
    <span className="grid min-w-0">
      <span className="truncate font-semibold">{name}</span>
      <span className="truncate text-xs text-muted-foreground">{line}</span>
    </span>
  );
}

interface FirmGroupProps {
  readonly label: string;
  readonly firms: readonly DashboardCompany[];
  readonly currentId: string | undefined;
  readonly onChoose: (firm: DashboardCompany) => void;
}

// К16: a group of firms under its label, each with its square (the same as in the pill), its name and its ЕИК (К13)
// with the state of the firm in the words of the dashboard (INV-88 К27): „ЕИК 175074752 · спешно“.
function FirmGroup({ label, firms, currentId, onChoose }: FirmGroupProps) {
  const labelId = useId();
  return (
    <>
      {/* К16: the small label over the group, in line with the names of the rows. */}
      <div className="px-2.5 pt-2 pb-0.5">
        <SectionLabel id={labelId}>{label}</SectionLabel>
      </div>
      <ul aria-labelledby={labelId} className="grid gap-0.5">
        {firms.map((firm) => (
          <li key={firm.companyId}>
            <Button
              type="button"
              variant="ghost"
              data-switch-stop
              aria-current={firm.companyId === currentId ? 'true' : undefined}
              className={ROW}
              onClick={() => onChoose(firm)}
            >
              <FirmDot name={firm.companyName} />
              <RowText name={firm.companyName} line={t('companySwitch.eikAndState', { eik: firm.eik, state: companyStateLabel(firm.state) })} />
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

// К8: the arrows move the focus between the search field and the rows; Tab and Enter work as everywhere.
function moveFocus(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(STOPS)];
  const at = stops.findIndex((el) => el === document.activeElement);
  const next = stops[event.key === 'ArrowDown' ? Math.min(at + 1, stops.length - 1) : Math.max(at - 1, 0)];
  if (next === undefined) return;
  event.preventDefault();
  next.focus();
}

// INV-90: the switcher of the firm in the top bar (ADR-001 §3 „Смяна на фирма“). The pill shows the firm of the address
// with its square, or „Всички фирми“ outside a firm (К1, К15); it opens a floating panel, not a modal (К16), with the
// search by name or ЕИК through the dashboard of the workspace (К2), „Всички фирми“ (К4), the last opened firms (К5) and
// the others. A choice closes the panel and opens the same section of the new firm (К3, К17); the screens of a firm are
// created anew for it (`key={companyId}` on their routes), and a form with changes asks first (components
// UnsavedChangesGuard, К6). The names, ЕИК and the last opened come from the same answer of the dashboard, so a firm the
// user does not see is never in the menu (К9).
export function CompanySwitch() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const companyId = useCompanyId();
  const { me, workspaceId, noWorkspace } = useCurrentWorkspace();
  const userId = me.data?.id;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  // Every firm is read when the menu opens, or on a page of a firm (its name is on the pill, also past the hundredth).
  // On „Табло“ with the menu closed nothing is read, so the list there takes its pages only near its end (INV-88 К13).
  const all = useDashboard(workspaceId, '', { enabled: open || companyId !== undefined });
  const found = useDashboard(workspaceId, q.trim(), { enabled: open });

  // A user without a workspace yet has no firms.
  const firms = noWorkspace ? [] : all.data?.companies.items;
  const current = firms?.find((firm) => firm.companyId === companyId);
  const currentId = current?.companyId;

  // К5: a firm of the user, once open, goes first among the last opened.
  useEffect(() => {
    if (userId !== undefined && currentId !== undefined) rememberCompany(userId, currentId);
  }, [userId, currentId]);

  function change(next: boolean): void {
    if (!next) setQ('');
    setOpen(next);
  }

  function choose(path: string): void {
    change(false);
    void navigate({ href: path });
  }

  const searching = q.trim() !== '';
  const query = searching ? found : all;
  const listed = searching ? (noWorkspace ? [] : found.data?.companies.items) : firms;
  // Read from the browser while the menu is open, so they are the ones of this moment.
  const recentIds = open && !searching && userId !== undefined ? recentCompanyIds(userId) : [];
  const recent = firms === undefined ? [] : recentIds.flatMap((id) => firms.filter((firm) => firm.companyId === id));
  const others = listed?.filter((firm) => !recent.includes(firm));
  const pick = (firm: DashboardCompany) => choose(switchPath(pathname, firm.companyId));

  let body: ReactNode;
  if (me.isError || query.isError) {
    body = (
      <PageState
        kind="error"
        title={t('company.list.loadError')}
        onRetry={() => {
          void me.refetch();
          void query.refetch();
        }}
      />
    );
  } else if (listed === undefined || others === undefined) {
    body = <PageState kind="loading" />;
  } else if (listed.length === 0) {
    body = <PageState kind="empty" title={searching ? t('company.list.noMatch') : t('company.list.empty')} />;
  } else {
    body = (
      <>
        {recent.length > 0 && <FirmGroup label={t('companySwitch.recent')} firms={recent} currentId={currentId} onChoose={pick} />}
        {others.length > 0 && <FirmGroup label={t('companySwitch.firms')} firms={others} currentId={currentId} onChoose={pick} />}
      </>
    );
  }

  // К1: on the address of a firm the pill waits for the name rather than say „Всички фирми“ there; a firm the user does
  // not see (or a failed answer) leaves „Всички фирми“.
  if (companyId !== undefined && firms === undefined && !me.isError && !all.isError) {
    return <Skeleton className="h-10 w-40 rounded-full bg-card" />;
  }

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <FirmPill firmName={current?.companyName ?? null} noFirmText={t('companySwitch.allFirms')} expanded={open} />
      </PopoverTrigger>
      <PopoverContent
        label={t('companySwitch.menu')}
        align="start"
        className="grid gap-0.5"
        onKeyDown={moveFocus}
        onEscapeKeyDown={(event) => {
          // Radix closes the panel on Esc anywhere in it (INV-215); a search field with a text is emptied first (the
          // field itself does it), and the next Esc closes the panel.
          if (event.target instanceof HTMLInputElement && event.target.value !== '') event.preventDefault();
        }}
      >
        <SearchField label={t('companySwitch.search')} clearLabel={t('companySwitch.clearSearch')} onSearch={setQ} className="mb-1 bg-muted md:w-full" />
        <Button
          type="button"
          variant="ghost"
          data-switch-stop
          aria-current={pathname === '/' ? 'true' : undefined}
          className={ROW}
          onClick={() => choose('/')}
        >
          <RowText name={t('companySwitch.allFirms')} line={t('companySwitch.allFirmsHint')} />
        </Button>
        {body}
      </PopoverContent>
    </Popover>
  );
}
