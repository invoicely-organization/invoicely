import { useState } from 'react';
import { LogOutIcon } from 'lucide-react';
import { DropdownMenuItem } from '../../components/dropdown-menu';
import { signOut } from '../../helpers/auth/auth';
import { t } from '../../i18n/t';

interface LogoutMenuItemProps {
  readonly onLoggedOut: () => void;
}

// "Изход" in the menu of the avatar: ends the session in this browser, then the screen goes to the login (INV-68 К7).
export function LogoutMenuItem({ onLoggedOut }: LogoutMenuItemProps) {
  const [pending, setPending] = useState(false);

  async function logout(): Promise<void> {
    if (pending) return;
    setPending(true);
    await signOut();
    onLoggedOut();
  }

  return (
    <DropdownMenuItem disabled={pending} onSelect={() => void logout()}>
      <LogOutIcon aria-hidden="true" />
      {t('logout.logout')}
    </DropdownMenuItem>
  );
}
