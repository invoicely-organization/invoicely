import { Link } from '@tanstack/react-router';
import { currentWorkspace, useMe, useWorkspace } from '../../services/workspaces';
import { WorkspaceRenameForm } from '../../fragments/workspace/workspace-rename-form';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// The screen "Кантора" (INV-80): the name of the workspace of the user, and the way to its team (INV-85: "Кантора" →
// "Екип"). The workspace is the one of GET /me (ADR-001 §3); loading and error are the states of ADR-001 §13. INV-217 К4:
// the start of the screen is PageHeader: „Табло“, the title „Кантора“ and under it the name of the workspace; „Запиши“
// of the name is the one orange button, „Екип“ is white with an outline.
export function WorkspaceScreen() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const workspace = useWorkspace(workspaceId);

  function retry(): void {
    void me.refetch();
    if (workspaceId !== undefined) void workspace.refetch();
  }

  let body;
  if (me.isError || workspace.isError || (me.data !== undefined && workspaceId === undefined)) {
    body = <PageState kind="error" title={t('workspaceScreen.loadError')} onRetry={retry} />;
  } else if (workspace.data === undefined) {
    body = <PageState kind="loading" />;
  } else {
    // The form stands in a card, as everything on the grey canvas does.
    body = (
      <>
        <Card>
          <CardContent>
            <WorkspaceRenameForm key={workspace.data.id} workspace={workspace.data} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-muted-foreground">{t('workspaceScreen.teamHint')}</p>
            <Button asChild variant="outline">
              <Link to="/workspace/team">{t('workspaceScreen.team')}</Link>
            </Button>
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        back={<Link to="/">{t('workspaceScreen.back')}</Link>}
        title={t('workspaceScreen.title')}
        description={workspace.data?.name}
      />
      {body}
    </section>
  );
}
