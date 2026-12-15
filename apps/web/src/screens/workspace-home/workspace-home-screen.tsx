import { Navigate } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { useWorkspaces } from '../../fragments/sidebar/use-workspaces';
import { useCompanies } from '../../services/companies';
import { CompanyTable } from './company-table';
import { FirstCompany } from './first-company';
import { t } from '../../i18n/t';

// The start screen of a workspace (/w/$workspaceId): the table of the companies the user sees in it. An empty one
// leads a user who manages it to its first company; anybody else sees that he has no companies there yet. A workspace
// the user is not in (an old link) goes to the one the login opens.
export function WorkspaceHomeScreen({ workspaceId }: { readonly workspaceId: string }) {
  const { me, workspaces } = useWorkspaces();
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const list = useCompanies(workspace?.id, '');

  if (me.isError) return <PageState kind="error" title={t('workspaceScreen.loadError')} onRetry={() => void me.refetch()} />;
  if (me.data === undefined) return <PageState kind="loading" />;
  if (workspace === undefined) return <Navigate to="/" replace />;
  if (list.isError && list.data === undefined) {
    return <PageState kind="error" title={t('company.list.loadError')} onRetry={() => void list.refetch()} />;
  }
  if (list.data === undefined) return <PageState kind="loading" />;

  const companies = list.data;
  if (companies.length === 0) {
    if (workspace.manages) return <FirstCompany workspaceId={workspace.id} />;
    return (
      <section className="flex max-w-narrow flex-col gap-6">
        <PageHeader title={workspace.name} />
        <Card variant="dashed">
          <CardContent className="py-10 text-center text-muted-foreground">{t('workspaceHome.noAccess')}</CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={workspace.name}
        description={
          workspace.manages
            ? t('workspaceHome.allLine', { n: companies.length })
            : t('workspaceHome.someLine', { n: companies.length })
        }
      />
      <CompanyTable companies={companies} />
    </section>
  );
}
