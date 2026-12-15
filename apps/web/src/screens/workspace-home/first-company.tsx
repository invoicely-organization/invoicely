import { CompanyCreateForm } from '../../fragments/company-create/company-create-form';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// The start screen of an empty workspace, for a user who manages it: "Добави първата си фирма" (the prototype's А0
// and EmptyA), the title, a muted line, and the steps "ЕИК → Намери" and "Данни" of "Добави фирма" in one white card of
// the width of a form, so "Намери" is the one orange button.
export function FirstCompany({ workspaceId }: { readonly workspaceId: string }) {
  return (
    <section className="flex max-w-narrow flex-col gap-6">
      <PageHeader title={t('firstCompany.title')} description={t('firstCompany.lead')} />
      <Card>
        <CardContent>
          <CompanyCreateForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
    </section>
  );
}
