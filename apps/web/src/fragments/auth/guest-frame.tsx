import type { ComponentProps, ReactNode } from 'react';
import { Card, CardContent, CardHeader } from '../../components/card';
import { Logo } from '../../components/logo';
import { t } from '../../i18n/t';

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
