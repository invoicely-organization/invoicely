import { CompanyCreateForm } from '../../fragments/company-create/company-create-form';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// "/w/$workspaceId/companies/new": the page "Добави фирма" of the workspace („+“ next to „Фирми“ in the sidebar). A
// page, not a dialog: the title, a muted line (PageHeader) and the two steps in one white card of the width of a form.
export function CompanyNewScreen({ workspaceId }: { readonly workspaceId: string }) {
  return (
    <section className="flex max-w-narrow flex-col gap-6">
      <PageHeader title={t('companyNew.title')} description={t('companyNew.lead')} />
      <Card>
        <CardContent>
          <CompanyCreateForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
    </section>
  );
}
