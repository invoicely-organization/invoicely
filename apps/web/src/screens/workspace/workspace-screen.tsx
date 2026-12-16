import { useWorkspace } from '../../services/workspaces';
import { WorkspaceRenameForm } from '../../fragments/workspace/workspace-rename-form';
import { PageState } from '../../components/page-state';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// „Пространството“ (/w/$workspaceId/settings, at the bottom of the sidebar): the name of the workspace, which everybody
// in it sees. Loading and error are the usual states of a screen; „Запиши“ is the one orange button.
export function WorkspaceScreen({ workspaceId }: { readonly workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);

  let body;
  if (workspace.isError) {
    body = <PageState kind="error" title={t('workspaceScreen.loadError')} onRetry={() => void workspace.refetch()} />;
  } else if (workspace.data === undefined) {
    body = <PageState kind="loading" />;
  } else {
    // The form stands in a card, as everything on the grey canvas does.
    body = (
      <Card>
        <CardContent>
          <WorkspaceRenameForm key={workspace.data.id} workspace={workspace.data} />
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="flex max-w-narrow flex-col gap-6">
      <PageHeader title={t('workspaceScreen.title')} description={t('workspaceScreen.lead')} />
      {body}
    </section>
  );
}
