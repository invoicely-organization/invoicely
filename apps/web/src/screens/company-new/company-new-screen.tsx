import { Link } from '@tanstack/react-router';
import { currentWorkspace, useMe } from '../../services/workspaces';
import { CompanyCreateForm } from '../../fragments/company-create/company-create-form';
import { PageState } from '../../components/page-state';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// "/companies/new": the page "Добави фирма" in the workspace of the user (workspaceId from GET /me). A
// page, not a dialog: the link back "Фирми", the title, a muted line (PageHeader) and
// the two steps in one white card of the width of a form.
export function CompanyNewScreen() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;

  let body;
  if (me.isError || (me.data !== undefined && workspaceId === undefined)) {
    body = <PageState kind="error" title={t('companyNew.loadError')} onRetry={() => void me.refetch()} />;
  } else if (workspaceId === undefined) {
    body = <PageState kind="loading" />;
  } else {
    body = (
      <Card>
        <CardContent>
          <CompanyCreateForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="flex max-w-narrow flex-col gap-6">
      <PageHeader
        back={<Link to="/">{t('companyNew.back')}</Link>}
        title={t('companyNew.title')}
        description={t('companyNew.lead')}
      />
      {body}
    </section>
  );
}
