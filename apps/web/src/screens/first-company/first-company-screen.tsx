import { Link } from '@tanstack/react-router';
import { CompanyCreateForm } from '../../fragments/company-create/company-create-form';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

interface FirstCompanyScreenProps {
  readonly workspaceId: string;
  // "Към фирмите": the list of the companies for the rest of the session.
  readonly onToCompanies: () => void;
}

// "/" of a workspace without companies, the "Добави първия си клиент" of the prototype (А0) with
// "фирма" for "клиент", as everywhere in v1. A page in the frame after the login: the title, under it a muted line, and
// on the right of the title the link "Към фирмите" (PageHeader without a link back; on a phone the link goes
// under the title); under them the steps "ЕИК → Намери" and "Данни" of "Добави фирма" in one white card of
// the width of a form, so "Намери" is the one orange button.
export function FirstCompanyScreen({ workspaceId, onToCompanies }: FirstCompanyScreenProps) {
  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={t('firstCompany.title')}
        description={t('firstCompany.lead')}
        actions={
          <Button asChild variant="link" className="px-0">
            <Link to="/" onClick={onToCompanies}>
              {t('firstCompany.toCompanies')}
            </Link>
          </Button>
        }
      />
      <Card className="max-w-narrow">
        <CardContent>
          <CompanyCreateForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
    </section>
  );
}
