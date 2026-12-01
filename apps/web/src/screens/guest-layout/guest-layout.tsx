import { Outlet } from '@tanstack/react-router';
import { guestLayoutTexts } from './texts';

// The frame of "Вход" and "Създай профил", as in the prototype (its guest header): on the grey canvas, top left, only
// the logo, a white pill with "Invoicely", without a menu and an avatar; under it the screen, in the middle (INV-211
// К10). The rows of the frame are those of the frame after the login (screens/app-layout), so the logo stays in its
// place after "Вход". The pill is put together here, as in the frame after the login, until the shared Logo comes
// (INV-213; INV-217 puts it in both frames).
export function GuestLayout() {
  return (
    <div className="min-h-screen bg-canvas">
      <header>
        <div className="mx-auto flex max-w-content items-center px-4 pt-4 pb-1">
          <span className="flex h-10 items-center rounded-full bg-card px-4.5 font-display text-lg font-bold">
            {guestLayoutTexts.product}
          </span>
        </div>
      </header>
      <main className="mx-auto flex max-w-content justify-center px-4 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
