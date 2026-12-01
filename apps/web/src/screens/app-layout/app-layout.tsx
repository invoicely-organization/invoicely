import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouter } from '@tanstack/react-router';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { cn } from '../../shared/ui/utils';
import { appLayoutTexts } from './texts';
import { UserMenu } from './user-menu';

// A white pill of the top part, until the shared pills of the menu and the company switcher come (INV-90).
const PILL = 'flex h-10 items-center rounded-full bg-card px-4.5';

// The frame of every screen after login: the top bar and the screen under it. The look is the one of the prototype: no
// bar and no line, only white pills straight on the grey canvas. INV-100 К2: "Invoicely" on the left, the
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
    <div className="min-h-screen bg-canvas">
      <header>
        <div className="mx-auto flex max-w-content items-center gap-3 px-4 pt-4 pb-1">
          <span className={cn(PILL, 'font-display text-lg font-bold')}>
            {appLayoutTexts.product}
          </span>
          {workspace !== undefined && (
            <Link
              to="/workspace"
              className={cn(
                PILL,
                'min-w-0 font-semibold outline-none hover:inset-shadow-line focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
              )}
            >
              <span className="truncate">{appLayoutTexts.workspace(workspace.name)}</span>
            </Link>
          )}
          <div className="flex-1" data-slot="company-switcher" />
          <UserMenu name={me.data?.fullName} onLoggedOut={toLogin} />
        </div>
      </header>
      <main className="mx-auto max-w-content px-4 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
