import { useState } from 'react';
import { signOut } from '../../shared/auth';
import { logoutTexts } from './texts';

interface LogoutButtonProps {
  readonly onLoggedOut: () => void;
}

// "Изход": ends the session in this browser, then the screen goes to the login (К7).
export function LogoutButton({ onLoggedOut }: LogoutButtonProps) {
  const [pending, setPending] = useState(false);

  async function logout(): Promise<void> {
    if (pending) return;
    setPending(true);
    await signOut();
    onLoggedOut();
  }

  return (
    <button type="button" disabled={pending} onClick={() => void logout()}>
      {logoutTexts.logout}
    </button>
  );
}
