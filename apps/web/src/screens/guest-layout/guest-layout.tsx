import { Outlet } from '@tanstack/react-router';
import { Logo } from '../../shared/ui/logo';
import { guestLayoutTexts } from './texts';

// The frame of "Вход" and "Създай профил", as in the prototype (its guest header): on the grey canvas, top left, only
// the logo, without a menu and an avatar; under it the screen, in the middle (INV-211 К10). The rows of the frame are
// those of the frame after the login (screens/app-layout), so the logo stays in its place after "Вход". INV-217 К8: the
// logo is the shared Logo of the frame after the login (the white pill with the two squares and "Invoicely"); here it
// is not a link.
export function GuestLayout() {
  return (
    <div className="min-h-screen bg-canvas">
      <header>
        <div className="mx-auto flex max-w-content items-center px-4 pt-4 pb-1">
          <Logo>{guestLayoutTexts.product}</Logo>
        </div>
      </header>
      <main className="mx-auto flex max-w-content justify-center px-4 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
