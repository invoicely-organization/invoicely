import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouter } from '@tanstack/react-router';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { CompanySwitch } from '../../features/company-switch';
import { Logo } from '../../shared/ui/logo';
import { cn } from '../../shared/ui/utils';
import { appLayoutTexts } from './texts';
import { UserMenu } from './user-menu';

// The white pill of „Кантора: {име}“; INV-109 decides whether it moves into the menu of the avatar.
const PILL = 'flex h-10 items-center rounded-full bg-card px-4.5';

// The frame of every screen after login: the top bar and the screen under it. The look is the one of the prototype: no
// bar and no line, only white pills straight on the grey canvas. INV-90 К14, К15: on the left the logo (a link to the
// dashboard) and right after it the switcher of the firm; on the right the workspace the user works in, as a link to its
// screen „Кантора“ (INV-80 К4), and the avatar with its menu (INV-100 К2). On a narrow window the right part goes under
// the left one, so the switcher keeps its place next to the logo.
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
        <div className="mx-auto flex max-w-content flex-wrap items-center gap-3 px-4 pt-4 pb-1">
          <div className="flex min-w-0 items-center gap-3">
            <Logo asChild>
              <Link to="/">{appLayoutTexts.product}</Link>
            </Logo>
            <CompanySwitch />
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-3">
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
            <UserMenu name={me.data?.fullName} onLoggedOut={toLogin} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-content px-4 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
