import type { ReactNode } from 'react';
import { Link, Navigate } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { useWorkspaces } from '../../services/workspaces';
import { Alert, AlertDescription } from '../../components/alert';
import { PageState } from '../../components/page-state';
import { t } from '../../i18n/t';

// The screens that manage a workspace („Хора и достъп“, „Пространството“, „Добави фирма“) for a user who manages it.
// The sidebar shows no link to them to anybody else; an address typed or kept from before gets the refusal of the api
// at once, not a form the api would refuse. A workspace the user is not in goes to the one the login opens.
export function ManagesOnly({ workspaceId, children }: { readonly workspaceId: string; readonly children: ReactNode }) {
  const { me, workspaces } = useWorkspaces();
  const workspace = workspaces.find((w) => w.id === workspaceId);

  if (me.isError) return <PageState kind="error" title={t('workspaceScreen.loadError')} onRetry={() => void me.refetch()} />;
  if (me.data === undefined) return <PageState kind="loading" />;
  if (workspace === undefined) return <Navigate to="/" replace />;
  if (workspace.manages) return children;

  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription>
        <p>{t('workspace.managersOnly')}</p>
        <Link
          to="/w/$workspaceId"
          params={{ workspaceId }}
          className="font-medium underline underline-offset-4 hover:no-underline"
        >
          {t('company.toCompanies')}
        </Link>
      </AlertDescription>
    </Alert>
  );
}
