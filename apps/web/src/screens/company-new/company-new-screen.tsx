import { Link } from '@tanstack/react-router';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { CompanyCreateForm } from '../../features/company-create';
import { PageState } from '../../shared/components';
import { Card, CardContent } from '../../shared/ui/card';
import { PageHeader } from '../../shared/ui/page-header';
import { t } from '../../i18n/t';

// "/companies/new": the page "Добави фирма" in the workspace of the user (INV-82; ADR-001 §3: workspaceId from GET
// /me). INV-210 К12: a page, not a dialog: the link back "Табло", the title, a muted line (PageHeader, INV-217 К6) and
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
