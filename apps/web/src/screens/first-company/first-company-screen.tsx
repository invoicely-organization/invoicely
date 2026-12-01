import { Link } from '@tanstack/react-router';
import { CompanyCreateForm } from '../../features/company-create';
import { Button } from '../../shared/ui/button';
import { Card, CardContent } from '../../shared/ui/card';
import { firstCompanyTexts as t } from './texts';

interface FirstCompanyScreenProps {
  readonly workspaceId: string;
  // "Към таблото": the dashboard for the rest of the session (INV-211 К5).
  readonly onToDashboard: () => void;
}

// INV-211 К3, К4, К11: "/" of a workspace without companies, the "Добави първия си клиент" of the prototype (А0) with
// "фирма" for "клиент", as everywhere in v1. A page in the frame after the login: the title, under it a muted line, and
// on the right of the title the link "Към таблото"; under them the steps "ЕИК → Намери" and "Данни" of "Добави фирма"
// (INV-210) in one white card of the width of a form, so "Намери" is the one orange button. The header is put together
// here until PageHeader comes (INV-213; INV-217 puts it in).
export function FirstCompanyScreen({ workspaceId, onToDashboard }: FirstCompanyScreenProps) {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="text-display font-bold tracking-tight">{t.title}</h1>
          <p className="text-muted-foreground">{t.lead}</p>
        </div>
        <Button asChild variant="link" className="px-0">
          <Link to="/" onClick={onToDashboard}>
            {t.toDashboard}
          </Link>
        </Button>
      </div>
      <Card className="max-w-narrow">
        <CardContent>
          <CompanyCreateForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
    </section>
  );
}
