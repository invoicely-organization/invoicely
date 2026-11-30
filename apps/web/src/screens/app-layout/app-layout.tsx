import { Outlet, useRouter } from '@tanstack/react-router';
import { LogoutButton } from '../../features/logout';
import { appLayoutTexts } from './texts';

// The frame of every screen after login: the top bar with "Изход", and the screen under it.
export function AppLayout() {
  const router = useRouter();

  function toLogin(): void {
    router.history.push('/login');
  }

  return (
    <div className="app-layout">
      <header className="top-bar">
        <span className="product">{appLayoutTexts.product}</span>
        <LogoutButton onLoggedOut={toLogin} />
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
