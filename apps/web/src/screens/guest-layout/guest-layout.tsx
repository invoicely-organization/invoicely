import { Outlet, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { GuestFrame } from '../../fragments/auth/guest-frame';
import { Segmented } from '../../components/segmented';
import { t } from '../../i18n/t';

type GuestTab = 'login' | 'register';

const panelId = (tab: GuestTab) => `guest-${tab}`;

// The frame of "/login" and "/register": the card has two tabs, „Вход“ и „Нов профил“, each an address of its own; a
// switch keeps the address to return to (`redirect`).
export function GuestLayout() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const redirect = useSearch({ strict: false, select: (search) => search.redirect });
  const tab: GuestTab = pathname.startsWith('/register') ? 'register' : 'login';

  function choose(next: GuestTab): void {
    void navigate({ to: next === 'login' ? '/login' : '/register', search: redirect === undefined ? {} : { redirect } });
  }

  return (
    <GuestFrame
      id={panelId(tab)}
      role="tabpanel"
      header={
        <Segmented
          variant="tabs"
          wide
          label={t('guestLayout.tabs')}
          value={tab}
          onValueChange={choose}
          panelId={panelId}
          options={[
            { value: 'login', label: t('guestLayout.login') },
            { value: 'register', label: t('guestLayout.register') },
          ]}
        />
      }
    >
      <Outlet />
    </GuestFrame>
  );
}
