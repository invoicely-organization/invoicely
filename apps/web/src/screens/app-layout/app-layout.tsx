import { Outlet, useRouter } from '@tanstack/react-router';
import { appLayoutTexts } from './texts';
import { UserMenu } from './user-menu';

// The frame of every screen after login: the top bar and the screen under it. К2: "Invoicely" on the left, the avatar
// with its menu on the right, and between them the empty place of the company switcher (INV-90).
export function AppLayout() {
  const router = useRouter();

  function toLogin(): void {
    router.history.push('/login');
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-content items-center gap-4 px-4">
          <span className="text-lg font-semibold tracking-tight">{appLayoutTexts.product}</span>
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
