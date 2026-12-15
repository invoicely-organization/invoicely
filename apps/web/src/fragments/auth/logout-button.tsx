import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { LogOutIcon } from 'lucide-react';
import { IconButton } from '../../components/icon-button';
import { signOut } from '../../helpers/auth/auth';
import { t } from '../../i18n/t';

// „Изход“ next to the name of the user at the bottom of the sidebar: ends the session in this browser, forgets the data
// of this user (the next login in this browser starts clean) and goes to the login.
export function LogoutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function logout(): Promise<void> {
    if (pending) return;
    setPending(true);
    await signOut();
    queryClient.clear();
    router.history.push('/login');
  }

  return <IconButton tone="plain" icon={LogOutIcon} label={t('logout.logout')} disabled={pending} onClick={() => void logout()} />;
}
