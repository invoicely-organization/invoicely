import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// The screens of a workspace, under /w/$workspaceId: the workspace the frame shows comes from the address, so a reload
// keeps it. Each screen is loaded when its address is first opened, not with the frame.
const WorkspaceHomeScreen = lazyRouteComponent(() => import('../../screens/workspace-home/workspace-home-screen'), 'WorkspaceHomeScreen');
const PeopleScreen = lazyRouteComponent(() => import('../../screens/people/people-screen'), 'PeopleScreen');
const WorkspaceScreen = lazyRouteComponent(() => import('../../screens/workspace/workspace-screen'), 'WorkspaceScreen');
const CompanyNewScreen = lazyRouteComponent(() => import('../../screens/company-new/company-new-screen'), 'CompanyNewScreen');

// "/w/$workspaceId": the companies the user sees in the workspace.
export const workspaceHomeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'w/$workspaceId',
  component: function WorkspaceHomeRoute() {
    const { workspaceId } = workspaceHomeRoute.useParams();
    return <WorkspaceHomeScreen key={workspaceId} workspaceId={workspaceId} />;
  },
});

// "/w/$workspaceId/people": „Хора и достъп“.
export const workspacePeopleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'w/$workspaceId/people',
  component: function WorkspacePeopleRoute() {
    const { workspaceId } = workspacePeopleRoute.useParams();
    return <PeopleScreen key={workspaceId} workspaceId={workspaceId} />;
  },
});

// "/w/$workspaceId/settings": „Пространството“, its name.
export const workspaceSettingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'w/$workspaceId/settings',
  component: function WorkspaceSettingsRoute() {
    const { workspaceId } = workspaceSettingsRoute.useParams();
    return <WorkspaceScreen key={workspaceId} workspaceId={workspaceId} />;
  },
});

// "/w/$workspaceId/companies/new": „Добави фирма“ („+“ next to „Фирми“ in the sidebar).
export const companyNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'w/$workspaceId/companies/new',
  component: function CompanyNewRoute() {
    const { workspaceId } = companyNewRoute.useParams();
    return <CompanyNewScreen key={workspaceId} workspaceId={workspaceId} />;
  },
});
