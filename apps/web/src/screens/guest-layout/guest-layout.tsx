import type { ComponentProps, ReactNode } from 'react';
import { Outlet, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { Card, CardContent, CardHeader } from '../../components/card';
import { Logo } from '../../components/logo';
import { Segmented } from '../../components/segmented';
import { t } from '../../i18n/t';

type GuestTab = 'login' | 'register';

const panelId = (tab: GuestTab) => `guest-${tab}`;

// The frame of the screens before the login (the prototype's GuestA): on a desktop a dark panel with the logo and what
// Invoicely is on the left, the card on the right; on a phone only the card. The head of the card and its body come
// from the screen: the tabs of the login, or what an invitation offers.
export function GuestFrame({ header, children, ...body }: { readonly header: ReactNode; readonly children: ReactNode } & ComponentProps<'div'>) {
  return (
    <div className="grid min-h-screen bg-canvas md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-inverse p-10 text-inverse-foreground md:flex">
        <Logo className="w-fit">{t('guestLayout.product')}</Logo>
        <div className="flex flex-col gap-4">
          <p className="font-display text-4xl font-bold leading-tight">{t('guestLayout.tagline')}</p>
          <p className="text-inverse-foreground/70">{t('guestLayout.lead')}</p>
        </div>
      </div>
      <main className="flex min-w-0 flex-col items-center justify-center gap-6 px-4 py-8 md:p-6">
        <Logo className="md:hidden">{t('guestLayout.product')}</Logo>
        <Card className="w-full max-w-md">
          <CardHeader>{header}</CardHeader>
          <CardContent className="flex flex-col gap-4" {...body}>
            {children}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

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
