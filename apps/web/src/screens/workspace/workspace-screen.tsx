import { Link } from '@tanstack/react-router';
import { currentWorkspace, useMe, useWorkspace } from '../../entities/workspace';
import { WorkspaceRenameForm } from '../../features/workspace-rename';
import { PageState } from '../../shared/components';
import { TeamPanel } from './team-panel';
import { workspaceScreenTexts } from './texts';

export type WorkspaceSection = 'details' | 'team';

interface WorkspaceScreenProps {
  // "/workspace": the name (INV-80); "/workspace/team": "Екип" (INV-85). In the address, so a reload keeps it.
  readonly section?: WorkspaceSection;
}

const linkClass = 'border-b-2 px-1 pb-2 text-sm font-medium';
const activeClass = 'border-primary text-foreground';
const inactiveClass = 'border-transparent text-muted-foreground hover:text-foreground';

// The screen "Кантора": the name of the workspace of the user (INV-80) and its team (INV-85). The workspace is the one
// of GET /me (ADR-001 §3); loading and error are the states of ADR-001 §13.
export function WorkspaceScreen({ section = 'details' }: WorkspaceScreenProps) {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const workspace = useWorkspace(workspaceId);

  function retry(): void {
    void me.refetch();
    if (workspaceId !== undefined) void workspace.refetch();
  }

  let body;
  if (me.isError || workspace.isError || (me.data !== undefined && workspaceId === undefined)) {
    body = <PageState kind="error" title={workspaceScreenTexts.loadError} onRetry={retry} />;
  } else if (workspace.data === undefined) {
    body = <PageState kind="loading" />;
  } else if (section === 'team') {
    body = <TeamPanel key={workspace.data.id} workspaceId={workspace.data.id} />;
  } else {
    body = <WorkspaceRenameForm key={workspace.data.id} workspace={workspace.data} />;
  }

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{workspaceScreenTexts.title}</h1>
      <nav aria-label={workspaceScreenTexts.sections} className="flex gap-4 border-b">
        <Link
          to="/workspace"
          aria-current={section === 'details' ? 'page' : undefined}
          className={`${linkClass} ${section === 'details' ? activeClass : inactiveClass}`}
        >
          {workspaceScreenTexts.details}
        </Link>
        <Link
          to="/workspace/team"
          aria-current={section === 'team' ? 'page' : undefined}
          className={`${linkClass} ${section === 'team' ? activeClass : inactiveClass}`}
        >
          {workspaceScreenTexts.team}
        </Link>
      </nav>
      {body}
    </section>
  );
}
