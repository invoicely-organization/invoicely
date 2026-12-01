import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouter } from '@tanstack/react-router';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { appLayoutTexts } from './texts';
import { UserMenu } from './user-menu';

// The frame of every screen after login: the top bar and the screen under it. INV-100 К2: "Invoicely" on the left, the
// avatar with its menu on the right, and between them the empty place of the company switcher (INV-90). INV-80 К4: the
// top bar always shows the workspace the user works in, as a link to its screen "Кантора".
export function AppLayout() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const workspace = currentWorkspace(me.data);

  function toLogin(): void {
    // The data of this user does not stay for the next login in this browser.
    queryClient.clear();
    router.history.push('/login');
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-content items-center gap-4 px-4">
          <span className="text-lg font-semibold tracking-tight">{appLayoutTexts.product}</span>
          {workspace !== undefined && (
            <Link to="/workspace" className="truncate text-sm text-muted-foreground hover:text-foreground">
              {appLayoutTexts.workspace(workspace.name)}
            </Link>
          )}
          <div className="flex-1" data-slot="company-switcher" />
          <UserMenu onLoggedOut={toLogin} />
        </div>
      </header>
      <main className="mx-auto max-w-content px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
