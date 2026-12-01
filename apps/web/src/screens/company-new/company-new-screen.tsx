import { currentWorkspace, useMe } from '../../entities/workspace';
import { CompanyCreateForm } from '../../features/company-create';
import { PageState } from '../../shared/components';
import { Card, CardContent } from '../../shared/ui/card';
import { companyNewTexts } from './texts';

// "/companies/new": the form "Добави фирма" in the workspace of the user (INV-82; ADR-001 §3: workspaceId from GET /me).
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
    <section className="flex flex-col gap-6">
      <h1 className="text-display font-bold tracking-tight">{companyNewTexts.title}</h1>
      {body}
    </section>
  );
}
