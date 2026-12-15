import { useNavigate } from '@tanstack/react-router';
import { Check, ChevronsUpDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu';
import { Skeleton } from '../../components/skeleton';
import { cn } from '../../components/utils';
import type { WorkspaceEntry } from './use-workspaces';
import { t } from '../../i18n/t';

// The name of a workspace over its line: „Твоето пространство · 3 фирми“ or „Поканен си · 1 фирма“ (the count once
// its list has come).
function WorkspaceText({ entry, className }: { readonly entry: WorkspaceEntry; readonly className?: string }) {
  const kind = entry.own ? t('sidebar.own') : t('sidebar.invited');
  const line = entry.companies === undefined ? kind : t('sidebar.workspaceLine', { kind, count: t('sidebar.companyCount', { n: entry.companies }) });
  return (
    <span className={cn('flex min-w-0 flex-col', className)}>
      <span className="truncate font-semibold">{entry.name}</span>
      <span className="truncate text-xs text-muted-foreground">{line}</span>
    </span>
  );
}

interface WorkspaceSwitchProps {
  /** The workspace of the frame; none while GET /me loads. */
  readonly workspace: WorkspaceEntry | undefined;
  readonly workspaces: readonly WorkspaceEntry[];
}

// The switcher at the top of the sidebar: the workspace the user works in, and a menu of all his workspaces (his own
// and those he is invited to). A choice opens the start screen of that workspace.
export function WorkspaceSwitch({ workspace, workspaces }: WorkspaceSwitchProps) {
  const navigate = useNavigate();
  if (workspace === undefined) return <Skeleton className="h-14 w-full rounded-xl" />;
  // modal={false}: an open modal menu hides the page with aria-hidden while its trigger stays focusable there.
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-xl bg-secondary px-3 py-2.5 text-left outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-inverse font-display font-bold text-inverse-foreground"
          >
            {workspace.name.charAt(0)}
          </span>
          <WorkspaceText entry={workspace} className="flex-1" />
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 max-w-sheet">
        <DropdownMenuLabel>{t('sidebar.workspaces')}</DropdownMenuLabel>
        {workspaces.map((entry) => (
          <DropdownMenuItem key={entry.id} onSelect={() => void navigate({ to: '/w/$workspaceId', params: { workspaceId: entry.id } })}>
            <WorkspaceText entry={entry} className="flex-1" />
            {entry.id === workspace.id && <Check aria-hidden="true" className="size-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
