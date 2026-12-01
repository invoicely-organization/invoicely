import { Link } from '@tanstack/react-router';
import { ChevronLeftIcon } from 'lucide-react';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { CompanyCreateForm } from '../../features/company-create';
import { PageState } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { Card, CardContent } from '../../shared/ui/card';
import { companyNewTexts } from './texts';

// "/companies/new": the page "Добави фирма" in the workspace of the user (INV-82; ADR-001 §3: workspaceId from GET
// /me). INV-210 К12: a page, not a dialog: the link back "Табло", the title, a muted line and the two steps in one
// white card of the width of a form. The header is put together here until PageHeader comes (INV-213, INV-217).
export function CompanyNewScreen() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;

  let body;
  if (me.isError || (me.data !== undefined && workspaceId === undefined)) {
    body = <PageState kind="error" title={companyNewTexts.loadError} onRetry={() => void me.refetch()} />;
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
      <div className="flex flex-col items-start gap-2">
        <Button asChild variant="link" size="sm" className="px-0">
          <Link to="/">
            <ChevronLeftIcon aria-hidden="true" />
            {companyNewTexts.back}
          </Link>
        </Button>
        <h1 className="text-display font-bold tracking-tight">{companyNewTexts.title}</h1>
        <p className="text-muted-foreground">{companyNewTexts.lead}</p>
      </div>
      {body}
    </section>
  );
}
