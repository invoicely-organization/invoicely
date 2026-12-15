import { createRoute, Navigate } from '@tanstack/react-router';
import { PageState } from '../../components/page-state';
import { useWorkspaces } from '../../fragments/sidebar/use-workspaces';
import { t } from '../../i18n/t';
import { appRoute } from './app';

// "/": the start screen of the workspace the login opens (fragments/sidebar/start-workspace.ts), once it is known.
export const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: function IndexRouteComponent() {
    const { me, startId } = useWorkspaces();
    if (me.isError) return <PageState kind="error" title={t('workspaceScreen.loadError')} onRetry={() => void me.refetch()} />;
    if (startId === undefined) return <PageState kind="loading" />;
    return <Navigate to="/w/$workspaceId" params={{ workspaceId: startId }} replace />;
  },
});
